import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "../../src/cli/args.ts";
import { COMMANDS, flagSpec } from "../../src/cli/help.ts";
import { prepare } from "../../src/cli/prepare.ts";
import { buildPosition } from "../../src/cli/commands/blocks.ts";
import { keepStyle, priorFields } from "../../src/lib/block-style.ts";

const CLI = [process.execPath, join(import.meta.dir, "../../src/cli/main.ts")];
const PAGE = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
let root: string;
let server: ReturnType<typeof Bun.serve>;
let requests: Array<{ method: string; path: string; body: any }>;
let block: any;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craft-agent-cli-"));
  requests = [];
  block = { id: ID, type: "text", textStyle: "h2", markdown: "## Title" };
  server = Bun.serve({ port: 0, async fetch(req) {
    const body = req.method === "GET" ? null : await req.json();
    const url = new URL(req.url);
    requests.push({ method: req.method, path: url.pathname + url.search, body });
    if (req.method === "POST") return Response.json({ items: [{ id: ID, ...body.blocks?.[0] }] });
    if (req.method === "PUT" && body.blocks) {
      block = { ...block, ...body.blocks[0] };
      if (block.textStyle === "h2" && !block.markdown.startsWith("##")) block.markdown = `## ${block.markdown}`;
      return Response.json({ items: [block] });
    }
    if (req.method !== "GET") return Response.json({ items: [{ id: ID }] });
    return Response.json(block);
  } });
});

afterEach(() => { server.stop(true); rmSync(root, { recursive: true, force: true }); });

async function run(args: string[], input = "") {
  const child = Bun.spawn({ cmd: [...CLI, ...args], stdin: "pipe", stdout: "pipe", stderr: "pipe",
    env: { ...process.env, HOME: root, CRAFT_URL: `http://127.0.0.1:${server.port}`, CRAFT_KEY: "fixture", CRAFT_SOURCE: "api" } });
  child.stdin.write(input); child.stdin.end();
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { stdout, stderr, code };
}

describe("help never executes", () => {
  test("every registered command prints help and passes its own flag check", () => {
    for (const path of Object.keys(COMMANDS)) {
      const result = prepare([...path.split(" "), "some-id", "--help"]);
      if (COMMANDS[path]!.own) expect(result.argv.at(-1)).toBe("--help");
      else {
        expect(result.exitCode).toBe(0);
        expect(result.help).toContain(COMMANDS[path]!.about);
      }
    }
  });

  test("destructive calls with --help send nothing", async () => {
    for (const args of [["blocks", "rm", ID, "--help"], ["blocks", "update", ID, "--help"], ["blocks", "update", ID, "--markdown", "x", "--help"],
      ["docs", "rm", ID, "--help"], ["col", "items", "rm", PAGE, ID, "--help"], ["patch", PAGE, "--help"], ["raw", "DELETE", "/blocks", "--help"],
      ["help", "blocks", "rm"], ["blocks", "rm", ID, "-h"]]) {
      const result = await run(args);
      expect([args.join(" "), result.code]).toEqual([args.join(" "), 0]);
      expect(result.stdout).toContain("Usage");
    }
    expect(requests).toEqual([]);
  });

  test("registry flags exist in the command that parses them", () => {
    const files: Record<string, string> = { cat: "cat", log: "log", patch: "patch", undo: "undo", upload: "upload", raw: "raw", setup: "setup",
      links: "links", col: "collections", wb: "whiteboards", docs: "docs", blocks: "blocks", folders: "folders" };
    for (const path of Object.keys(COMMANDS)) {
      const names = Object.keys(flagSpec(path));
      if (!names.length) continue;
      const source = readFileSync(join(import.meta.dir, "../../src/cli/commands", `${files[path.split(" ")[0]!]}.ts`), "utf8");
      for (const name of names) expect([path, name, new RegExp(`^\\s+"?${name}"?: \\{ type:`, "m").test(source)]).toEqual([path, name, true]);
    }
  });
});

