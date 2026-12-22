// help and flag registry. main.ts answers every --help from here before dispatch,
// so asking for help never reads stdin, builds a client or sends a request.
import type { FlagSpec } from "./args.ts";

type FlagDef = [type: "string" | "number" | "boolean" | "multi", about: string, short?: string];

export interface CommandHelp {
  about: string;
  usage: string[];
  flags?: Record<string, FlagDef>;
  notes?: string[];
  examples?: string[];
  /** the command prints its own help and validates its own flags */
  own?: boolean;
}

const READ_FLAGS: Record<string, FlagDef> = {
  depth: ["number", "levels of nested blocks (API read)"],
  metadata: ["boolean", "include created/modified metadata (API read)"],
  raw: ["boolean", "do not clean up the API response"],
  links: ["boolean", "append backlinks (API read)"],
  "no-links": ["boolean", "accepted for compatibility; links are off by default"],
  exhaustive: ["boolean", "legacy full backlink scan (slow)"],
  lines: ["string", "A:B, 1-based inclusive line range"],
  head: ["number", "first N lines"],
  outline: ["boolean", "headings with line numbers"],
  budget: ["number", "cap output at N characters"],
};

const { metadata: _metadata, ...CAT_FLAGS } = READ_FLAGS;

const PLACE_FLAGS: Record<string, FlagDef> = {
  date: ["string", "target daily note: YYYY-MM-DD, today, yesterday, tomorrow"],
  sibling: ["string", "place next to this block"],
  position: ["string", "start|end (default end); with --sibling before|after (default after)"],
};

const PARENT_PLACE_FLAGS: Record<string, FlagDef> = {
  parent: ["string", "target page id"],
  ...PLACE_FLAGS,
};

const FILE: FlagDef = ["string", "JSON file (or pipe it in)"];

