import type { BlockInsert } from "../../lib/blocks.ts";
import type { CraftClient } from "../../lib/client.ts";
import { CraftError } from "../../lib/errors.ts";
import type { Block } from "../../lib/types.ts";
import { buildClient, parseWithGlobals } from "../client-factory.ts";
import { jsonOutForArgs } from "../format.ts";
import { getJournal } from "../journal-singleton.ts";

const HELP = `Usage: craft daily log "Project: outcome" --bullet "Key: text" [options]

Write a toggle in today's Craft log. Use a past-tense, outcome-first title
of at most 15 words. The command adds the time in CET/CEST and the agent tag.

  --agent HANDLE     Handle from tend-daily (defaults to CRAFT_AGENT)
  --bullet "K: text" Repeat for each single-line bullet
  --update           Append to your latest toggle with the same project prefix
  --issue            Use "skill-name: what went wrong" and add #to/fix
  --dry-run          Print the typed blocks as JSON offline, without writing
  --json             Print the verified result as JSON
  --profile NAME     Use a saved Craft connection
  --help             Show this help

Use 3 to 6 bullets for a new entry: Request, Action, Result, Links.
Include a Craft block link in Links. For an issue, link the skill in the
title and use Skill, Request, Expected, Happened, Corrected, Proposed fix, Links.
For --update, pass only the bullets to add and the latest outcome as the title.
If today's note is in Recently Deleted, restore it in Craft and rerun.`;

interface DailyEntry {
  date: string;
  agent: string;
  project: string;
  issue: boolean;
  blocks: [BlockInsert & { markdown: string }, ...BlockInsert[]];
}

const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

const logHeading: BlockInsert = { type: "text", textStyle: "h3", markdown: "log" };
const blockLink = /\[[^\]\n]+\]\(block:\/\/[^\s)]+\)/;

export function makeDailyEntry(
  title: string,
  agent: string,
  bullets: string[],
  { issue = false, update = false, now = new Date() } = {},
): DailyEntry {
  const match = /^([^:\r\n]+):\s+([^\r\n]+)$/.exec(title.trim());
  // A skill link can contain a colon in the block:// URL.
  const linkedSkill = issue ? /^(\[[^\]\r\n]+\]\(block:\/\/[^\s)]+\)):\s+([^\r\n]+)$/.exec(title.trim()) : null;
  const parts = linkedSkill ?? match;
  const project = parts?.[1]?.trim();
  const outcome = parts?.[2]?.trim();
  if (!project || !outcome || title.trim().split(/\s+/).length > 15 || /[\r\n]/.test(title)) {
    throw new Error('use a one-line "Project: outcome" title of at most 15 words');
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(agent)) {
    throw new Error("provide an agent handle with --agent or CRAFT_AGENT (e.g. codex)");
  }
  if (!bullets.length || bullets.some((bullet) => !/^[^:\r\n]+:[ \t]+\S[^\r\n]*$/.test(bullet))) {
    throw new Error('provide one or more single-line --bullet "Key: text" values');
  }
  if (!update) {
    if (!issue && (bullets.length < 3 || bullets.length > 6)) {
      throw new Error("a new log entry needs 3 to 6 bullets");
    }
    if (!bullets.some((bullet) => bullet.startsWith("Links:") && blockLink.test(bullet))) {
      throw new Error('a new log entry needs --bullet "Links: [name](block://ID)"');
    }
  }

  const keys = issue
    ? ["Skill", "Request", "Expected", "Happened", "Corrected", "Proposed fix", "Links"]
    : ["Request", "Action", "Result", "Fixes", "Links"];
  const rank = (bullet: string) => {
    const index = keys.indexOf(bullet.split(":", 1)[0]!);
    return index === -1 ? keys.length - 1.5 : index;
  };
  const orderedBullets = [...bullets].sort((a, b) => rank(a) - rank(b));
  const [date, time] = clock.format(now).split(" ") as [string, string];
  return {
    date, agent, project, issue,
    blocks: [
      { type: "text", listStyle: "toggle", markdown: `${time} #by/${agent} ${project}: ${outcome}${issue ? " #to/fix" : ""}` },
      ...orderedBullets.map((markdown) => ({ type: "text", listStyle: "bullet", indentationLevel: 1, markdown })),
    ],
  };
}

function text(block: Block): string {
  return (block.markdown ?? "").replace(/^\s*[+-]\s+/, "");
}

async function readDaily(client: CraftClient, date: string): Promise<Block> {
  const root = await client.blocks.getDaily(date, { maxDepth: 1 });
  if (typeof root === "string" || !root.id) throw new Error(`Craft returned an invalid daily note for ${date}`);
  return root;
}

function endOfToggle(blocks: Block[], index: number): number {
  let end = index + 1;
  while ((blocks[end]?.indentationLevel ?? 0) > 0) end++;
  return end;
}

