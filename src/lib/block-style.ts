import type { BlockUpdate } from "./blocks.ts";

/**
 * Fields to send with a Markdown update so the block keeps its look.
 *
 * Observed API behavior (PUT /blocks, text blocks): plain Markdown keeps the list
 * style, indentation, color, decorations, font and task state, but drops the heading
 * or caption style. Markdown that starts with a list marker resets indentation to 0.
 * Fields the caller sets always win.
 */
export function keepStyle(prior: unknown, update: BlockUpdate): BlockUpdate {
  const block = prior as Record<string, any> | null;
  const markdown = update.markdown;
  if (!block || block.type !== "text" || typeof markdown !== "string") return update;

  const kept: BlockUpdate = { ...update };
  const listMarker = LIST_MARKER.test(markdown);
  const indented = /^\s/.test(markdown);

  if (update.textStyle === undefined && KEPT_TEXT_STYLE.test(block.textStyle ?? "")
    && !OWN_TEXT_STYLE.test(markdown) && !(listMarker && !block.listStyle)) {
    kept.textStyle = block.textStyle;
  }
  if (update.indentationLevel === undefined && listMarker && !indented && block.indentationLevel > 0) {
    kept.indentationLevel = block.indentationLevel;
  }
  return kept;
}

/** Prior values of the fields an update sets, in a form PUT /blocks accepts. */
export function priorFields(prior: unknown, sent: BlockUpdate): BlockUpdate {
  const block = (prior ?? {}) as Record<string, any>;
  const out: BlockUpdate = { id: sent.id, markdown: block.markdown };
  for (const key of Object.keys(sent)) {
    if (key === "id" || key === "markdown") continue;
    if (block[key] !== undefined) out[key] = block[key];
    else if (key in ABSENT) out[key] = ABSENT[key];
  }
  return out;
}

/** What the block looks like after the update, as the API stored it. */
export function postFields(result: unknown, sent: BlockUpdate): BlockUpdate {
  return result ? priorFields(result, sent) : sent;
}

/** First field whose current value differs from the recorded one. */
export function changedField(current: unknown, recorded: BlockUpdate): string | undefined {
  const now = priorFields(current, recorded);
  return Object.keys(recorded).find((key) =>
    key !== "id" && recorded[key] !== undefined && JSON.stringify(now[key]) !== JSON.stringify(recorded[key]));
}

const KEPT_TEXT_STYLE = /^(h[1-6]|caption)$/;
const OWN_TEXT_STYLE = /^\s*([-*+]\s+|\d+[.)]\s+)?(#{1,6}\s|<caption>|<page>|<card>)/;
const LIST_MARKER = /^\s*([-*+]|\d+[.)])\s/;
const ABSENT: Record<string, unknown> = {
  textStyle: "body",
  listStyle: "none",
  indentationLevel: 0,
  decorations: [],
};
