---
name: craft-cli
description: Read, search and edit Craft Docs from the shell with the craft CLI. Use for anything in Craft - documents, daily notes, blocks, tasks, reminders, collections, whiteboards, links, media - when the user says "in craft", "c:", names a Craft page or pastes a craftdocs:// link.
---

# craft CLI

`craft <command> --help` lists flags and examples and never executes anything. `craft which <task>` finds the command. This file covers what help does not.

Check once per session: `craft --version && craft whoami`. If `craft` is missing, follow the README of github.com/pa1ar/craft-cli. Examples need 0.13 or newer.

## Rules that prevent damage

1. **Markdown reads have no block ids.** Run `craft blocks get ID --json` before editing.
2. **Reads can be a moment old.** On macOS, Markdown reads come from Craft Desktop's cache. After a write, confirm with `--source api`.
3. **Read the target right before writing.** People and other agents edit the same pages.
4. **Delete and move cannot be undone.** Check ids first; `--dry-run` previews every write. Subpages and cards are blocks: use `blocks rm` and `blocks mv`. `docs rm` and `docs mv` take document roots only.
5. **Change the smallest thing:** `patch` for a phrase, `blocks update` for one block, `append` or `insert` for new content. Never delete and rewrite a page.
6. **Read back** structured writes with `blocks get PAGE --json --source api`.

## Read

```sh
craft search 'invoice.*2026'           # all documents, RE2 regex; --include for plain words
craft read ID --outline                # headings with line numbers
craft read ID --lines 20:60            # only the part you need; also --head N, --budget N
craft cat ID1 ID2 --budget 8000
craft docs dump --json > dump.json     # every cached document; can be stale or list deleted ones
craft docs daily today                 # daily note
craft blocks get ID --json --depth 1   # ids, styles, nesting
craft blocks search DOC 'pattern'      # inside one document
craft links in ID                      # backlinks; links out ID for outgoing
```

Leave `craft source` on `auto` on macOS. Use `craft source api` on hosts without Craft Desktop.

A `craftdocs://open?...&blockId=ID` or `block://ID` link carries the id to read. A `documentId` from `docs ls` or `docs search` works too.

## Write

Every write takes exactly one target: a page id, `--date DATE` or `--sibling BLOCK_ID`. Position is `start|end` (default end), or `before|after` with `--sibling` (default after).

```sh
craft blocks append PAGE --file notes.md                      # Markdown
craft blocks append --sibling BLOCK --position before --markdown '## Title'
craft blocks insert PAGE --file blocks.json                   # exact styles
craft blocks mermaid PAGE --code 'flowchart LR; A --> B'      # renders as a diagram
craft patch PAGE --old 'wrods' --new 'words'                  # one matching block
craft blocks update BLOCK --markdown 'New text'               # keeps heading, list and indent
craft blocks update BLOCK --list toggle --indent 1            # style only
craft blocks update --blocks updates.json                     # many blocks at once
craft blocks mv BLOCK --sibling OTHER
craft upload photo.png --sibling BLOCK
craft docs mk 'Title' --folder ID
craft undo ID --dry-run                                       # page you appended to, or block you updated
craft undo ID --yes                                           # revert it; without --yes undo refuses
```

- Text with quotes, `$` or backticks: use `--file` or a quoted heredoc on stdin instead of `--markdown`.
- Typed blocks: `[{"type":"text","textStyle":"h3","markdown":"Result"}]`. Block types and styles are in the `craft-writing` skill.
- Use `insert` to copy media, link cards or tables; `append` turns them into text.
- Writes print the new ids. `--json` returns the blocks.
- Other agents share the journal, so never `craft undo --last` on their work.
- Undo again reverts the next older change, not the undo. There is no redo. Read `--dry-run` before `--yes`.
- `patch` matches the block Markdown that `--json` shows, including `**bold**` and link markup.

## Tasks, reminders, collections

```sh
craft tasks --state todo --json                  # whole space; filters in craft tasks --help
craft tasks add 'Call the accountant' --to inbox
craft tasks update ID --state done
craft reminders add BLOCK --at 2030-01-15T10:00:00+01:00

craft col schema COL                             # keys and option names first
craft col items COL --status Todo --flat --json --select title,status
echo '[{"title":"New","properties":{"status":"todo"}}]' | craft col items add COL -
echo '[{"id":"ITEM","properties":{"status":"done"}}]'   | craft col items update COL -
craft blocks append ITEM --file body.md          # an item is a page
```

Items use `title`, not `name`. Property keys come from the schema (`Due Date` becomes `dueDate`).

## Output and errors

- `--json` for data, `--select a,b` to project fields, `--quiet` to drop the source line on stderr.
- Exit codes: 0 ok, 1 usage, 2 API, 3 auth, 4 not found. Unknown commands and flags exit 1 before any request.
- `Invalid input` on insert: an unknown key or value in a block. Insert blocks one by one to find it.
- A failed write can still have landed, fully or in part. Read the target before retrying.
- `craft raw METHOD /path` reaches endpoints without a command. It skips the journal, so `undo` cannot help.

Craft also accepts MCP-style names such as `collections items-add` and `--format json`.

## More, when needed

- [references/reading.md](references/reading.md): local cache, API-only reads, freshness, bounded output
- [references/caveats.md](references/caveats.md): API behavior, limits, bulk imports, media, links
- [references/recipes.md](references/recipes.md): tags, bulk edits, daily log, media, automation skills, library use
- [references/skill-library.md](references/skill-library.md): `craft lib`, skills stored in Craft
- `craft-writing` skill: blocks, styles, layout. `craft-canvas` skill: whiteboards.
