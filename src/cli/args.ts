// tiny arg parser — no deps, no magic. each command calls parse() with its own spec.

export interface ArgSpec {
  /** positional arg names in order; use "..." suffix for rest */
  positional?: string[];
  /** flag name → { type, alias, multi } */
  flags?: Record<string, FlagSpec>;
  /** forward unknown flags instead of rejecting them (only for commands that pass args to another program) */
  passthrough?: boolean;
}

export interface FlagSpec {
  type: "string" | "number" | "boolean";
  alias?: string;
  multi?: boolean;
}

export interface ParsedArgs {
  positional: string[];
  flags: Record<string, any>;
}

const LONG_FLAG = /^--[A-Za-z][\w-]*(=|$)/;
const SHORT_FLAG = /^-[A-Za-z]+$/;

/** Flags agents borrow from Craft MCP, the REST API and other CLIs. */
const FLAG_HINTS: Record<string, string> = {
  format: "Markdown is the default; use --json for JSON",
  output: "Markdown or text is the default; use --json for JSON",
  content: "use --markdown STR, or --file F",
  body: "use --markdown STR, or --file F",
  id: "pass the id as the first argument",
  "page-id": "pass the id as the first argument",
  pageId: "pass the id as the first argument",
  "doc-id": "pass the id as the first argument",
  "block-id": "pass the id as the first argument",
  "max-depth": "use --depth N",
  maxDepth: "use --depth N",
  "sibling-id": "use --sibling ID",
  siblingId: "use --sibling ID",
  "text-style": "use --style",
  textStyle: "use --style",
  "list-style": "use --list",
  listStyle: "use --list",
  "indentation-level": "use --indent N",
  indentationLevel: "use --indent N",
};

export function closest(word: string, options: string[]): string | undefined {
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const option of options) {
    const d = distance(word.toLowerCase(), option.toLowerCase());
    if (d < bestDistance) { best = option; bestDistance = d; }
  }
  return bestDistance <= Math.max(1, Math.floor(word.length / 3)) ? best : undefined;
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}

export function unknownFlagMessage(name: string, known: string[]): string {
  const hint = FLAG_HINTS[name];
  const near = closest(name, known);
  const tip = hint ?? (near ? `did you mean --${near}?` : undefined);
  return `unknown flag --${name}${tip ? ` (${tip})` : ""}`;
}

export function parseArgs(argv: string[], spec: ArgSpec = {}): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, any> = {};
  const specFlags = spec.flags ?? {};
  const aliasMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(specFlags)) {
    if (v.alias) aliasMap[v.alias] = k;
    if (v.type === "boolean") flags[k] = false;
    if (v.multi) flags[k] = [];
  }

  const cast = (name: string, type: FlagSpec["type"], val: string): string | number => {
    if (type !== "number") return val;
    const n = Number(val);
    if (val.trim() === "" || Number.isNaN(n)) throw new Error(`flag --${name} needs a number, got "${val}"`);
    return n;
  };

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i]!;
    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (LONG_FLAG.test(arg)) {
      const eq = arg.indexOf("=");
      const nameRaw = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      const inlineVal = eq === -1 ? undefined : arg.slice(eq + 1);
      const name = aliasMap[nameRaw] ?? nameRaw;
      const def = specFlags[name];
      if (!def) {
        if (!spec.passthrough) throw new Error(unknownFlagMessage(nameRaw, Object.keys(specFlags)));
        flags[name] = inlineVal ?? (argv[i + 1] && !argv[i + 1]!.startsWith("-") ? argv[++i] : true);
      } else if (def.type === "boolean") {
        flags[name] = inlineVal !== "false";
      } else {
        const val = inlineVal ?? argv[++i];
        if (val === undefined) throw new Error(`flag --${name} requires a value`);
        if (def.multi) (flags[name] ??= []).push(cast(name, def.type, val));
        else flags[name] = cast(name, def.type, val);
      }
    } else if (SHORT_FLAG.test(arg)) {
      for (const l of arg.slice(1)) {
        const name = aliasMap[l];
        if (!name) {
          if (spec.passthrough) continue;
          throw new Error(`unknown flag -${l} (put "--" before text that starts with a dash)`);
        }
        const def = specFlags[name]!;
        if (def.type === "boolean") {
          flags[name] = true;
        } else {
          const val = argv[++i];
          if (val === undefined) throw new Error(`flag -${l} requires a value`);
          flags[name] = cast(name, def.type, val);
        }
      }
    } else {
      // "-", "- list item", "---" and "-5" are values, not flags
      positional.push(arg);
    }
    i++;
  }

  return { positional, flags };
}

/** Read stdin to string when positional arg is "-" or when --stdin */
export async function readStdin(): Promise<string> {
  const reader = Bun.stdin.stream().getReader();
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return new TextDecoder().decode(out);
}