export const COMMANDS: Record<string, CommandHelp> = {
  setup: {
    about: "Store and verify credentials.",
    usage: ["craft setup --url URL --key KEY [--name PROFILE]"],
    flags: { url: ["string", "Craft API URL"], key: ["string", "API key"], name: ["string", "profile name (default: default)"] },
    notes: ["Get both from Craft > Connections > New API Connection."],
  },
  doctor: { about: "Verify auth, API, read source and local cache.", usage: ["craft doctor [--json]"] },
  whoami: { about: "Show the active profile and space.", usage: ["craft whoami [--json]"] },
  "agent-context": { about: "JSON manifest of commands, read routing and exit codes.", usage: ["craft agent-context"] },
  which: { about: "Find the command for a capability.", usage: ["craft which <capability> [--json]"], examples: ["craft which diagram"] },
  version: { about: "Print the version.", usage: ["craft --version"] },
  source: {
    about: "Show or save the read source.",
    usage: ["craft source [auto|api|local] [--json]"],
    notes: ["auto: local Craft Desktop cache first, REST fallback. Keep auto on macOS; use api on hosts without Craft."],
  },
  mode: { about: "Legacy alias for source.", usage: ["craft mode [api|hybrid]"] },
  profiles: { about: "Manage saved connections.", usage: ["craft profiles ls", "craft profiles use <name>", "craft profiles rm <name>"] },
  "profiles ls": { about: "List saved connections.", usage: ["craft profiles ls [--json]"] },
  "profiles use": { about: "Set the default connection.", usage: ["craft profiles use <name>"] },
  "profiles rm": { about: "Remove a saved connection.", usage: ["craft profiles rm <name>"] },

  folders: { about: "List and manage folders.", usage: ["craft folders [ls|mk|mv|rm]"], flags: { table: ["boolean", "flat table"], tree: ["boolean", "indented tree (default)"] } },
  "folders ls": { about: "List folders.", usage: ["craft folders ls [--table] [--json]"], flags: { table: ["boolean", "flat table"], tree: ["boolean", "indented tree (default)"] } },
  "folders mk": { about: "Create folders.", usage: ["craft folders mk <name>... [--parent ID]"], flags: { parent: ["string", "parent folder id"] } },
  "folders mv": { about: "Move folders.", usage: ["craft folders mv <id>... --to root|ID"], flags: { to: ["string", "root or a folder id"] } },
  "folders rm": { about: "Delete folders.", usage: ["craft folders rm <id>..."] },

  docs: { about: "List, read and manage documents.", usage: ["craft docs <ls|dump|search|get|daily|mk|mv|rm|open>"] },
  "docs ls": {
    about: "List documents.",
    usage: ["craft docs ls [--location L | --folder ID] [--json]"],
    flags: {
      location: ["string", "unsorted|trash|templates|daily_notes"],
      folder: ["string", "folder id"],
      metadata: ["boolean", "force the API list with metadata"],
      "modified-since": ["string", "ISO date"],
      "created-since": ["string", "ISO date"],
    },
    notes: ["Unfiltered lists come from the local cache; filters use the API."],
  },
  "docs dump": {
    about: "Dump every cached document of the active space as Markdown in one JSON object.",
    usage: ["craft docs dump --json [--profile NAME]"],
    notes: [
      "Output: {source, spaceId, note, total, missingCount, items: [{id, title, markdown, missing}]}. id is the document root id.",
      "Local cache only, never the API. A document without a readable cached body has markdown null and missing true.",
      "The cache can be stale, can still list deleted or trashed documents, and lacks documents never synced to this Mac. Confirm with --source api before acting on a result.",
      "Reads only the space of the active profile. Stops after 60 s; CRAFT_LOCAL_TIMEOUT_MS changes that.",
    ],
    examples: ["craft docs dump --json > dump.json"],
  },
  "docs search": {
    about: "Search all documents.",
    usage: ["craft search <pattern> [--include] [--folder ID] [--json]"],
    flags: {
      include: ["boolean", "plain word match instead of a regex"],
      "fetch-blocks": ["boolean", "return matching blocks with ids (API)"],
      ids: ["string", "comma-separated document ids"],
      folder: ["string", "folder id"],
      location: ["string", "unsorted|trash|templates|daily_notes"],
      metadata: ["boolean", "include metadata (API)"],
      "modified-since": ["string", "ISO date"],
      "created-since": ["string", "ISO date"],
    },
    notes: ["Patterns are RE2 regular expressions: no look-around. Use blocks search inside one document."],
    examples: ["craft search 'invoice.*2026'", "craft search invoice --include --fetch-blocks --json"],
  },
  "docs get": {
    about: "Read a document, page or card. Markdown by default.",
    usage: ["craft read <id> [--outline | --lines A:B | --head N] [--budget N]", "craft docs get <id> [--json] [--depth N] [--links]"],
    flags: READ_FLAGS,
    notes: ["Markdown comes from the local cache and has no block ids. Use --json to get ids before editing.", "Right after a write, add --source api: the cache syncs with a delay."],
  },
  "docs daily": {
    about: "Read a daily note.",
    usage: ["craft docs daily [DATE] [--json] [--depth N]"],
    flags: READ_FLAGS,
    notes: ["DATE: YYYY-MM-DD, today (default), yesterday, tomorrow."],
  },
  "docs mk": {
    about: "Create documents.",
    usage: ["craft docs mk <title>... [--folder ID | --location L]"],
    flags: { folder: ["string", "folder id"], location: ["string", "unsorted|templates"], title: ["string", "ignored; titles are arguments"] },
    notes: ["The new document's root block id is the id to write to."],
  },
  "docs mv": { about: "Move documents.", usage: ["craft docs mv <id>... --to unsorted|templates|FOLDER_ID"], flags: { to: ["string", "unsorted, templates or a folder id"] }, notes: ["ids must be document roots. a subpage or block id is refused: Craft would move the whole containing document. use craft blocks mv for subpages."] },
  "docs rm": { about: "Move documents to trash.", usage: ["craft docs rm <id>..."], notes: ["ids must be document roots. a subpage or block id is refused: Craft would trash the whole containing document. use craft blocks rm for subpages."] },
  "docs open": { about: "Open a document in the Craft app.", usage: ["craft docs open <id>"] },
  cat: {
    about: "Read several documents into one output.",
    usage: ["craft cat <id> [id...] [--budget N]"],
    flags: CAT_FLAGS,
  },
  diff: { about: "Compare a document with its last journal snapshot.", usage: ["craft diff <docId|blockId>"] },

  blocks: { about: "Read and write blocks.", usage: ["craft blocks <get|search|append|insert|mermaid|update|mv|rm>"], notes: ["Writing Markdown: append. Exact styles: insert. Changing one phrase: craft patch."] },
  "blocks get": {
    about: "Read a block and its children.",
    usage: ["craft blocks get <id> [--json] [--depth N]", "craft blocks get --date DATE [--json]"],
    flags: { ...READ_FLAGS, date: ["string", "read a daily note instead of an id"] },
    notes: ["--json returns block ids, styles and nesting. Markdown output has no ids."],
  },
  "blocks search": {
    about: "Search inside one document.",
    usage: ["craft blocks search <docId> <pattern> [--before N] [--after N] [--case]"],
    flags: {
      before: ["number", "blocks of context before"],
      after: ["number", "blocks of context after"],
      case: ["boolean", "case-sensitive"],
      fetch: ["boolean", "return full blocks"],
    },
  },
  "blocks append": {
    about: "Add Markdown to a page, a daily note or next to a block.",
    usage: ["craft blocks append <pageId>|--date DATE|--sibling ID (--markdown STR | --file F | -)"],
    flags: { ...PLACE_FLAGS, markdown: ["string", "Markdown text"], file: ["string", "Markdown file"] },
    notes: ["Craft splits the Markdown into blocks."],
    examples: ["craft blocks append PAGE --file notes.md", "craft blocks append --sibling BLOCK --position before --markdown '## Title'"],
  },
  "blocks insert": {
    about: "Add typed blocks from JSON, for styles Markdown cannot express.",
    usage: ["craft blocks insert <pageId>|--date DATE|--sibling ID (--file blocks.json | -)"],
    flags: { ...PLACE_FLAGS, file: FILE },
    notes: [
      "Input: an array of blocks or {\"blocks\": [...]}.",
      "Keys: type, markdown, textStyle, listStyle, indentationLevel, decorations, color, font, content.",
      "Code language uses the full name (javascript, not js). Unknown keys fail with 'Invalid input'.",
    ],
    examples: [
      `echo '[{"type":"text","textStyle":"h3","markdown":"Result"}]' | craft blocks insert PAGE -`,
      `echo '[{"type":"text","listStyle":"toggle","markdown":"Log"},{"type":"text","listStyle":"bullet","indentationLevel":1,"markdown":"inside"}]' | craft blocks insert --sibling BLOCK -`,
    ],
  },
  "blocks mermaid": {
    about: "Add a Mermaid diagram that Craft renders inside the document.",
    usage: ["craft blocks mermaid <pageId>|--date DATE|--sibling ID (--code STR | --file diagram.mmd | -)"],
    flags: { ...PLACE_FLAGS, code: ["string", "Mermaid source"], file: ["string", "Mermaid file"] },
    notes: [
      "Craft renders Mermaid code blocks as diagrams. Pass bare Mermaid source, without Markdown fences. The CLI does not validate Mermaid syntax.",
      `Typed equivalent: {"type":"code","language":"mermaid","rawCode":"flowchart LR; A --> B"}`,
    ],
    examples: [`craft blocks mermaid PAGE --code "flowchart LR; Visitor --> App; App --> Database"`],
  },
  "blocks update": {
    about: "Change a block's text or style. Children stay.",
    usage: ["craft blocks update <id> [--markdown STR | --file F | -] [style flags]", "craft blocks update --blocks updates.json|-"],
    flags: {
      markdown: ["string", "new text"],
      file: ["string", "file with the new text"],
      style: ["string", "body|h1|h2|h3|h4|caption|page|card"],
      list: ["string", "none|bullet|numbered|toggle|task"],
      indent: ["number", "indentation level, 0 = none"],
      color: ["string", "#RRGGBB"],
      decorations: ["string", "comma list of callout,quote; none clears"],
      align: ["string", "left|center|right"],
      "task-state": ["string", "todo|done|canceled"],
      font: ["string", "system|serif|mono|rounded"],
      blocks: ["string", "JSON array of {id, ...} for many blocks; sent as written"],
      parent: ["string", "document id to file this change under in craft log"],
    },
    notes: [
      "New text keeps heading style, list style and indentation unless the text or a flag sets its own.",
      "Make a heading plain with --style body. Style flags alone leave the text untouched.",
    ],
    examples: ["craft blocks update BLOCK --markdown 'New title'", "craft blocks update BLOCK --list toggle --indent 1"],
  },
  "blocks mv": {
    about: "Move blocks.",
    usage: ["craft blocks mv <id>... --to PAGE|--date DATE|--sibling ID [--position P]"],
    flags: { ...PLACE_FLAGS, to: ["string", "target page id"] },
  },
  "blocks rm": { about: "Delete blocks and their children.", usage: ["craft blocks rm <id>..."], notes: ["undo cannot restore deleted blocks; their content stays in craft log."] },
  patch: {
    about: "Find and replace text inside one block of a document.",
    usage: ["craft patch <docId> --old STR --new STR [--dry-run]"],
    flags: { old: ["string", "text to find; must match exactly one block"], new: ["string", "replacement"], file: ["string", "file with old text, a --- line, new text"] },
    notes: ["Matches block Markdown as --json shows it, including **bold** and link markup."],
  },
  undo: {
    about: "Revert one CLI change from the journal, after showing it and asking.",
    usage: ["craft undo <id> [--dry-run] [--yes] [--force]", "craft undo --last [--dry-run] [--yes]"],
    flags: {
      "dry-run": ["boolean", "show what would be reverted; reads and writes nothing in Craft"],
      yes: ["boolean", "revert without asking; required when not on a terminal", "y"],
      force: ["boolean", "revert even if the block changed since"],
      last: ["boolean", "newest change on this machine, whoever made it"],
    },
    notes: [
      "<id> is the id craft log shows: the target page for append and insert, the block for update.",
      "Undo first prints the journal entry, document, time and each block's text now and after.",
      "On a terminal it asks y/N. Elsewhere it refuses without --yes and exits 1.",
      "Running undo again reverts the next older change, never the previous undo.",
      "There is no redo: Craft's API has none. The text an undo replaced stays in craft log --json.",
      "Deletes and moves cannot be undone.",
    ],
    examples: ["craft undo PAGE --dry-run", "craft undo PAGE --yes"],
  },
  log: { about: "Show changes made through the CLI.", usage: ["craft log [docId] [--last N] [--since DATE]"], flags: { last: ["number", "number of entries"], since: ["string", "ISO date"] }, notes: ["Entries are filed under the write target: the page for append and insert, the block for update. Other agents on this machine share the log."] },
  comment: { about: "Comment on a block.", usage: ["craft comment <blockId> <text>"] },
  upload: {
    about: "Upload a file as a block.",
    usage: ["craft upload <file> --parent ID|--date DATE|--sibling ID [--position P]"],
    flags: { ...PARENT_PLACE_FLAGS, "content-type": ["string", "MIME type; guessed from the extension"] },
  },

  col: { about: "Collections (databases).", usage: ["craft col <ls|schema|items|views|mk|rm>"] },
  "col ls": { about: "List collections.", usage: ["craft col ls [--doc ID] [--json]"], flags: { doc: ["string", "document id"] } },
  "col mk": {
    about: "Create a collection.",
    usage: ["craft col mk --file schema.json --parent ID|--date DATE|--sibling ID"],
    flags: { ...PARENT_PLACE_FLAGS, file: ["string", "schema JSON"] },
    notes: ["Property types include text, number, date, boolean, url, singleSelect and multiSelect. Selects list their options."],
    examples: [
      `echo '{"name":"Tracker","contentPropDetails":{"key":"title","name":"Title"},"properties":[{"key":"status","name":"Status","type":"singleSelect","options":[{"name":"todo"},{"name":"done"}]}]}' > schema.json`,
      "craft col mk --file schema.json --parent PAGE",
    ],
  },
  "col rm": { about: "Delete a collection block.", usage: ["craft col rm <collectionId>"] },
  "col schema": {
    about: "Show or replace a collection schema.",
    usage: ["craft col schema <collectionId> [--format schema|json-schema-items]", "craft col schema set <collectionId> --file schema.json"],
    flags: { format: ["string", "schema|json-schema-items (default)"], file: ["string", "schema JSON for set"] },
    notes: ["json-schema-items is the exact shape items add and items update accept."],
  },
  "col items": {
    about: "List, add, change and remove collection items.",
    usage: ["craft col items <collectionId> [filters] [--flat] [--json]", "craft col items add|update <collectionId> (--file F | -)", "craft col items rm <collectionId> <itemId>..."],
    flags: {
      status: ["string", "status option"],
      prop: ["multi", "key=value, repeatable"],
      text: ["string", "text search"],
      q: ["string", "alias for --text"],
      assignee: ["string", "one assignee tag"],
      forai: ["string", "yes|no"],
      forAI: ["string", "yes|no"],
      byai: ["string", "yes|no"],
      byAI: ["string", "yes|no"],
      limit: ["number", "max items"],
      depth: ["number", "item content levels"],
      flat: ["boolean", "lift properties to the top level"],
      preview: ["boolean", "keep content previews"],
      raw: ["boolean", "unshaped API items"],
      file: FILE,
    },
    notes: ["Run craft col schema ID first: property keys and option names must match.", "An item body is a page: write to it with blocks append ITEM_ID."],
    examples: [`echo '[{"title":"New","properties":{"status":"todo"}}]' | craft col items add COL -`, `echo '[{"id":"ITEM","properties":{"status":"done"}}]' | craft col items update COL -`],
  },
  "col views": {
    about: "List and manage collection views.",
    usage: ["craft col views <collectionId>", "craft col views create <collectionId> --file view.json", "craft col views update <collectionId> <viewId> --file view.json", "craft col views active|rm <collectionId> <viewId>"],
    flags: { file: ["string", "view JSON"] },
  },

  wb: { about: "Whiteboards.", usage: ["craft wb mk --parent ID|--date DATE|--sibling ID", "craft wb el <ls|add|update|rm> <whiteboardId>"] },
  "wb mk": { about: "Create a whiteboard block.", usage: ["craft wb mk --parent ID|--date DATE|--sibling ID [--position P]"], flags: PARENT_PLACE_FLAGS },
  "wb el": {
    about: "Read and write whiteboard elements.",
    usage: ["craft wb el ls <whiteboardId>", "craft wb el add|update <whiteboardId> (--file elements.json | -)", "craft wb el rm <whiteboardId> <elementId>..."],
    flags: { file: FILE },
  },

  links: {
    about: "Backlinks, outgoing links and link maps.",
    usage: ["craft links in|out <id> [--level document|block] [--doc ROOT] [--scan]", "craft links map [--from ID] [--to ID] [--from-date D] [--to-date D] [--all]"],
    flags: {
      level: ["string", "document|block"],
      doc: ["string", "root document id for a card or block id"],
      scan: ["boolean", "find the root document by scanning (slow)"],
      "include-self": ["boolean", "include links within the same document"],
      from: ["string", "source document id"],
      to: ["string", "target document id"],
      "from-date": ["string", "daily note start"],
      "to-date": ["string", "daily note end"],
      limit: ["number", "page size"],
      cursor: ["string", "page cursor"],
      all: ["boolean", "all pages"],
      legacy: ["boolean", "old title search"],
      text: ["string", "legacy link text"],
      exhaustive: ["boolean", "legacy full scan"],
      folder: ["string", "legacy folder filter"],
      concurrency: ["number", "legacy scan concurrency"],
    },
  },
  raw: {
    about: "Call any REST path.",
    usage: ["craft raw <METHOD> <path> [--query k=v] [--body FILE|-]"],
    flags: { query: ["multi", "k=v, repeatable"], body: ["string", "JSON file, or - for stdin"] },
    notes: ["Only for what the commands above cannot do: raw writes skip the journal and undo."],
  },

  daily: { about: "Daily log entries. To read a daily note: craft docs daily.", usage: [], own: true },
  tasks: { about: "Tasks.", usage: [], own: true },
  reminders: { about: "Block reminders.", usage: [], own: true },
  skills: { about: "Automation skills.", usage: [], own: true },
  lib: { about: "Skill library.", usage: [], own: true },
  media: { about: "Media blocks.", usage: [], own: true },
};

