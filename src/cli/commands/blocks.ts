import { parseWithGlobals, buildClient } from "../client-factory.ts";
import { readStdin, type ParsedArgs } from "../args.ts";
import { err, dim, jsonOutForArgs } from "../format.ts";
import { getAndRender, renderBacklinksMarkdown, attachBacklinksJson } from "../render.ts";
import { sourceFromArgs } from "../source.ts";
import { resolveProfile } from "../config.ts";
import { getJournal } from "../journal-singleton.ts";
import type { Position } from "../../lib/types.ts";
import type { BlockUpdate } from "../../lib/blocks.ts";
import { keepStyle, priorFields } from "../../lib/block-style.ts";
import { readShapeOptions, shapeMarkdown, applyCharacterBudget } from "../read-shaping.ts";

export async function runBlocks(argv: string[]) {
  const sub = argv[0];
  const rest = argv.slice(1);
  const args = parseWithGlobals(rest, {
    flags: {
      depth: { type: "number" },
      metadata: { type: "boolean" },
      raw: { type: "boolean" },
      "no-links": { type: "boolean" },
      links: { type: "boolean" },
      exhaustive: { type: "boolean" },
      markdown: { type: "string" },
      code: { type: "string" },
      file: { type: "string" },
      font: { type: "string" },
      date: { type: "string" },
      parent: { type: "string" },
      position: { type: "string" }, // start|end, or before|after with --sibling
      sibling: { type: "string" },
      style: { type: "string" },
      list: { type: "string" },
      indent: { type: "number" },
      color: { type: "string" },
      decorations: { type: "string" },
      align: { type: "string" },
      "task-state": { type: "string" },
      blocks: { type: "string" },
      before: { type: "number" },
      after: { type: "number" },
      case: { type: "boolean" },
      fetch: { type: "boolean" },
      to: { type: "string" },
      lines: { type: "string" },
      head: { type: "number" },
      outline: { type: "boolean" },
      budget: { type: "number" },
    },
  });

  const shapingRequested = args.flags.lines !== undefined || args.flags.head !== undefined
    || args.flags.outline === true || args.flags.budget !== undefined;
  if (shapingRequested && sub !== "get") {
    throw new Error("read shaping flags are supported only by `craft blocks get`");
  }
  const readShape = sub === "get" ? readShapeOptions(args.flags, args.flags.json ? "json" : "markdown") : undefined;

  const { client } = await buildClient(args);
  const source = sourceFromArgs(args);

  switch (sub) {
    case "get": {
      const id = args.positional[0];
      if (!id && args.flags.date !== undefined) {
        const { runDocs } = await import("./docs.ts");
        return runDocs(["daily", String(args.flags.date), ...withoutFlag(rest, "date")]);
      }
      if (!id) throw new Error("usage: craft blocks get <id> | --date DATE");
      if (args.flags.date !== undefined) throw new Error("pass either a block id or --date, not both");
      const explicitProfile = typeof args.flags.profile === "string" ? args.flags.profile : undefined;
      const spaceId = (await resolveProfile(explicitProfile)).spaceId;
      const { payload, backlinks, servedBy } = await getAndRender(client, {
        id,
        depth: args.flags.depth,
        metadata: args.flags.metadata,
        format: args.flags.json ? "json" : "markdown",
        raw: args.flags.raw,
        withLinks: !!args.flags.links,
        exhaustive: args.flags.exhaustive,
        source,
        spaceId,
      });
      if (args.flags.json) {
        console.log(jsonOutForArgs(attachBacklinksJson(payload as any, backlinks), args.flags));
      } else {
        let md = payload as string;
        if (readShape) {
          md = shapeMarkdown(md, { ...readShape, budget: undefined });
          let rendered = md.endsWith("\n") ? md : `${md}\n`;
          if (backlinks !== null) rendered += renderBacklinksMarkdown(backlinks);
          if (readShape.budget !== undefined) rendered = applyCharacterBudget(rendered, readShape.budget);
          process.stdout.write(rendered);
        } else {
          process.stdout.write(md.endsWith("\n") ? md : `${md}\n`);
          if (backlinks !== null) process.stdout.write(renderBacklinksMarkdown(backlinks));
        }
        if (!args.flags.quiet) console.error(dim(`(${servedBy})`));
      }
      return;
    }

    case "search": {
      const [docId, pattern] = args.positional;
      if (!docId || !pattern) throw new Error("usage: craft blocks search <docId> <pattern>");
      const res = await client.blocks.search({
        blockId: docId,
        pattern,
        caseSensitive: args.flags.case,
        beforeBlockCount: args.flags.before,
        afterBlockCount: args.flags.after,
        fetchBlocks: args.flags.fetch,
      });
      if (args.flags.json) {
        console.log(jsonOutForArgs(res, args.flags));
        return;
      }
      for (const hit of res.items) {
        const path = hit.pageBlockPath?.map((p) => p.content).join(" > ") ?? "";
        console.log(`${dim(path)}`);
        for (const b of hit.beforeBlocks ?? []) console.log(`  ${dim(b.markdown)}`);
        console.log(`  ${hit.markdown}`);
        for (const b of hit.afterBlocks ?? []) console.log(`  ${dim(b.markdown)}`);
        console.log();
      }
      console.error(dim(`${res.items.length} matches`));
      return;
    }

    case "append": {
      const target = args.positional[0];
      const position = buildPosition(target, args.flags);
      const md = await readMarkdown(args);
      if (!md) throw new Error("usage: craft blocks append <pageId>|--date DATE|--sibling ID --markdown STR|--file F|-");
      if (args.flags["dry-run"]) {
        const preview = { op: "blocks.append", position, markdown: md };
        console.log(args.flags.json ? jsonOutForArgs(preview, args.flags) : `dry-run: would append markdown to ${targetLabel(position)}`);
        return;
      }
      const res = await client.blocks.append(md, position as any);
      try {
        const journal = getJournal();
        const docId = targetLabel(position);
        journal.record({
          op: "append",
          docId,
          blockIds: res.items.map((b: any) => b.id),
          post: res.items,
        });
      } catch (e) {
        console.error(dim(`journal warning: ${(e as Error).message}`));
      }
      console.log(args.flags.json ? jsonOutForArgs(res, args.flags) : withIds(`inserted ${res.items.length} blocks`, res.items));
      return;
    }

    case "mermaid":
    case "insert": {
      const target = args.positional[0];
      const position = buildPosition(target, args.flags);
      const isMermaid = sub === "mermaid";
      const inputs = [args.flags.code !== undefined, args.flags.file !== undefined, args.positional.includes("-")];
      if (isMermaid && inputs.filter(Boolean).length !== 1) {
        throw new Error("usage: craft blocks mermaid <pageId>|--date DATE|--sibling ID (--code STR | --file diagram.mmd | -); Craft renders this as a diagram");
      }
      if (!isMermaid && !args.flags.file && !args.positional.includes("-")) {
        throw new Error("usage: craft blocks insert <pageId>|--date DATE|--sibling ID --file blocks.json (or pipe to stdin with -)");
      }
      const text = isMermaid && args.flags.code !== undefined ? String(args.flags.code) : args.flags.file
        ? await Bun.file(args.flags.file as string).text()
        : await readStdin();
      if (isMermaid && !text.trim()) throw new Error("Mermaid source must not be empty");
      const blocks = isMermaid ? [{ type: "code", language: "mermaid", rawCode: text }] : JSON.parse(text);
      if (args.flags["dry-run"]) {
        const preview = { op: `blocks.${sub}`, position, blocks: Array.isArray(blocks) ? blocks : blocks.blocks };
        console.log(args.flags.json ? jsonOutForArgs(preview, args.flags) : `dry-run: would insert ${(preview.blocks ?? []).length} blocks`);
        return;
      }
      const res = await client.blocks.insert(
        Array.isArray(blocks) ? blocks : blocks.blocks,
        position as any
      );
      try {
        const journal = getJournal();
        const docId = targetLabel(position);
        journal.record({
          op: "insert",
          docId,
          blockIds: res.items.map((b: any) => b.id),
          post: res.items,
        });
      } catch (e) {
        console.error(dim(`journal warning: ${(e as Error).message}`));
      }
      console.log(args.flags.json ? jsonOutForArgs(res, args.flags) : withIds(isMermaid ? "inserted Mermaid diagram (renders in Craft)" : `inserted ${res.items.length} blocks`, res.items));
      return;
    }

    case "update": {
      const updates = await readUpdates(args);
      const single = args.flags.blocks === undefined;
      const prior = new Map<string, any>();
      // read current state so a Markdown change keeps heading style and indentation
      for (const u of updates) {
        try {
          prior.set(u.id, await client.blocks.get(u.id, { format: "json", maxDepth: 0 }));
        } catch { /* best effort; the update itself reports a missing block */ }
      }
      const sent = single ? updates.map((u) => keepStyle(prior.get(u.id), u)) : updates;
      if (args.flags["dry-run"]) {
        const preview = { op: "blocks.update", items: sent };
        console.log(args.flags.json ? jsonOutForArgs(preview, args.flags) : `dry-run: would update ${sent.map((u) => u.id).join(", ")}`);
        return;
      }
      const res = await client.blocks.update(sent);
      try {
        const journal = getJournal();
        // use parent doc/page id if available from --parent flag or positional context
        const docId = (args.flags.parent as string) ?? sent[0]!.id;
        const known = sent.filter((u) => prior.has(u.id));
        journal.record({
          op: "update",
          docId,
          blockIds: sent.map((u) => u.id),
          pre: known.length ? known.map((u) => priorFields(prior.get(u.id), u)) : null,
          post: sent.map((u) => ({ ...u, markdown: res.items?.find((b: any) => b.id === u.id)?.markdown ?? u.markdown })),
        });
      } catch (e) {
        console.error(dim(`journal warning: ${(e as Error).message}`));
      }
      console.log(args.flags.json ? jsonOutForArgs(res, args.flags) : "updated");
      return;
    }

    case "rm":
    case "delete": {
      if (args.positional.length === 0) throw new Error("usage: craft blocks rm <id>...");
      if (args.flags["dry-run"]) {
        const preview = { op: "blocks.delete", ids: args.positional };
        console.log(args.flags.json ? jsonOutForArgs(preview, args.flags) : `dry-run: would delete ${args.positional.length} blocks`);
        return;
      }
      let preSnapshots: unknown[] = [];
      try {
        preSnapshots = await Promise.all(
          args.positional.map(id =>
            client.blocks.get(id, { format: "json", maxDepth: 0 }).catch(() => null)
          )
        );
      } catch { /* best effort */ }
      const res = await client.blocks.delete(args.positional);
      try {
        const journal = getJournal();
        journal.record({
          op: "delete",
          docId: args.positional[0],
          blockIds: args.positional,
          pre: preSnapshots.filter(Boolean),
        });
      } catch (e) {
        console.error(dim(`journal warning: ${(e as Error).message}`));
      }
      console.log(args.flags.json ? jsonOutForArgs(res, args.flags) : `deleted ${res.items.length}`);
      return;
    }

    case "mv":
    case "move": {
      if (args.positional.length === 0) throw new Error("usage: craft blocks mv <id>... --to pageId|--date DATE|--sibling ID");
      const position = buildPosition(args.flags.to as string | undefined, args.flags);
      if (args.flags["dry-run"]) {
        const preview = { op: "blocks.move", ids: args.positional, position };
        console.log(args.flags.json ? jsonOutForArgs(preview, args.flags) : `dry-run: would move ${args.positional.length} blocks`);
        return;
      }
      const res = await client.blocks.move(args.positional, position);
      try {
        const journal = getJournal();
        const docId = targetLabel(position);
        journal.record({
          op: "move",
          docId,
          blockIds: args.positional,
          post: position,
        });
      } catch (e) {
        console.error(dim(`journal warning: ${(e as Error).message}`));
      }
      console.log(args.flags.json ? jsonOutForArgs(res, args.flags) : "moved");
      return;
    }

    default:
      console.error(err(`unknown: blocks ${sub}`));
      process.exit(1);
  }
}

