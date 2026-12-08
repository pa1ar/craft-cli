// undo must never write without being asked, and help or a bad flag must never execute anything.
// Every Craft call goes to a local fixture server; HOME points at a temp dir, so the journal is a throwaway.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Journal } from "../../src/lib/journal.ts";
import { COMMANDS } from "../../src/cli/help.ts";
import { prepare } from "../../src/cli/prepare.ts";
import { pickTarget, planUndo } from "../../src/cli/commands/undo.ts";

const CLI = [process.execPath, join(import.meta.dir, "../../src/cli/main.ts")];
const PAGE = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const OLDER = "33333333-3333-4333-8333-333333333333";
let root: string;
let server: ReturnType<typeof Bun.serve>;
let requests: Array<{ method: string; path: string }>;
let blocks: Record<string, any>;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craft-undo-safety-"));
  requests = [];
  blocks = {
    [ID]: { id: ID, type: "text", markdown: "edited text" },
    [OLDER]: { id: OLDER, type: "text", markdown: "added earlier" },
  };
  server = Bun.serve({ port: 0, async fetch(req) {
    const url = new URL(req.url);
    requests.push({ method: req.method, path: url.pathname + url.search });
    if (req.method === "GET") return Response.json(blocks[url.searchParams.get("id") ?? ""] ?? blocks[ID]);
    return Response.json({ items: [{ id: ID }] });
  } });
  // the journal an agent session would have left: an older append, then a newer edit
  const journal = new Journal(join(root, ".cache", "craft-cli", "journal.db"));
  journal.record({ op: "append", docId: PAGE, blockIds: [OLDER], post: [{ id: OLDER, markdown: "added earlier" }] });
  journal.record({ op: "update", docId: ID, blockIds: [ID], pre: [{ id: ID, markdown: "original text" }], post: [{ id: ID, markdown: "edited text" }] });
  journal.close();
});

afterEach(() => { server.stop(true); rmSync(root, { recursive: true, force: true }); });

async function run(args: string[]) {
  const child = Bun.spawn({ cmd: [...CLI, ...args], stdin: "pipe", stdout: "pipe", stderr: "pipe",
    env: { ...process.env, HOME: root, CRAFT_URL: `http://127.0.0.1:${server.port}`, CRAFT_KEY: "fixture", CRAFT_SOURCE: "api" } });
  child.stdin.end();
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { stdout, stderr, code };
}

const writes = () => requests.filter((r) => r.method !== "GET");

describe("undo help", () => {
  for (const args of [["undo", "--help"], ["undo", "-h"], ["undo", "--last", "--help"], ["undo", "--last", "--yes", "-h"], ["undo", ID, "--yes", "--help"], ["help", "undo"]]) {
    test(args.join(" "), async () => {
      const result = await run(args);
      expect(result.code).toBe(0);
      expect(result.stdout).toContain("Usage");
      expect(result.stdout).toContain("--yes");
      expect(result.stdout).toContain("next older change");
      expect(result.stdout).toContain("no redo");
      expect(requests).toEqual([]);
    });
  }
});

