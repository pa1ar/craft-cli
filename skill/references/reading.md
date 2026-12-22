# Reading: local cache and API

| Read | Source with `auto` |
| --- | --- |
| `docs ls` without filters, plain `search` | local, API fallback |
| `read`, `docs get/daily`, `blocks get`, `cat` as Markdown | local, API fallback |
| `docs dump --json` | local only, no API fallback |
| `--json`, `--depth`, `--metadata`, `--raw`, `--links` | API |
| tasks, reminders, collections, links, filtered searches | API |
| every write | API |

- stderr says `(local)` or `(api)`.
- `--source api` reads the server. `--source local` never calls the API for Markdown reads and fails clearly on unsupported flags.
- Precedence: `--source`, `--api`, `CRAFT_SOURCE`, `CRAFT_MODE`, saved `craft source`, then `auto`.
- Craft Desktop syncs its cache about a second after an API write while it runs. When it is closed or not syncing, local reads are stale.
- The cache covers most documents; a miss goes to the API by itself.
- Local probes stop after `CRAFT_LOCAL_TIMEOUT_MS` (1500 ms) and fall back.
- Fresh pages can appear in `docs get PARENT --depth 2` before search finds them.

## Whole space

`docs dump --json` (after 0.13.3) returns `{source, spaceId, note, total, missingCount, items: [{id, title, markdown, missing}]}` for the active profile's space. Use it for audits across many documents instead of one read per id. `markdown: null` with `missing: true` means the cache has no readable body: read that id with `--source api`. The cache can be stale, can still list deleted or trashed documents, and lacks documents never synced to this Mac. Confirm each document with `--source api` before editing or deleting.

## Bounded output

`read`, `docs get/daily`, `blocks get` and `cat` take one of `--lines A:B`, `--head N`, `--outline`, plus `--budget N` (characters, 11 or more). They bound what you print, not the API call, and do not combine with `--json` or `--raw`. Line numbers belong to that source: local and API Markdown differ slightly.

## Markdown differences

- Markdown reads drop the `<page>/<content>` wrapper; `--raw` keeps it.
- The cache renders cross-space links as `craftdocs://` links. The API returns `invalid:out_of_scope` for links to documents outside the connection. That is not proof of a broken link.
- `--depth 0` omits the `content` key instead of returning an empty array.
