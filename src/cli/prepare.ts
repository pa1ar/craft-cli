import { closest, type FlagSpec } from "./args.ts";
import { GLOBAL_FLAGS, parseWithGlobals } from "./client-factory.ts";
import { COMMANDS, canonicalArgv, commandPath, flagSpec, renderHelp, subcommandHint, subcommands, wantsHelp } from "./help.ts";

export interface Prepared {
  argv: string[];
  /** set when the call only asked for help */
  help?: string;
  exitCode?: number;
}

/** groups that list something when called without a subcommand */
const BARE_OK = new Set(["folders", "profiles", "links"]);

/**
 * Runs before any command: answers --help, rejects unknown commands and flags.
 * Nothing in here touches the network, stdin or config.
 */
export function prepare(input: string[]): Prepared {
  // global flags may come before the command
  let first = 0;
  while (first < input.length && input[first]!.startsWith("-")) {
    const token = input[first]!;
    const [name, inline] = token.replace(/^--/, "").split("=");
    const def = token.startsWith("--") ? GLOBAL_FLAGS[name!] : undefined;
    if (!def) throw new Error(`unknown flag ${token} before the command; run 'craft --help'`);
    first += def.type !== "boolean" && inline === undefined ? 2 : 1;
  }
  const [head = "", ...tail] = input.slice(first);
  // zsh does not split variables, so `craft $cmd` can arrive as one word
  let argv = canonicalArgv([...head.trim().split(/\s+/).filter(Boolean), ...tail, ...input.slice(0, first)]);
  const cmd = argv[0];
  if (cmd === undefined) throw new Error("no command given; run 'craft --help'");

  const path = commandPath(argv);
  if (!path) {
    const near = closest(cmd, Object.keys(COMMANDS).filter((c) => !c.includes(" ")));
    throw new Error(`unknown command: ${cmd}${near ? ` (did you mean craft ${near}?)` : ""}; run 'craft --help' or 'craft which <capability>'`);
  }
  if (COMMANDS[path]!.own) {
    const hint = argv[1] !== undefined ? subcommandHint(path, argv[1]) : undefined;
    if (hint && !wantsHelp(argv.slice(1))) throw new Error(`unknown: ${path} ${argv[1]}; ${hint}`);
    return { argv: wantsHelp(argv.slice(1)) ? [path, "--help"] : argv };
  }

  const subs = path.includes(" ") ? [] : subcommands(path);
  const sub = argv[1];
  if (wantsHelp(argv.slice(1)) || (subs.length > 0 && sub === undefined && !BARE_OK.has(path))) {
    return { argv, help: renderHelp(path), exitCode: wantsHelp(argv.slice(1)) ? 0 : 1 };
  }
  if (subs.length > 0 && sub !== undefined && !sub.startsWith("-")) {
    const near = closest(sub, subs);
    const tip = subcommandHint(path, sub) ?? (near ? `did you mean craft ${path} ${near}?` : `use ${subs.join("|")}`);
    throw new Error(`unknown: ${path} ${sub}; ${tip}`);
  }
  if (!COMMANDS[path]!.flags?.format) argv = translateFormat(argv, { ...flagSpec(path), ...GLOBAL_FLAGS });
  try {
    parseWithGlobals(argv.slice(path.split(" ").length), { flags: flagSpec(path) });
  } catch (e) {
    throw new Error(`${(e as Error).message}; run 'craft ${path} --help'`);
  }
  return { argv };
}

/** Accept MCP's `--format json|markdown` as --json or the default output. */
function translateFormat(argv: string[], spec: Record<string, FlagSpec>): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token === "--") return [...out, ...argv.slice(i)];
    const takesValue = token.startsWith("--") && spec[token.slice(2)] !== undefined && spec[token.slice(2)]!.type !== "boolean";
    if (takesValue) { // the next token is this flag's text, whatever it looks like
      out.push(token);
      if (i + 1 < argv.length) out.push(argv[++i]!);
      continue;
    }
    const isFlag = token === "--format";
    const value = isFlag ? argv[i + 1] : token.startsWith("--format=") ? token.slice("--format=".length) : undefined;
    if (value === "json") out.push("--json");
    else if (value !== "markdown" && value !== "md" && value !== "text") { out.push(token); continue; }
    if (isFlag) i++;
  }
  return out;
}