const COMMAND_ALIASES: Record<string, string[]> = {
  read: ["docs", "get"],
  get: ["docs", "get"],
  search: ["docs", "search"],
  find: ["docs", "search"],
  documents: ["docs"],
  doc: ["docs"],
  block: ["blocks"],
  folder: ["folders"],
  collections: ["col"],
  collection: ["col"],
  whiteboards: ["wb"],
  whiteboard: ["wb"],
  task: ["tasks"],
  reminder: ["reminders"],
  dailies: ["docs", "daily"],
};

const SUB_ALIASES: Record<string, Record<string, string[]>> = {
  folders: { list: ["ls"], create: ["mk"], move: ["mv"], delete: ["rm"] },
  docs: { list: ["ls"], create: ["mk"], move: ["mv"], delete: ["rm"], read: ["get"] },
  blocks: { delete: ["rm"], move: ["mv"], edit: ["update"] },
  profiles: { list: ["ls"], remove: ["rm"] },
  col: {
    list: ["ls"], create: ["mk"], view: ["views"], item: ["items"],
    "items-list": ["items"], "items-ls": ["items"], "items-get": ["items"], "items-add": ["items", "add"],
    "items-update": ["items", "update"], "items-delete": ["items", "rm"],
    "schema-get": ["schema"], "schema-update": ["schema", "set"], "schema-set": ["schema", "set"],
  },
  wb: { create: ["mk"], elements: ["el"] },
};