describe("unknown input fails before any request", () => {
  test("flags", async () => {
    for (const [args, message] of [
      [["blocks", "append", PAGE, "--markdwn", "x"], "did you mean --markdown"],
      [["blocks", "update", ID, "--content", "x"], "use --markdown STR"],
      [["blocks", "append", PAGE, "--lines", "1:2", "--markdown", "x"], "unknown flag --lines"],
      [["blocks", "get", PAGE, "--depth", "deep"], "needs a number"],
      [["blocks", "rm", ID, "-f"], "unknown flag -f"],
      [["raw", "GET", "/blocks", "--header", "a:b"], "unknown flag --header"],
    ] as Array<[string[], string]>) {
      const result = await run(args);
      expect([args.join(" "), result.code]).toEqual([args.join(" "), 1]);
      expect(result.stderr).toContain(message);
    }
    expect(requests).toEqual([]);
  });

  test("commands", () => {
    expect(() => prepare(["blocks", "add", PAGE])).toThrow("craft blocks append");
    expect(() => prepare(["bloks", "get", PAGE])).toThrow("did you mean craft blocks");
    expect(() => prepare(["blocks", "inser", PAGE])).toThrow("did you mean craft blocks insert");
    expect(() => prepare(["daily", "get"])).toThrow("craft docs daily");
  });
});

describe("names agents already use", () => {
  test("aliases", () => {
    expect(prepare(["search", "x"]).argv).toEqual(["docs", "search", "x"]);
    expect(prepare(["read", ID]).argv).toEqual(["docs", "get", ID]);
    expect(prepare(["collections", "items-add", ID, "--file", "f"]).argv).toEqual(["col", "items", "add", ID, "--file", "f"]);
    expect(prepare(["documents", "list"]).argv).toEqual(["docs", "ls"]);
    expect(prepare(["--json", "--profile", "p", "docs", "ls"]).argv).toEqual(["docs", "ls", "--json", "--profile", "p"]);
  });

  test("--format maps to --json or the default, except where a command owns it", () => {
    expect(prepare(["blocks", "get", ID, "--format", "json"]).argv).toEqual(["blocks", "get", ID, "--json"]);
    expect(prepare(["blocks", "get", ID, "--format=markdown"]).argv).toEqual(["blocks", "get", ID]);
    expect(prepare(["col", "schema", ID, "--format", "schema"]).argv).toContain("--format");
    expect(prepare(["blocks", "append", PAGE, "--markdown", "--format=json"]).argv).toEqual(["blocks", "append", PAGE, "--markdown", "--format=json"]);
    expect(prepare(["patch", PAGE, "--old", "--format", "--new", "x"]).argv).toEqual(["patch", PAGE, "--old", "--format", "--new", "x"]);
    expect(() => prepare(["blocks", "get", ID, "--format", "xml"])).toThrow("use --json for JSON");
  });

  test("--version and blocks get --date", async () => {
    expect((await run(["--version"])).stdout).toMatch(/^\d+\.\d+\.\d+\n$/);
    expect((await run(["blocks", "get", "--date", "2026-01-02", "--json"])).code).toBe(0);
    expect(requests[0]!.path).toContain("date=2026-01-02");
  });
});

describe("parser", () => {
  test("text that starts with a dash is a value", () => {
    expect(parseArgs(["- [ ] buy milk", "---", "-5", "-"]).positional).toEqual(["- [ ] buy milk", "---", "-5", "-"]);
    expect(parseArgs(["--depth", "-1"], { flags: { depth: { type: "number" } } }).flags.depth).toBe(-1);
  });
  test("inline values keep later equals signs", () => {
    expect(parseArgs(["--prop=a=b=c"], { flags: { prop: { type: "string" } } }).flags.prop).toBe("a=b=c");
  });
});

describe("placement", () => {
  test("sibling, page and date targets", () => {
    expect(buildPosition(undefined, { sibling: ID })).toEqual({ position: "after", siblingId: ID });
    expect(buildPosition("-", { sibling: ID, position: "before" })).toEqual({ position: "before", siblingId: ID });
    expect(buildPosition(PAGE, {})).toEqual({ position: "end", pageId: PAGE });
    expect(buildPosition(undefined, { date: "today", position: "start" })).toEqual({ position: "start", date: "today" });
  });
  test("rejects a silent wrong place", () => {
    expect(() => buildPosition(PAGE, { sibling: ID })).toThrow("only one target");
    expect(() => buildPosition(PAGE, { position: "after" })).toThrow("need --sibling");
    expect(() => buildPosition(undefined, { sibling: ID, position: "end" })).toThrow("before|after");
    expect(() => buildPosition(undefined, {})).toThrow("target required");
  });
  test("append, insert and mv send the sibling", async () => {
    await run(["blocks", "append", "--sibling", ID, "--markdown", "x", "--json"]);
    await run(["blocks", "insert", "--sibling", ID, "--position", "before", "-"], '[{"type":"text","markdown":"x"}]');
    await run(["blocks", "mv", PAGE, "--sibling", ID]);
    expect(requests.map((r) => r.body.position)).toEqual([
      { position: "after", siblingId: ID }, { position: "before", siblingId: ID }, { position: "after", siblingId: ID }]);
  });
});

