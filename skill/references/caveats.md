# API behavior and limits

## Writing

- **Text updates (checked 3 Dec 2026).** Plain text keeps list style, indentation, color, decorations, font and task state. The API drops heading and caption styles, and a leading list marker resets indentation to 0. `blocks update` and `patch` restore both. `blocks update --blocks` and `raw` send exactly what you wrote.
- Updating a block keeps its children.
- Toggle children are the following blocks with a higher `indentationLevel`, not `content`. Children in `content` turn the toggle into a page.
- Code block `language` needs the full name: `javascript` works, `js` fails.
- `textStyle: page` or `card` turns a text block into a page.
- Posting blocks without a target lands in today's daily note. The CLI refuses to send that.
- **`DELETE /documents` and `PUT /documents/move` with a subpage or block id act on the whole containing document (checked 17 Dec 2026)** and echo the given id as done. `docs rm` and `docs mv` refuse non-root ids; use `blocks rm` or `blocks mv` for subpages.
- `--date today` creates a missing daily note. The API cannot move or restore daily notes.
- Apostrophes and `<` in inline JSON break shells or parse as HTML. Use files.
- Markdown with trailing double spaces or raw HTML is rejected.
- `r.craft.do` URLs are signed and rotate on every read. To copy media, read the source, insert at once with the fresh URL and omit `uploaded`.

## Search

- `search` uses RE2 regular expressions: no look-around. `--include` matches words and silently misses tokens with underscores.
- New pages can take a moment to appear.

## Limits

- 50 requests per 10 s per IP, 100 per 60 s per space, 20,000 blocks per 60 s per space. The CLI waits for `Retry-After`, so a burst looks like a slow call.
- Uploads cap at 5 MB (`FILE_TOO_LARGE`); insert larger files by URL. Files without an extension become generic `file` blocks.
- Block text caps at 20,000 characters.
- `docs mv` takes about 10 ids per call.

## Bulk imports

- A failed insert may have added earlier blocks of the batch. Count children before, compare, then retry.
- One image under 100 px or one unreachable URL fails the whole request.
- Leading spaces before `- ` can return 500 on indentation. Newlines inside list, toggle or heading text split one block into several.
- Craft fetches media URLs on its side and can take minutes. Download once and upload bytes, or send few media blocks per call.
- Create all target pages first so links between them resolve.
- To turn a document into a collection row: add the item, `blocks mv` the top-level blocks into it (ids survive), leave a link in the old document, then trash it.

## Links

- `links in|out` use Craft's experimental internal-links data: links to documents, cards and blocks plus date mentions. User mentions, comments, relations and share URLs are excluded.
- Ids must be document roots. The CLI maps cards and blocks through the local cache. Without it, pass `--doc ROOT` or `--scan`.
- Unknown ids return an empty list. Link text is not returned; `--legacy` keeps anchor text.

## Reminders and tasks

- Reminders are experimental. Times need `Z` or an offset. Without `--at`, a reminder is saved for later with no notification.
- Link-based connections support reminders only when their creator is the space's only active member.
- Every task block shows up in the Tasks view of the app. Use task style only for real to-dos.
- Craft has no task priority field; `--priority` is there for payloads that carry one.

## Not in the REST API

Editable inline tags, arbitrary custom colors and daily-notes range export.