/** Subcommands with no safe single translation. */
const SUB_HINTS: Record<string, string> = {
  "blocks add": "use `craft blocks append` for Markdown or `craft blocks insert` for typed JSON",
  "blocks create": "use `craft blocks append` for Markdown or `craft blocks insert` for typed JSON",
  "blocks patch": "use `craft patch <docId> --old STR --new STR`",
  "blocks replace": "use `craft patch <docId> --old STR --new STR`",
  "docs append": "use `craft blocks append <pageId>`",
  "docs update": "use `craft blocks update <id>` or `craft patch <docId>`",
  "daily get": "use `craft docs daily [DATE]`",
  "daily read": "use `craft docs daily [DATE]`",
};

/** Rewrite MCP-style and long names to the names commands are documented under. */
export function canonicalArgv(argv: string[]): string[] {
  const [cmd, ...rest] = argv;
  if (cmd === undefined) return argv;
  const head = COMMAND_ALIASES[cmd];
  const out = head ? [...head, ...rest] : argv;
  const sub = SUB_ALIASES[out[0]!]?.[out[1] ?? ""];
  return sub ? [out[0]!, ...sub, ...out.slice(2)] : out;
}

/** Longest registered command path at the start of argv. */
export function commandPath(argv: string[]): string | undefined {
  const two = argv.slice(0, 2).join(" ");
  if (argv.length > 1 && COMMANDS[two]) return two;
  return argv[0] !== undefined && COMMANDS[argv[0]] ? argv[0] : undefined;
}