describe("updates keep the block's look", () => {
  test("keepStyle", () => {
    const h2 = { type: "text", textStyle: "h2" };
    expect(keepStyle(h2, { id: ID, markdown: "New" })).toEqual({ id: ID, markdown: "New", textStyle: "h2" });
    expect(keepStyle(h2, { id: ID, markdown: "### New" })).toEqual({ id: ID, markdown: "### New" });
    expect(keepStyle(h2, { id: ID, markdown: "New", textStyle: "body" })).toEqual({ id: ID, markdown: "New", textStyle: "body" });
    const item = { type: "text", listStyle: "bullet", indentationLevel: 2 };
    expect(keepStyle(item, { id: ID, markdown: "- New" })).toEqual({ id: ID, markdown: "- New", indentationLevel: 2 });
    expect(keepStyle(item, { id: ID, markdown: "    - New" })).toEqual({ id: ID, markdown: "    - New" });
    expect(keepStyle(item, { id: ID, markdown: "New" })).toEqual({ id: ID, markdown: "New" });
    expect(keepStyle({ type: "page", textStyle: "card" }, { id: ID, markdown: "New" })).toEqual({ id: ID, markdown: "New" });
    expect(keepStyle(null, { id: ID, markdown: "New" })).toEqual({ id: ID, markdown: "New" });
  });
  test("priorFields records what undo needs", () => {
    expect(priorFields({ markdown: "a", textStyle: "h2" }, { id: ID, markdown: "b", textStyle: "body", indentationLevel: 1 }))
      .toEqual({ id: ID, markdown: "a", textStyle: "h2", indentationLevel: 0 });
  });
  test("style-only update leaves text alone and ignores an empty pipe", async () => {
    expect((await run(["blocks", "update", ID, "--list", "toggle", "--indent", "1", "--decorations", "none"])).code).toBe(0);
    expect(requests.at(-1)!.body).toEqual({ blocks: [{ id: ID, listStyle: "toggle", indentationLevel: 1, decorations: [] }] });
  });
  test("an empty pipe does not wipe text", async () => {
    expect((await run(["blocks", "update", ID])).code).toBe(1);
    expect(requests.some((r) => r.method === "PUT")).toBe(false);
  });
  test("bulk updates are sent as written", async () => {
    const file = join(root, "u.json");
    writeFileSync(file, JSON.stringify([{ id: ID, markdown: "a", textStyle: "h3" }]));
    expect((await run(["blocks", "update", "--blocks", file])).code).toBe(0);
    expect(requests.at(-1)!.body).toEqual({ blocks: [{ id: ID, markdown: "a", textStyle: "h3" }] });
    expect((await run(["blocks", "update", "--blocks", file, "--style", "h1"])).code).toBe(1);
  });
  test("a heading edit can be undone right away", async () => {
    expect((await run(["blocks", "update", ID, "--markdown", "Renamed"])).code).toBe(0);
    expect(block.markdown).toBe("## Renamed");
    expect((await run(["undo"])).code).toBe(1);
    expect((await run(["undo", ID, "--yes"])).code).toBe(0);
    expect(requests.at(-1)!.body).toEqual({ blocks: [{ id: ID, markdown: "## Title", textStyle: "h2" }] });
  });
  test("undo stops when the style changed after the edit", async () => {
    expect((await run(["blocks", "update", ID, "--indent", "1"])).code).toBe(0);
    block.indentationLevel = 2;
    const refused = await run(["undo", ID, "-y"]);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain("indentationLevel");
    expect((await run(["undo", ID, "--force", "--yes"])).code).toBe(0);
    expect(requests.at(-1)!.body.blocks[0].indentationLevel).toBe(0);
  });
  test("patch keeps replacement text literal", async () => {
    block = { id: ID, type: "text", markdown: "cost X now" };
    expect((await run(["patch", PAGE, "--old", "X", "--new", "$& 5"])).code).toBe(0);
    expect(requests.at(-1)!.body.blocks[0].markdown).toBe("cost $& 5 now");
  });
});