describe("undo refuses", () => {
  test("unknown flag", async () => {
    const result = await run(["undo", "--last", "--yse"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("unknown flag --yse");
    expect(requests).toEqual([]);
  });

  test("no target", async () => {
    const result = await run(["undo", "--yes"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("name what to undo");
    expect(requests).toEqual([]);
  });

  test("non-TTY without --yes shows the plan, writes nothing, exits 1", async () => {
    const result = await run(["undo", "--last"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("journal entry #2");
    expect(result.stdout).toContain(ID);
    expect(result.stdout).toContain('"original text"');
    expect(result.stderr).toContain("rerun with --yes");
    expect(requests).toEqual([]);
  });
});

describe("undo --dry-run", () => {
  test("shows entry, doc, time and text, touches nothing in Craft", async () => {
    const result = await run(["undo", ID, "--dry-run"]);
    expect(result.code).toBe(0);
    for (const part of ["journal entry #2", `update on ${ID}`, "made:", '"edited text"', '"original text"']) expect(result.stdout).toContain(part);
    expect(requests).toEqual([]);
  });

  test("--json plan", async () => {
    const result = await run(["undo", "--last", "--dry-run", "--json"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ dryRun: true, entry: 2, op: "update", docId: ID, action: "restore",
      changes: [{ id: ID, now: "edited text", restore: "original text" }] });
    expect(requests).toEqual([]);
  });
});

describe("undo order", () => {
  test("--yes reverts once; the next undo targets the older change, not the undo", async () => {
    const first = await run(["undo", "--last", "--yes"]);
    expect(first.code).toBe(0);
    expect(first.stdout).toContain("There is no redo");
    expect(writes()).toEqual([{ method: "PUT", path: "/blocks" }]);
    const second = await run(["undo", "--last", "--dry-run"]);
    expect(second.stdout).toContain("journal entry #1");
    expect(second.stdout).toContain(`append on ${PAGE}`);
    expect(writes()).toHaveLength(1);
  });

  test("pickTarget and planUndo", () => {
    const m = (id: number, op: string, blockIds: string[]) => ({ id, ts: "", op, docId: PAGE, blockIds, pre: [{ id: blockIds[0], markdown: "a" }], post: null });
    expect(pickTarget([m(3, "undo", ["b"]), m(2, "update", ["b"]), m(1, "update", ["a"])])!.id).toBe(1);
    expect(() => planUndo(m(1, "delete", ["a"]))).toThrow("cannot undo deletes");
    expect(() => planUndo(m(1, "move", ["a"]))).toThrow("cannot undo moves");
  });
});

// every command that changes or removes something in Craft
const DESTRUCTIVE: string[][] = [
  ["undo", ID], ["undo", "--last"], ["patch", PAGE, "--old", "a", "--new", "b"],
  ["blocks", "rm", ID], ["blocks", "update", ID, "--markdown", "x"], ["blocks", "mv", ID, "--to", PAGE],
  ["blocks", "append", PAGE, "--markdown", "x"], ["blocks", "insert", PAGE, "--file", "x.json"], ["blocks", "mermaid", PAGE, "--code", "x"],
  ["docs", "rm", ID], ["docs", "mv", ID, "--to", "unsorted"], ["docs", "mk", "Title"],
  ["folders", "rm", ID], ["folders", "mv", ID, "--to", "root"], ["folders", "mk", "Name"],
  ["col", "rm", ID], ["col", "items", "rm", PAGE, ID], ["col", "items", "update", PAGE, "--file", "x.json"], ["col", "items", "add", PAGE, "--file", "x.json"],
  ["col", "views", "rm", PAGE, ID], ["col", "schema", "set", PAGE, "--file", "x.json"], ["col", "mk", "--file", "x.json", "--parent", PAGE],
  ["wb", "el", "rm", PAGE, ID], ["wb", "mk", "--parent", PAGE],
  ["tasks", "rm", ID], ["tasks", "update", ID, "--state", "done"], ["tasks", "add", "x", "--to", "inbox"],
  ["reminders", "rm", ID], ["reminders", "complete", ID], ["reminders", "reschedule", ID, "--at", "none"], ["reminders", "add", ID],
  ["media", "replace", ID, "x.png"], ["daily", "log", "x"], ["upload", "x.png", "--parent", PAGE], ["comment", ID, "text"],
  ["raw", "DELETE", "/blocks"], ["profiles", "rm", "default"], ["setup", "--url", "http://x", "--key", "k"],
];

describe("every destructive command", () => {
  for (const args of DESTRUCTIVE) {
    test(`${args.join(" ")} --help / -h print help and send nothing`, async () => {
      for (const flag of ["--help", "-h"]) {
        const result = await run([...args, flag]);
        expect([flag, result.code]).toEqual([flag, 0]);
        expect(result.stdout.toLowerCase()).toMatch(/usage|craft /);
      }
      expect(requests).toEqual([]);
    });

    test(`${args.join(" ")} --bogus fails before any request`, async () => {
      const result = await run([...args, "--bogus-flag"]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("unknown flag --bogus-flag");
      expect(requests).toEqual([]);
    });
  }

  test("the list covers every registered write command", () => {
    const covered = new Set(DESTRUCTIVE.map((a) => prepare([...a]).argv.slice(0, 2).join(" ")));
    const writes = Object.keys(COMMANDS).filter((p) => / (rm|mv|mk|update|append|insert|mermaid)$/.test(p) || ["undo", "patch", "upload", "comment", "raw"].includes(p));
    for (const path of writes) expect([path, [...covered].some((c) => c === path || c.startsWith(`${path} `) || path.startsWith(c))]).toEqual([path, true]);
  });
});
