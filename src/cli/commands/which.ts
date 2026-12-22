import { parseWithGlobals } from "../client-factory.ts";
import { err, jsonOutForArgs, table } from "../format.ts";

const CAPABILITIES = [
  { keys: ["skill library", "remote skill", "catalog", "skill export", "skill picker", "skill sync"], command: "craft lib list --collection <ID> --json", why: "discover metadata; lib pick selects with keywords or optional Jev; get/resource load packages; sync manages mirrors" },
  { keys: ["health", "doctor", "auth", "debug"], command: "craft doctor --json", why: "verify auth, API, source, local store" },
  { keys: ["source", "mode", "local", "api", "linux"], command: "craft source [auto|api|local]", why: "control local-first vs API reads" },
  { keys: ["search", "find", "grep"], command: "craft search <pattern>", why: "vault-wide document search" },
  { keys: ["read", "get", "document", "doc"], command: "craft read <id>", why: "read local-first Markdown with API fallback" },
  { keys: ["outline", "heading", "range", "lines", "budget"], command: "craft read <id> --outline", why: "find heading line numbers, then read --lines A:B; cap output with --budget N" },
  { keys: ["daily", "today", "journal"], command: "craft docs daily [date]", why: "fetch daily note" },
  { keys: ["daily log", "log entry"], command: "craft daily log --help", why: "write or update a verified daily log entry" },
  { keys: ["append", "write", "markdown"], command: "craft blocks append <pageId|--date DATE|--sibling ID> --markdown STR", why: "append markdown content" },
  { keys: ["insert", "before", "after", "place", "sibling", "position"], command: "craft blocks append --sibling <blockId> --position before|after --markdown STR", why: "place content next to a block; blocks insert takes the same target for typed blocks" },
  { keys: ["typed", "callout", "toggle", "styled"], command: "craft blocks insert <pageId> --file blocks.json", why: "add blocks with exact styles" },
  { keys: ["style", "indent", "color", "rename", "retitle", "update"], command: "craft blocks update <blockId> [--markdown STR] [--style S] [--list S] [--indent N]", why: "change a block's text or look" },
  { keys: ["block ids", "structure", "json"], command: "craft blocks get <id> --json", why: "read ids, styles and nesting before editing" },
  { keys: ["move"], command: "craft blocks mv <id>... --sibling <blockId>", why: "move blocks next to another block or to a page" },
  { keys: ["mermaid", "diagram", "flowchart", "architecture"], command: "craft blocks mermaid <pageId|--date DATE|--sibling ID> --file diagram.mmd", why: "insert a native Mermaid code block; Craft renders it as a diagram (also --code STR or stdin with -)" },
  { keys: ["edit", "replace", "patch"], command: "craft patch <docId> --old STR --new STR", why: "surgical block edit" },
  { keys: ["task", "tasks", "todo", "find task", "deadline", "overdue"], command: "craft tasks --state todo --json", why: "list and filter all tasks across the space" },
  { keys: ["add task", "create task", "task inbox"], command: "craft tasks add <markdown> --to inbox|daily|doc", why: "create task" },
  { keys: ["reminder", "reminders", "save for later", "notify", "notification"], command: "craft reminders --status incomplete --json", why: "list and manage block reminders" },
  { keys: ["collection", "collections", "database", "kanban", "gallery", "view", "views", "board"], command: "craft col views <collectionId>", why: "manage collection view configuration and active view" },
  { keys: ["upload", "image", "file", "media"], command: "craft upload <file> (--parent ID | --date D | --sibling ID)", why: "upload and insert media" },
  { keys: ["local media", "media path", "offline asset"], command: "craft media local <blockId>", why: "resolve on-device Craft media" },
  { keys: ["replace media", "swap media", "edited media"], command: "craft media replace <blockId> <file>", why: "safely replace an existing media block" },
  { keys: ["skills", "skill", "automation", "extension"], command: "craft skills search <query>", why: "discover bundled/local automation skills" },
  { keys: ["analyze", "analysis", "video", "audio", "transcript", "media"], command: "craft media analyze <blockId>", why: "analyze a Craft media block with OpenAI-backed bundled skill" },
  { keys: ["backlink", "backlinks", "incoming", "links"], command: "craft links in <id>", why: "find backlinks (Craft /internal-links)" },
  { keys: ["outgoing", "references", "forthlinks", "links"], command: "craft links out <id>", why: "documents a doc references" },
  { keys: ["link graph", "link map", "daily links"], command: "craft links map [--from-date today]", why: "raw link pairs for the space or a daily note" },
  { keys: ["undo", "revert"], command: "craft undo <id> --dry-run", why: "preview the last change to an id; revert it with --yes" },
  { keys: ["history", "log", "journal"], command: "craft log [docId]", why: "show mutation journal" },
  { keys: ["dump", "bulk", "export"], command: "craft docs dump --json", why: "all cached documents as Markdown (local cache only)" },
  { keys: ["multi", "cat", "batch"], command: "craft cat <id> [id...]", why: "read multiple docs" },
];

export async function runWhich(argv: string[]): Promise<void> {
  const args = parseWithGlobals(argv);
  const query = args.positional.join(" ").toLowerCase();
  if (!query) throw new Error("usage: craft which <capability>");
  const matches = CAPABILITIES.filter((item) =>
    item.keys.some((key) => query.includes(key) || key.includes(query))
  ).map(({ command, why, keys }) => ({ command, why, matches: keys.join(",") }));

  if (matches.length === 0) {
    console.error(err(`no command found for capability: ${query}`));
    process.exit(4);
  }
  if (args.flags.json) {
    console.log(jsonOutForArgs({ items: matches }, args.flags));
    return;
  }
  console.log(table(matches, ["command", "why"]));
}
