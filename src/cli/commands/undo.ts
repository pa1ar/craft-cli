// craft undo <id>|--last - revert one CLI change from the journal.
// Shows what it would revert first and only writes after --yes or a "y" on a terminal.
import { createInterface } from "node:readline/promises";
import { parseWithGlobals, buildClient } from "../client-factory.ts";
import { getJournal } from "../journal-singleton.ts";
import { changedField } from "../../lib/block-style.ts";
import type { Mutation } from "../../lib/journal.ts";
import { dim, bold, err, jsonOutForArgs } from "../format.ts";

export const UNDO_ORDER_NOTE =
  "Each undo reverts one older change. Running undo again reverts the next older change, never the undo itself. There is no redo: Craft's API has none. The text an undo replaced stays in craft log --json.";

export interface UndoChange {
  id: string;
  /** text the block has now, per the journal */
  now?: string;
  /** text the block gets back */
  restore?: string;
}

export interface UndoPlan {
  entry: number;
  ts: string;
  op: string;
  docId: string;
  action: "delete" | "restore";
  changes: UndoChange[];
}

const ADDS = new Set(["append", "insert", "task-add"]);
const EDITS = new Set(["update", "patch", "task-update"]);

/** The newest change for this id (or the whole journal) that no later undo already reverted. */
export function pickTarget(candidates: Mutation[]): Mutation | null {
  const undoneIds = new Set<number>();
  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i]!;
    if (m.op !== "undo") continue;
    for (let j = i + 1; j < candidates.length; j++) {
      const c = candidates[j]!;
      if (c.op !== "undo" && !undoneIds.has(c.id) && JSON.stringify(c.blockIds) === JSON.stringify(m.blockIds)) {
        undoneIds.add(c.id);
        break;
      }
    }
  }
  return candidates.find((m) => m.op !== "undo" && !undoneIds.has(m.id)) ?? null;
}

const asList = (value: unknown): any[] => (Array.isArray(value) ? value : value ? [value] : []);

/** Blocks an edit undo writes back. Journals from 0.13 on also carry changed style fields. */
function restorable(m: Mutation): any[] {
  return asList(m.pre)
    .filter((b) => b?.id && b?.markdown !== undefined)
    .map((b) => (m.op === "task-update" ? { id: b.id, markdown: b.markdown } : b));
}

/** What undoing this entry would do, or an error saying why it cannot be undone. */
export function planUndo(m: Mutation): UndoPlan {
  const base = { entry: m.id, ts: m.ts, op: m.op, docId: m.docId };
  if (ADDS.has(m.op)) {
    const added = new Map(asList(m.post).filter((b) => b?.id).map((b) => [b.id, b]));
    return { ...base, action: "delete", changes: m.blockIds.map((id) => ({ id, now: added.get(id)?.markdown })) };
  }
  if (EDITS.has(m.op)) {
    if (!m.pre) throw new Error(`journal entry #${m.id} has no saved state from before the ${m.op}, so it cannot be undone`);
    const after = new Map(asList(m.post).filter((b) => b?.id).map((b) => [b.id, b]));
    const changes = restorable(m).map((b) => ({ id: b.id, now: after.get(b.id)?.markdown, restore: b.markdown }));
    if (changes.length === 0) throw new Error(`journal entry #${m.id} has no restorable blocks`);
    return { ...base, action: "restore", changes };
  }
  if (m.op === "delete" || m.op === "task-delete") {
    const saved = m.pre ? `; the deleted content is in craft log --json (entry #${m.id})` : "";
    throw new Error(`cannot undo deletes: restored blocks would get new ids and lose their place${saved}`);
  }
  if (m.op === "move") throw new Error("cannot undo moves: the original position is not tracked");
  throw new Error(`don't know how to undo op: ${m.op}`);
}

const clip = (text: string | undefined) => (text === undefined ? dim("(not recorded)") : JSON.stringify(text.length > 100 ? `${text.slice(0, 100)}...` : text));

export function renderPlan(plan: UndoPlan): string {
  const verb = plan.action === "delete" ? `delete ${plan.changes.length} added block(s)` : `restore ${plan.changes.length} block(s)`;
  const lines = [
    bold(`undo would revert journal entry #${plan.entry}`),
    `  change:  ${plan.op} on ${plan.docId}`,
    `  made:    ${plan.ts}`,
    `  action:  ${verb}`,
  ];
  for (const c of plan.changes) {
    lines.push(`  ${c.id}`);
    lines.push(`    now:     ${clip(c.now)}`);
    if (plan.action === "restore") lines.push(`    back to: ${clip(c.restore)}`);
  }
  lines.push(dim(UNDO_ORDER_NOTE));
  return lines.join("\n");
}

/** y/N on a terminal. Anything but y or yes is a no. */
async function askYes(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await rl.question(question)).trim());
  } catch {
    return false; // Ctrl+D or Ctrl+C
  } finally {
    rl.close();
  }
}