export function subcommands(group: string): string[] {
  return Object.keys(COMMANDS).filter((path) => path.startsWith(`${group} `)).map((path) => path.slice(group.length + 1));
}

export function subcommandHint(group: string, sub: string): string | undefined {
  return SUB_HINTS[`${group} ${sub}`];
}

export function flagSpec(path: string): Record<string, FlagSpec> {
  const out: Record<string, FlagSpec> = {};
  for (const [name, [type]] of Object.entries(COMMANDS[path]?.flags ?? {})) {
    const def = COMMANDS[path]!.flags![name]!;
    out[name] = type === "multi" ? { type: "string", multi: true } : { type, ...(def[2] ? { alias: def[2] } : {}) };
  }
  return out;
}

/** --help anywhere before "--" wins; -h counts only where a flag can stand first. */
export function wantsHelp(argv: string[]): boolean {
  const end = argv.indexOf("--");
  const scope = end === -1 ? argv : argv.slice(0, end);
  return scope.includes("--help") || scope.at(-1) === "-h" || scope[0] === "-h" || scope[1] === "-h";
}

export function renderHelp(path: string): string {
  const help = COMMANDS[path]!;
  const lines = [help.about, "", "Usage", ...help.usage.map((u) => `  ${u}`)];
  const subs = path.includes(" ") ? [] : subcommands(path);
  if (subs.length) {
    const width = Math.max(...subs.map((s) => s.length));
    lines.push("", "Commands", ...subs.map((s) => `  ${s.padEnd(width)}  ${COMMANDS[`${path} ${s}`]!.about}`));
    lines.push("", `Run 'craft ${path} <command> --help' for flags.`);
  }
  const flags = Object.entries(help.flags ?? {});
  if (flags.length) {
    const label = ([name, [type, , short]]: [string, FlagDef]) => `${short ? `-${short}, ` : ""}--${name}${type === "boolean" ? "" : type === "number" ? " N" : " VALUE"}`;
    const width = Math.max(...flags.map((f) => label(f).length));
    lines.push("", "Flags", ...flags.map((f) => `  ${label(f).padEnd(width)}  ${f[1][1]}`));
  }
  if (help.notes?.length) lines.push("", ...help.notes);
  if (help.examples?.length) lines.push("", "Examples", ...help.examples.map((e) => `  ${e}`));
  lines.push("", "Global: --json  --select FIELDS  --source auto|api|local  --profile NAME  --dry-run (writes)  --quiet");
  return lines.join("\n");
}
