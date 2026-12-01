import { describe, expect, test } from "bun:test";
import { makeDailyEntry, writeDailyEntry } from "../../src/cli/commands/daily.ts";
import { CraftClient } from "../../src/lib/client.ts";
import type { Block } from "../../src/lib/types.ts";

const now = new Date("2026-07-14T22:09:00Z");
const title = "craft CLI: shipped daily logging";
const links = "Links: [craft CLI OP](block://op-id)";
const bullets = [links, "Result: passed", "Request: add daily logging"];
const entry = makeDailyEntry(title, "codex", bullets, { now });
const heading: Block = { id: "heading", type: "text", textStyle: "h3", markdown: "### log" };
const prior: Block = { id: "prior", type: "text", listStyle: "toggle", markdown: "+ 00:01 #by/codex craft CLI: started" };
const child: Block = { id: "child", type: "text", listStyle: "bullet", indentationLevel: 1, markdown: "  - Result: started" };

interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body: any;
}
function mockApi(initial: Block[] | undefined, trashed = false) {
  let content = initial;
  const calls: Call[] = [];
  const client = new CraftClient({
    url: "https://craft.example", key: "test", retries: 0,
    fetch: (async (input, init) => {
      const url = new URL(String(input));
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const call: Call = {
        method: init?.method ?? "GET", path: url.pathname,
        query: Object.fromEntries(url.searchParams), body,
      };
      calls.push(call);
      if (call.path === "/documents" && call.method === "GET") {
        return Response.json({ items: trashed ? [{ id: "daily" }] : [] });
      }
      if (call.path === "/blocks" && call.method === "GET") {
        return content
          ? Response.json({ id: "daily", type: "page", content })
          : Response.json({ code: "NOT_FOUND_ERROR", error: "Daily note does not exist" }, { status: 404 });
      }
      if (call.path === "/blocks" && call.method === "POST") {
        const items: Block[] = body.blocks.map((block: Block, index: number) => ({
          ...block,
          id: `new-${index}`,
          markdown: block.listStyle === "toggle" ? `+ ${block.markdown}` : block.markdown,
          indentationLevel: body.position.siblingId ? undefined : block.indentationLevel,
        }));
        content ??= [];
        const anchor = body.position.siblingId
          ? content.findIndex((block) => block.id === body.position.siblingId) + 1
          : content.length;
        content.splice(anchor, 0, ...items);
        return Response.json({ items });
      }
      if (call.path === "/blocks" && call.method === "PUT") {
        const items = body.blocks.map((patch: Block) => {
          const block = content?.find((candidate) => candidate.id === patch.id);
          return Object.assign(block!, patch);
        });
        return Response.json({ items });
      }
      throw new Error(`unexpected request: ${call.method} ${call.path}`);
    }) as typeof fetch,
  });
  return { client, calls };
}

describe("daily log", () => {
  test("formats a Berlin-local toggle with typed level-one bullets", () => {
    expect(entry.date).toBe("2026-07-15");
    expect(entry.blocks).toEqual([
      { type: "text", listStyle: "toggle", markdown: "00:09 #by/codex craft CLI: shipped daily logging" },
      ...[bullets[2], bullets[1], links].map((markdown) => ({
        type: "text", listStyle: "bullet", indentationLevel: 1, markdown,
      })),
    ]);
  });

  test("formats a linked skill issue and checks inputs", () => {
    const issue = makeDailyEntry("[tend-daily](block://skill-id): duplicate heading appeared", "codex", [
      "Skill: tend-daily", links,
    ], { issue: true, now });
    expect(issue.blocks[0].markdown).toBe("00:09 #by/codex [tend-daily](block://skill-id): duplicate heading appeared #to/fix");
    expect(() => makeDailyEntry(title, "", bullets)).toThrow("--agent");
    expect(() => makeDailyEntry(title, "codex", ["Result:\npassed"], { update: true })).toThrow("single-line");
    expect(() => makeDailyEntry("no prefix", "codex", bullets)).toThrow("Project: outcome");
  });

  test("updates own matching toggle, repairs indentation, and reads back", async () => {
    const { client, calls } = mockApi([
      heading, { ...prior }, { ...child },
      { ...prior, id: "other-project", markdown: "+ 00:02 #by/codex craft CLI extras: started" },
      { ...prior, id: "other-agent", markdown: "+ 00:03 #by/claude craft CLI: started" },
    ]);
    const update = makeDailyEntry(title, "codex", ["Result: released"], { update: true, now });
    expect(await writeDailyEntry(client, update, true)).toMatchObject({ id: "prior", updated: true });
    expect(calls[2]?.body.position).toEqual({ position: "after", siblingId: "child" });
    expect(calls[3]?.body.blocks).toEqual([
      { id: "new-0", indentationLevel: 1 },
      { id: "prior", markdown: entry.blocks[0].markdown, listStyle: "toggle" },
    ]);
    expect(calls[4]?.method).toBe("GET");
  });

  test("update without a match leaves the note alone", async () => {
    const { client, calls } = mockApi([heading]);
    await expect(writeDailyEntry(client, entry, true)).rejects.toThrow("No daily log toggle");
    expect(calls.every(({ method }) => method === "GET")).toBe(true);
  });

  test("creates a missing daily note by inserting the heading and entry by date", async () => {
    const { client, calls } = mockApi(undefined);
    expect(await writeDailyEntry(client, entry, false)).toMatchObject({ id: "new-1", updated: false });
    expect(calls[2]?.body).toEqual({
      position: { position: "end", date: entry.date },
      blocks: [{ type: "text", textStyle: "h3", markdown: "log" }, ...entry.blocks],
    });
    expect(calls[3]?.method).toBe("GET");
  });

  for (const existing of [undefined, [heading]]) {
    test(`requires restoring a trashed note (date read ${existing ? "succeeds" : "fails"})`, async () => {
      const { client, calls } = mockApi(existing, true);
      await expect(writeDailyEntry(client, entry, false)).rejects.toThrow("Restore it in Craft");
      expect(calls[1]?.query).toEqual({
        location: "trash", dailyNoteDateGte: entry.date, dailyNoteDateLte: entry.date,
      });
      expect(calls.every(({ method }) => method === "GET")).toBe(true);
    });
  }

  test("dry run uses the environment handle and never connects", () => {
    const result = Bun.spawnSync({
      cmd: [process.execPath, "src/cli/main.ts", "daily", "log", title, "--dry-run",
        ...bullets.flatMap((bullet) => ["--bullet", bullet])],
      env: { ...process.env, CRAFT_AGENT: "codex", CRAFT_URL: "http://127.0.0.1:1", CRAFT_KEY: "test" },
    });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout.toString()).blocks[0].markdown).toContain(`#by/codex ${title}`);
  });
});
