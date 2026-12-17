// Guard for document-level writes. Craft's DELETE /documents and
// PUT /documents/move accept any block id and act on the document that
// contains it, then echo the id they were given. A subpage id therefore
// trashes or moves its parent with a success reply.
// Callers check ids here first and refuse anything that is not a document root.

export type RootCheck =
  | { id: string; kind: "root" }
  | { id: string; kind: "inside"; root: string }
  | { id: string; kind: "unknown" };

export interface RootCheckDeps {
  /** Document root containing `id` from the local store, or null if unknown. */
  localRootOf?: (id: string) => Promise<string | null>;
  /** All document root ids the API lists (live and trashed). */
  apiRootIds: () => Promise<Iterable<string>>;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function checkDocumentRoots(ids: string[], deps: RootCheckDeps): Promise<RootCheck[]> {
  const results: RootCheck[] = [];
  const pending: string[] = [];
  for (const id of ids) {
    const root = deps.localRootOf ? await deps.localRootOf(id) : null;
    if (root && same(root, id)) results.push({ id, kind: "root" });
    else if (root) results.push({ id, kind: "inside", root });
    else pending.push(id);
  }
  if (pending.length > 0) {
    const roots = new Set<string>();
    for (const r of await deps.apiRootIds()) roots.add(r.toLowerCase());
    for (const id of pending) {
      results.push(roots.has(id.toLowerCase()) ? { id, kind: "root" } : { id, kind: "unknown" });
    }
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  return results.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

/** Throws a user error naming every id that is not a document root. */
export function assertDocumentRoots(checks: RootCheck[], verb: string, blockCommand: string): void {
  const bad = checks.filter((c) => c.kind !== "root");
  if (bad.length === 0) return;
  const lines = bad.map((c) =>
    c.kind === "inside"
      ? `  ${c.id} is a block inside document ${c.root}`
      : `  ${c.id} is not a document root`,
  );
  throw new Error(
    `refusing to ${verb}: Craft would act on the whole containing document.\n${lines.join("\n")}\n` +
      `for a subpage or block, use: ${blockCommand}`,
  );
}