export async function writeDailyEntry(client: CraftClient, entry: DailyEntry, update: boolean) {
  const { date } = entry;
  const [toggle, ...bullets] = entry.blocks;
  const daily = await readDaily(client, date).catch((error: unknown) => {
    if (error instanceof CraftError && error.kind === "NOT_FOUND") return undefined;
    throw error;
  });
  const trash = await client.documents.list({
    location: "trash", dailyNoteDateGte: date, dailyNoteDateLte: date,
  });
  if (trash.items.some((item) => !daily || item.id === daily.id)) {
    throw new Error(`Daily note ${date} is in Craft's Recently Deleted. Restore it in Craft, then rerun this command.`);
  }

  const existing = daily?.content ?? [];
  const heading = existing.findIndex((block) => /^###\s+log\s*$/i.test(block.markdown ?? ""));
  const prefix = `#by/${entry.agent} ${entry.project}:`.toLowerCase();
  const oldToggle = update ? existing.slice(heading + 1).reverse().find((block) => {
    const title = text(block).replace(/^\d{2}:\d{2}\s+/, "");
    return block.listStyle === "toggle" && !block.indentationLevel
      && title.toLowerCase().startsWith(prefix)
      && !title.includes(" #done/fix")
      && title.endsWith(" #to/fix") === entry.issue;
  }) : undefined;
  if (update && !oldToggle) throw new Error(`No daily log toggle for #by/${entry.agent} ${entry.project} on ${date}; rerun without --update to create one.`);

  let toggleId: string | undefined;
  let bulletIds: string[];
  let insertedIds: string[];
  if (oldToggle) {
    toggleId = oldToggle.id;
    const anchor = existing[endOfToggle(existing, existing.indexOf(oldToggle)) - 1]!;
    const { items } = await client.blocks.insert(bullets, { position: "after", siblingId: anchor.id });
    bulletIds = insertedIds = items.map((item) => item.id);
    // Craft can drop indentation on sibling insertion. Patch the new IDs only.
    await client.blocks.update([
      ...bulletIds.map((id) => ({ id, indentationLevel: 1 })),
      { id: toggleId, markdown: toggle.markdown, listStyle: "toggle" },
    ]);
  } else {
    const seedHeading = heading === -1;
    const { items } = await client.blocks.insert(
      seedHeading ? [logHeading, ...entry.blocks] : entry.blocks,
      daily ? { position: "end", pageId: daily.id } : { position: "end", date },
    );
    insertedIds = items.map((item) => item.id);
    const [toggleItem, ...bulletItems] = items.slice(seedHeading ? 1 : 0);
    toggleId = toggleItem?.id;
    bulletIds = bulletItems.map((item) => item.id);
  }

  const confirmed = await readDaily(client, date);
  const blocks = confirmed.content ?? [];
  const current = blocks.findIndex((block) => block.id === toggleId);
  const storedToggle = blocks[current];
  const storedBullets = blocks.slice(current + 1, endOfToggle(blocks, current));
  if (!toggleId || storedToggle?.listStyle !== "toggle" || storedToggle.indentationLevel
    || text(storedToggle) !== toggle.markdown || bulletIds.length !== bullets.length
    || !bulletIds.every((id) => storedBullets.some((block) =>
      block.id === id && block.listStyle === "bullet" && block.indentationLevel === 1))) {
    throw new Error(`Craft log verification failed for ${date} (toggle ${toggleId ?? "unknown"}). Inspect the note before retrying.`);
  }
  return { id: toggleId, date, updated: update, documentId: confirmed.id, insertedIds };
}

export async function runDaily(argv: string[]) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h" || rest.includes("--help") || rest.includes("-h")) {
    console.log(HELP);
    return;
  }
  if (command !== "log") throw new Error("usage: craft daily log --help");

  const args = parseWithGlobals(rest, { flags: {
    agent: { type: "string" },
    bullet: { type: "string", multi: true },
    update: { type: "boolean" },
    issue: { type: "boolean" },
  } });
  if (args.positional.length !== 1) throw new Error("usage: craft daily log --help");
  const { update, issue } = args.flags;
  const entry = makeDailyEntry(
    args.positional[0]!, args.flags.agent ?? process.env.CRAFT_AGENT ?? "", args.flags.bullet, { issue, update },
  );
  if (args.flags["dry-run"]) {
    console.log(jsonOutForArgs({ date: entry.date, update, blocks: entry.blocks }, args.flags));
    return;
  }

  // A timed-out POST can have written some or all of the blocks.
  const { client } = await buildClient(args, { retries: 0 });
  const result = await writeDailyEntry(client, entry, update);
  try {
    getJournal().record({ op: "insert", docId: result.documentId, blockIds: result.insertedIds });
  } catch (error) {
    console.error(`journal warning: ${(error as Error).message}`);
  }
  console.log(args.flags.json ? jsonOutForArgs(result, args.flags) : result.id);
}