export const PAGE_POSITIONS = ["start", "end"];
export const SIBLING_POSITIONS = ["before", "after"];

/** Exactly one of a page id, --date or --sibling, with a position that fits it. */
export function buildPosition(pageId: string | undefined, flags: Record<string, any>): Position {
  const target = pageId && pageId !== "-" ? pageId : undefined;
  const given = [target, flags.date, flags.sibling].filter((v) => v !== undefined);
  if (given.length === 0) throw new Error("target required: pass a page id, --date DATE or --sibling ID");
  if (given.length > 1) throw new Error("pass only one target: a page id, --date or --sibling");

  const allowed = flags.sibling !== undefined ? SIBLING_POSITIONS : PAGE_POSITIONS;
  const position = flags.position ?? (flags.sibling !== undefined ? "after" : "end");
  if (!allowed.includes(position)) {
    const extra = SIBLING_POSITIONS.includes(position) ? " (before|after need --sibling ID)" : "";
    throw new Error(`--position must be ${allowed.join("|")} here, got "${position}"${extra}`);
  }
  if (flags.sibling !== undefined) return { position, siblingId: flags.sibling } as Position;
  if (target) return { position, pageId: target };
  return { position, date: flags.date };
}

/** New ids, so the next command can use them without another read. */
export function withIds(message: string, items: Array<{ id?: string }> = []): string {
  return [message, ...items.map((b) => b.id).filter(Boolean)].join("\n");
}