function fail(message: string): never {
  console.error(err(message));
  process.exit(1);
}

export async function runUndo(argv: string[]) {
  const args = parseWithGlobals(argv, {
    flags: {
      force: { type: "boolean" },
      last: { type: "boolean" },
      yes: { type: "boolean", alias: "y" },
      "dry-run": { type: "boolean" },
    },
  });

  const targetId = args.positional[0];
  if (!targetId && !args.flags.last) {
    throw new Error("name what to undo: craft undo <id> with the id from `craft log`. The journal is shared by every agent on this machine; --last reverts its newest change, whoever made it");
  }
  if (targetId && args.flags.last) throw new Error("use either <id> or --last, not both");
  if (args.positional.length > 1) throw new Error("undo takes one id; run it once per change");

  const journal = getJournal();
  const last = pickTarget(targetId ? journal.listMutations({ docId: targetId, last: 20 }) : journal.listMutations({ last: 20 }));
  if (!last) fail(targetId ? `no change to undo for ${targetId} (craft log lists what can be undone)` : "no mutations to undo");

  let plan: UndoPlan;
  try {
    plan = planUndo(last);
  } catch (e) {
    fail((e as Error).message);
  }

  // the plan comes from the journal alone: showing it reads and writes nothing in Craft
  if (args.flags["dry-run"]) {
    console.log(args.flags.json ? jsonOutForArgs({ dryRun: true, ...plan }, args.flags) : renderPlan(plan));
    return;
  }
  // stdout stays parseable under --json; the plan still reaches the person who must confirm
  if (args.flags.json) console.error(renderPlan(plan));
  else console.log(renderPlan(plan));

  if (!args.flags.yes) {
    if (!process.stdin.isTTY || !process.stderr.isTTY) {
      fail("refusing to undo without confirmation: check the change above, then rerun with --yes (or --dry-run to only look)");
    }
    if (!(await askYes("Revert this change? [y/N] "))) fail("undo cancelled; nothing changed");
  }

  const { client } = await buildClient(args);

  if (plan.action === "delete") {
    // verify blocks still exist
    for (const blockId of last.blockIds) {
      try {
        await client.blocks.get(blockId, { format: "json", maxDepth: 0 });
      } catch {
        console.error(err(`block ${blockId} no longer exists, cannot undo`));
        if (!args.flags.force) process.exit(1);
      }
    }

    if (last.op === "task-add") await client.tasks.delete(last.blockIds);
    else await client.blocks.delete(last.blockIds);

    try {
      journal.record({ op: "undo", docId: last.docId, blockIds: last.blockIds, pre: last.post });
    } catch (e) {
      console.error(dim(`journal: ${(e as Error).message}`));
    }
    done(args, plan, `undone: deleted ${last.blockIds.length} blocks`);
    return;
  }

  // verify current state matches post (hasn't been modified since)
  if (!args.flags.force) {
    for (const expected of asList(last.post)) {
      if (!expected?.id || (expected.markdown === undefined && last.op === "task-update")) continue;
      let current: any;
      try {
        current = await client.blocks.get(expected.id, { format: "json", maxDepth: 0 });
      } catch {
        fail(`block ${expected.id} no longer accessible`);
      }
      const changed = last.op === "task-update"
        ? (current.markdown !== expected.markdown ? "markdown" : undefined)
        : changedField(current, expected);
      if (changed) {
        const show = (value: unknown) => String(typeof value === "string" ? value : JSON.stringify(value)).slice(0, 80);
        console.error(err(`block ${expected.id} was modified since your edit (${changed})`));
        console.error(`  ${dim("expected:")} ${show(expected[changed])}`);
        console.error(`  ${dim("current:")}  ${show(current[changed])}`);
        console.error(dim("\nuse --force to override"));
        process.exit(1);
      }
    }
  }

  const updates = restorable(last);
  if (last.op === "task-update") {
    await client.tasks.update(
      asList(last.pre)
        .filter((b) => b?.id)
        .map((b) => ({ id: b.id, markdown: b.markdown, taskInfo: b.taskInfo }))
    );
  } else {
    await client.blocks.update(updates);
  }

  try {
    journal.record({ op: "undo", docId: last.docId, blockIds: updates.map((u) => u.id), pre: last.post, post: last.pre });
  } catch (e) {
    console.error(dim(`journal: ${(e as Error).message}`));
  }
  done(args, plan, `undone: restored ${updates.length} blocks`);
}

function done(args: { flags: Record<string, any> }, plan: UndoPlan, message: string) {
  if (args.flags.json) console.log(jsonOutForArgs({ undone: true, ...plan }, args.flags));
  else console.log(`${message}\n${dim("undo again reverts the next older change, not this one. There is no redo.")}`);
}
