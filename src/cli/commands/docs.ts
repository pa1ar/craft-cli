import { parseWithGlobals, buildClient } from "../client-factory.ts";
import { table, err, dim, jsonOutForArgs } from "../format.ts";
import {
  getAndRender,
  renderBacklinksMarkdown,
  attachBacklinksJson,
} from "../render.ts";
import { dumpLocalDocsSafe, listLocalDocsSafe, searchLocalDocsSafe, localDocumentRootSafe } from "../local-safe.ts";
import { checkDocumentRoots, assertDocumentRoots } from "../doc-roots.ts";
import { shouldFallbackToApi, shouldTryLocal, sourceFromArgs } from "../source.ts";
import { resolveProfile } from "../config.ts";
import { readShapeOptions, shapeMarkdown, applyCharacterBudget } from "../read-shaping.ts";
import { $ } from "bun";

const DUMP_NOTE = "Craft Desktop cache, not live data: bodies can be stale, deleted or trashed documents can still be listed, and documents never synced to this Mac are absent. missing=true means no readable cached body; check it with craft docs get ID --source api.";

export async function runDocs(argv: string[]) {
  const sub = argv[0];
  const rest = argv.slice(1);
  const args = parseWithGlobals(rest, {
    flags: {
      location: { type: "string" },
      folder: { type: "string" },
      "fetch-blocks": { type: "boolean" },
      metadata: { type: "boolean" },
      depth: { type: "number" },
      raw: { type: "boolean" },
      "no-links": { type: "boolean" },
      links: { type: "boolean" },
      exhaustive: { type: "boolean" },
      include: { type: "boolean" }, // use `include` mode instead of default `regexps`
      ids: { type: "string" },
      "modified-since": { type: "string" },
      "created-since": { type: "string" },
      to: { type: "string" },
      title: { type: "string" },
      lines: { type: "string" },
      head: { type: "number" },
      outline: { type: "boolean" },
      budget: { type: "number" },
    },
  });
  const source = sourceFromArgs(args);

  const shapingRequested = args.flags.lines !== undefined || args.flags.head !== undefined
    || args.flags.outline === true || args.flags.budget !== undefined;
  if (shapingRequested && sub !== "get" && sub !== "daily") {
    throw new Error("read shaping flags are supported only by `craft docs get` and `craft docs daily`");
  }
  const readShape = sub === "get" || sub === "daily"
    ? readShapeOptions(args.flags, args.flags.json ? "json" : "markdown")
    : undefined;

  let _localSpaceId: string | undefined;
  let _localSpaceIdResolved = false;
  async function getLocalSpaceId() {
    if (!_localSpaceIdResolved) {
      const explicitProfile = typeof args.flags.profile === "string" ? args.flags.profile : undefined;
      _localSpaceId = (await resolveProfile(explicitProfile)).spaceId;
      _localSpaceIdResolved = true;
    }
    return _localSpaceId;
  }

  // lazy client - only built when API path is needed
  let _client: Awaited<ReturnType<typeof buildClient>>["client"] | undefined;
  async function getClient() {
    if (!_client) _client = (await buildClient(args)).client;
    return _client;
  }

  // Craft's document delete and move act on the containing document when
  // given a subpage or block id, and report success for the given id.
  async function requireDocumentRoots(ids: string[], verb: string, blockCommand: string) {
    const spaceId = shouldTryLocal(source) ? await getLocalSpaceId() : undefined;
    const checks = await checkDocumentRoots(ids, {
      localRootOf: spaceId ? (id) => localDocumentRootSafe(id, { spaceId }) : undefined,
      apiRootIds: async () => {
        const client = await getClient();
        const [live, trash] = await Promise.all([
          client.documents.list(),
          client.documents.list({ location: "trash" }),
        ]);
        return [...live.items, ...trash.items].map((d) => d.id);
      },
    });
    assertDocumentRoots(checks, verb, blockCommand);
  }

  switch (sub) {
    case "ls":
    case "list": {
      // try local for simple ls (no filters that require API)
      const localEligible = shouldTryLocal(source) && !args.flags.location && !args.flags.folder
        && !args.flags["modified-since"] && !args.flags["created-since"]
        && !args.flags.metadata;

      if (localEligible) {
        const spaceId = await getLocalSpaceId();
        if (!spaceId) {
          if (!shouldFallbackToApi(source)) {
            throw new Error("active profile has no space ID for local reads; rerun craft setup or use --source api");
          }
        } else {
          // enrich with PTS data only for --json (needs isDailyNote, tags)
          const local = await listLocalDocsSafe({ enrich: !!args.flags.json, spaceId });
          if (local.status === "available") {
            const docs = local.docs;
            if (args.flags.json) {
              console.log(jsonOutForArgs({ items: docs.map((d) => ({ id: d.id, title: d.title, isDailyNote: d.isDailyNote, tags: d.tags })) }, args.flags));
              return;
            }
            console.log(
              table(
                docs.map((d) => ({
                  id: d.id,
                  title: d.title,
                }))
              )
            );
            console.error(dim(`\n${docs.length} documents (local)`));
            return;
          } else if (!shouldFallbackToApi(source)) {
            throw new Error(`local Craft store unavailable (${local.status}); use --source auto or --source api`);
          }
        }
      } else if (source === "local") {
        throw new Error("this docs ls query is not supported by --source local; use --source auto or --source api");
      }

      const client = await getClient();
      const res = await client.documents.list({
        location: args.flags.location,
        folderId: args.flags.folder,
        fetchMetadata: args.flags.metadata !== false, // default on for LLM context
        lastModifiedDateGte: args.flags["modified-since"],
        createdDateGte: args.flags["created-since"],
      });
      if (args.flags.json) {
        console.log(jsonOutForArgs(res, args.flags));
        return;
      }
      console.log(
        table(
          res.items.map((d) => ({
            id: d.id,
            title: d.title,
            modified: d.lastModifiedAt?.slice(0, 10) ?? "",
          }))
        )
      );
      console.error(dim(`\n${res.items.length} documents`));
      return;
    }

    case "dump": {
      if (!args.flags.json) throw new Error("usage: craft docs dump --json");
      if (args.positional.length > 0) throw new Error("craft docs dump takes no ids; use craft cat <id>...");
      if (!shouldTryLocal(source)) {
        throw new Error("docs dump reads only the local Craft cache; rerun with --source local");
      }
      const spaceId = await getLocalSpaceId();
      if (!spaceId) throw new Error("active profile has no space ID for local reads; rerun craft setup");
      const local = await dumpLocalDocsSafe(spaceId);
      if (local.status === "timeout") {
        throw new Error(`local dump exceeded ${local.timeoutMs} ms; raise CRAFT_LOCAL_TIMEOUT_MS`);
      }
      if (local.status !== "available") {
        throw new Error(`local Craft store for space ${spaceId} is ${local.status}; docs dump has no API fallback`);
      }
      // listDocs reports a failed query as an empty list, so never pass that off as an empty space
      if (local.docs.length === 0) throw new Error(`no documents in the local index for space ${spaceId}`);
      const missing = local.docs.filter((d) => d.missing).length;
      console.log(jsonOutForArgs({
        source: "local-cache",
        spaceId,
        note: DUMP_NOTE,
        total: local.docs.length,
        missingCount: missing, // not `missing`: --select would match it here instead of in items
        items: local.docs,
      }, args.flags));
      if (!args.flags.quiet) {
        console.error(dim(`${local.docs.length} documents, ${missing} without a cached body (local, may be stale or include deleted documents)`));
      }
      return;
    }

    case "search": {
      const pattern = args.positional[0];
      if (!pattern) throw new Error("usage: craft docs search <pattern>");

      // try local FTS5 search for simple queries
      const localEligible = shouldTryLocal(source) && !args.flags["fetch-blocks"] && !args.flags.folder
        && !args.flags.location && !args.flags.ids && !args.flags.include;

      if (localEligible) {
        const spaceId = await getLocalSpaceId();
        if (!spaceId) {
          if (!shouldFallbackToApi(source)) {
            throw new Error("active profile has no space ID for local reads; rerun craft setup or use --source api");
          }
        } else {
          const local = await searchLocalDocsSafe(pattern, { entityType: "document", spaceId });
          if (local.status === "available") {
            const results = local.results;
            if (args.flags.json) {
              console.log(jsonOutForArgs({
                items: results.map((r) => ({
                  documentId: r.id,
                  markdown: r.content,
                  blockIds: [r.id],
                })),
              }, args.flags));
              return;
            }
            for (const hit of results) {
              console.log(`${dim(hit.id)}  ${truncate(hit.content, 140)}`);
            }
            console.error(dim(`\n${results.length} matches (local)`));
            return;
          } else if (!shouldFallbackToApi(source)) {
            throw new Error(`local Craft store unavailable (${local.status}); use --source auto or --source api`);
          }
        }
      } else if (source === "local") {
        throw new Error("this docs search query is not supported by --source local; use --source auto or --source api");
      }

      const client = await getClient();
      const res = await client.documents.search({
        // CAVEATS: regexps is preferred — include tokenizes on underscores and misses.
        ...(args.flags.include ? { include: pattern } : { regexps: pattern }),
        folderIds: args.flags.folder,
        location: args.flags.location,
        fetchBlocks: args.flags["fetch-blocks"],
        documentIds: args.flags.ids ? (args.flags.ids as string).split(",") : undefined,
      });
      if (args.flags.json) {
        console.log(jsonOutForArgs(res, args.flags));
        return;
      }
      for (const hit of res.items) {
        console.log(`${dim(hit.documentId)}  ${truncate(hit.markdown, 140)}`);
      }
      console.error(dim(`\n${res.items.length} matches`));
      return;
    }

    case "get": {
      const id = args.positional[0];
      if (!id) throw new Error("usage: craft docs get <id>");
      const client = await getClient();
      const { payload, backlinks, servedBy } = await getAndRender(client, {
        id,
        depth: args.flags.depth,
        metadata: args.flags.metadata,
        format: args.flags.json ? "json" : "markdown",
        raw: args.flags.raw,
        withLinks: !!args.flags.links,
        exhaustive: args.flags.exhaustive,
        source,
        spaceId: await getLocalSpaceId(),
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

    case "daily": {
      const date = args.positional[0] ?? "today";
      const client = await getClient();
      const { payload, backlinks, servedBy } = await getAndRender(client, {
        date,
        depth: args.flags.depth,
        metadata: args.flags.metadata,
        format: args.flags.json ? "json" : "markdown",
        raw: args.flags.raw,
        withLinks: !!args.flags.links,
        exhaustive: args.flags.exhaustive,
        source,
        spaceId: await getLocalSpaceId(),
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

    case "mk":
    case "create": {
      const titles = args.positional;
      if (titles.length === 0) throw new Error("usage: craft docs mk <title>... [--folder ID | --location L]");
      const destination = args.flags.folder
        ? { folderId: args.flags.folder }
        : args.flags.location
          ? { destination: args.flags.location as "unsorted" | "templates" }
          : undefined;
      if (args.flags["dry-run"]) {
        const preview = { op: "documents.create", items: titles.map((title) => ({ title })), destination };
        console.log(args.flags.json ? jsonOutForArgs(preview, args.flags) : `dry-run: would create ${titles.length} documents`);
        return;
      }
      const client = await getClient();
      const res = await client.documents.create(
        titles.map((title) => ({ title })),
        destination as any
      );
      console.log(args.flags.json ? jsonOutForArgs(res, args.flags) : table(res.items as any));
      return;
    }

    case "mv":
    case "move": {
      if (args.positional.length === 0) throw new Error("usage: craft docs mv <id>... --to ID|unsorted|templates");
      const to = args.flags.to as string | undefined;
      if (!to) throw new Error("--to required");
      const destination =
        to === "unsorted" || to === "templates"
          ? { destination: to as "unsorted" | "templates" }
          : { folderId: to };
      await requireDocumentRoots(args.positional, "move", "craft blocks mv <id> --to <page>");
      if (args.flags["dry-run"]) {
        const preview = { op: "documents.move", ids: args.positional, destination };
        console.log(args.flags.json ? jsonOutForArgs(preview, args.flags) : `dry-run: would move ${args.positional.length} documents`);
        return;
      }
      const client = await getClient();
      const res = await client.documents.move(args.positional, destination);
      console.log(args.flags.json ? jsonOutForArgs(res, args.flags) : "moved");
      return;
    }

    case "rm":
    case "delete": {
      if (args.positional.length === 0) throw new Error("usage: craft docs rm <id>...");
      await requireDocumentRoots(args.positional, "trash", "craft blocks rm <id>");
      if (args.flags["dry-run"]) {
        const preview = { op: "documents.delete", ids: args.positional };
        console.log(args.flags.json ? jsonOutForArgs(preview, args.flags) : `dry-run: would delete ${args.positional.length} documents`);
        return;
      }
      const client = await getClient();
      const res = await client.documents.delete(args.positional);
      console.log(args.flags.json ? jsonOutForArgs(res, args.flags) : `deleted ${res.items.length}`);
      return;
    }

    case "open": {
      const id = args.positional[0];
      if (!id) throw new Error("usage: craft docs open <id>");
      const client = await getClient();
      const link = await client.deeplink(id);
      console.log(link);
      if (!args.flags.json) {
        try {
          await $`open ${link}`.quiet();
        } catch {}
      }
      return;
    }

    default:
      console.error(err(`unknown: docs ${sub}`));
      process.exit(1);
  }
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