function targetLabel(position: Position): string {
  const p = position as any;
  return p.pageId ?? p.siblingId ?? `daily:${p.date}`;
}

function withoutFlag(argv: string[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}`) i++;
    else if (!argv[i]!.startsWith(`--${name}=`)) out.push(argv[i]!);
  }
  return out;
}

const STYLE_FLAGS = ["style", "list", "indent", "color", "decorations", "align", "task-state", "font"];

async function readUpdates(args: ParsedArgs): Promise<BlockUpdate[]> {
  const { flags } = args;
  const usage = "usage: craft blocks update <id> [--markdown STR|--file F|-] [--style S] [--list S] [--indent N] ... | --blocks updates.json|-";
  if (flags.blocks !== undefined) {
    if (args.positional.length || flags.markdown !== undefined || flags.file !== undefined
      || STYLE_FLAGS.some((f) => flags[f] !== undefined)) {
      throw new Error("--blocks takes ids, text and style from its JSON; drop the other arguments");
    }
    const parsed = JSON.parse(flags.blocks === "-" ? await readStdin() : await readTextFile(flags.blocks));
    const items = Array.isArray(parsed) ? parsed : parsed.blocks;
    if (!Array.isArray(items) || items.length === 0 || items.some((b) => typeof b?.id !== "string")) {
      throw new Error('--blocks expects [{"id": "...", "markdown": "..."}] or {"blocks": [...]}');
    }
    return items;
  }

  const id = args.positional[0];
  if (!id) throw new Error(usage);
  const update: BlockUpdate = { id };
  const styled = STYLE_FLAGS.some((f) => flags[f] !== undefined);
  // style-only updates must not read stdin: an empty pipe would wipe the text
  if (flags.markdown !== undefined || flags.file !== undefined || args.positional.includes("-") || !styled) {
    const explicit = flags.markdown !== undefined;
    const markdown = await readMarkdown(args);
    if (!markdown && !explicit) throw new Error(usage);
    update.markdown = markdown;
  }
  if (flags.style !== undefined) update.textStyle = flags.style;
  if (flags.list !== undefined) update.listStyle = flags.list;
  if (flags.indent !== undefined) update.indentationLevel = flags.indent;
  if (flags.color !== undefined) update.color = flags.color;
  if (flags.align !== undefined) update.textAlignment = flags.align;
  if (flags.font !== undefined) update.font = flags.font;
  if (flags["task-state"] !== undefined) update.taskInfo = { state: flags["task-state"] };
  if (flags.decorations !== undefined) {
    update.decorations = flags.decorations === "none" ? [] : String(flags.decorations).split(",").map((d) => d.trim()).filter(Boolean);
  }
  return [update];
}

async function readTextFile(path: string): Promise<string> {
  const file = Bun.file(path);
  if (!(await file.exists())) throw new Error(`file not found: ${path}`);
  return file.text();
}

async function readMarkdown(args: ParsedArgs): Promise<string> {
  if (typeof args.flags.markdown === "string") return args.flags.markdown;
  if (typeof args.flags.file === "string") return readTextFile(args.flags.file);
  if (process.stdin.isTTY) throw new Error("no text given: pass --markdown STR, --file F or pipe it in");
  return readStdin();
}
