import type { CraftClient } from "./client.ts";
import type { Block, Position, ItemsResponse, BlockSearchHit, PageStyling, SeparatorStyle } from "./types.ts";

export interface GetBlockOptions {
  maxDepth?: number;
  fetchMetadata?: boolean;
  format?: "json" | "markdown";
}

export interface BlockInsert {
  type?: string;
  textStyle?: string;
  markdown?: string;
  content?: BlockInsert[];
  url?: string;
  altText?: string;
  font?: string;
  // media-specific (image, video, file)
  uploaded?: boolean;
  mimeType?: string;
  fileName?: string;
  fileSize?: number;
  size?: string;
  width?: number;
  aspectRatio?: number;
  styling?: PageStyling;
  separatorStyle?: SeparatorStyle;
  // richUrl
  title?: string;
  description?: string;
  // text/list/page
  listStyle?: string;
  indentationLevel?: number;
  decorations?: string[];
  color?: string;
  lineStyle?: string;
  // code
  rawCode?: string;
  language?: string;
  // passthrough — API accepts additional optional fields
  [key: string]: unknown;
}

/**
 * Opt-in helper: for image/file/video blocks whose URL is an r.craft.do asset, injects
 * `uploaded: true` + a default `mimeType`. This tells the API "trust this URL, don't
 * re-fetch". Use ONLY when you have a fresh, long-lived reference you want preserved
 * as-is.
 *
 * WARNING: r.craft.do URLs are time-limited signed URLs that rotate on every fetch.
 * If you pass a stale URL with `uploaded: true`, Craft will store it but clicks will
 * show "not available" when the signature expires. For migrations that copy media
 * between docs, do NOT use this helper — let the API re-fetch (omit `uploaded`), which
 * triggers a re-signing pass and returns a fresh URL you can trust.
 *
 * Not called automatically by `client.blocks.insert`.
 */
export function normalizeCraftMediaBlocks(blocks: BlockInsert[]): BlockInsert[] {
  const defaultMime = (type: string | undefined): string => {
    if (type === "image") return "image/jpeg";
    if (type === "video") return "video/mp4";
    if (type === "file") return "application/octet-stream";
    return "application/octet-stream";
  };
  const isCraftHosted = (url: string | undefined): boolean =>
    typeof url === "string" && url.startsWith("https://r.craft.do/");
  return blocks.map((b) => {
    const needsNorm =
      (b.type === "image" || b.type === "file" || b.type === "video") &&
      isCraftHosted(b.url);
    const patch = needsNorm
      ? {
          uploaded: b.uploaded ?? true,
          mimeType: b.mimeType ?? defaultMime(b.type),
        }
      : {};
    const content = b.content
      ? normalizeCraftMediaBlocks(b.content as BlockInsert[])
      : undefined;
    return content ? { ...b, ...patch, content } : { ...b, ...patch };
  });
}

export interface BlockUpdate {
  id: string;
  markdown?: string;
  textStyle?: string;
  listStyle?: string;
  indentationLevel?: number;
  decorations?: string[];
  color?: string;
  textAlignment?: string;
  taskInfo?: Record<string, unknown>;
  font?: string;
  // passthrough: the API validates other optional fields
  [key: string]: unknown;
}

export interface SearchInDocOpts {
  blockId: string;
  pattern: string;
  caseSensitive?: boolean;
  beforeBlockCount?: number;
  afterBlockCount?: number;
  fetchBlocks?: boolean;
}

/** Guard against the daily-note footgun: POST /blocks with position.end and no
 * pageId/date silently writes to today's daily note. Force one of the two. */
function assertExplicitPosition(pos: Position): Position {
  const hasPage = "pageId" in pos && !!pos.pageId;
  const hasDate = "date" in pos && !!pos.date;
  const hasSibling = "siblingId" in pos && !!pos.siblingId;
  if (!hasPage && !hasDate && !hasSibling) {
    throw new Error(
      "refusing to POST/move blocks with no pageId or date: would silently land in today's daily note. Pass {pageId}, {date}, or {siblingId} explicitly."
    );
  }
  return pos;
}

export function makeBlocks(c: CraftClient) {
  return {
    /** GET /blocks?id=... — fetch by block id */
    async get(id: string, opts: GetBlockOptions = {}): Promise<Block | string> {
      return c.request("GET", "/blocks", {
        query: {
          id,
          maxDepth: opts.maxDepth,
          fetchMetadata: opts.fetchMetadata,
        },
        accept: opts.format === "markdown" ? "text/markdown" : "application/json",
      });
    },

    /** GET /blocks?date=... — fetch a daily note root */
    async getDaily(date: string = "today", opts: GetBlockOptions = {}): Promise<Block | string> {
      return c.request("GET", "/blocks", {
        query: {
          date,
          maxDepth: opts.maxDepth,
          fetchMetadata: opts.fetchMetadata,
        },
        accept: opts.format === "markdown" ? "text/markdown" : "application/json",
      });
    },

    /** POST /blocks — insert structured blocks */
    async insert(blocks: BlockInsert[], position: Position): Promise<ItemsResponse<Block>> {
      return c.request("POST", "/blocks", {
        body: { blocks, position: assertExplicitPosition(position) },
      });
    },

    /** POST /blocks — insert raw markdown (gets auto-split into blocks by the API) */
    async insertMarkdown(markdown: string, position: Position): Promise<ItemsResponse<Block>> {
      return c.request("POST", "/blocks", {
        body: { markdown, position: assertExplicitPosition(position) },
      });
    },

    /** Convenience: append markdown to a page or daily note */
    async append(markdown: string, target: { pageId: string } | { date: string } | Position) {
      const position = { position: "end" as const, ...target } as Position;
      return this.insertMarkdown(markdown, position);
    },

    /** PUT /blocks — partial update. Trial 04 confirmed children are preserved. */
    async update(updates: BlockUpdate[]): Promise<ItemsResponse<Block>> {
      return c.request("PUT", "/blocks", { body: { blocks: updates } });
    },

    /** DELETE /blocks */
    async delete(blockIds: string[]): Promise<ItemsResponse<{ id: string }>> {
      return c.request("DELETE", "/blocks", { body: { blockIds } });
    },

    /** PUT /blocks/move */
    async move(blockIds: string[], position: Position): Promise<ItemsResponse<{ id: string }>> {
      return c.request("PUT", "/blocks/move", {
        body: { blockIds, position: assertExplicitPosition(position) },
      });
    },

    /** GET /blocks/search — within a single document */
    async search(opts: SearchInDocOpts): Promise<ItemsResponse<BlockSearchHit>> {
      return c.request("GET", "/blocks/search", {
        query: {
          blockId: opts.blockId,
          pattern: opts.pattern,
          caseSensitive: opts.caseSensitive,
          beforeBlockCount: opts.beforeBlockCount,
          afterBlockCount: opts.afterBlockCount,
          fetchBlocks: opts.fetchBlocks,
        },
      });
    },
  };
}
