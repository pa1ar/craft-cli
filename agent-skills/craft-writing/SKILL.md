---
name: craft-writing
description: Write well-formed Craft Docs pages - which block type to use, typed block JSON, toggles, callouts, link cards, tables, dates, internal links, Mermaid. Use before creating or restructuring content in Craft, or when Markdown alone cannot express the layout.
---

# Writing in Craft

One block is one paragraph, bullet, heading or card. Give every point its own block so it can be linked, moved and nested. Standard Markdown works in `craft blocks append`; this file covers what is specific to Craft.

## Blocks

| Block | Use for | JSON for `craft blocks insert` |
| --- | --- | --- |
| Heading | sections | `{"type":"text","textStyle":"h2","markdown":"..."}` (h1 to h4) |
| Bullet, numbered | points, steps | `{"type":"text","listStyle":"bullet","markdown":"..."}` (`numbered`) |
| Task | real to-dos only | `{"type":"text","listStyle":"task","markdown":"..."}` |
| Toggle | detail on this page | `{"type":"text","listStyle":"toggle","markdown":"..."}` |
| Page, card | its own destination | `{"type":"page","textStyle":"page","markdown":"Title","content":[...]}` (`card`) |
| Callout, quote | one short summary; verbatim words | `{"type":"text","decorations":["callout"],"markdown":"..."}` (`quote`) |
| Caption | small note under a block | `{"type":"text","textStyle":"caption","markdown":"..."}` |
| Divider | separate zones | `{"type":"line","lineStyle":"regular"}` (pageBreak, strong, light, extraLight) |
| Link card | site or repo worth a preview | `{"type":"richUrl","url":"https://..."}` |
| Code | code, config, verbatim text | `{"type":"code","language":"javascript","rawCode":"..."}` |
| Diagram | flows, architecture | `{"type":"code","language":"mermaid","rawCode":"flowchart LR; A --> B"}` |
| Table | small comparisons | `{"type":"table","markdown":"| a | b |\n| --- | --- |\n| 1 | 2 |"}` |

Optional on text: `indentationLevel` 0 to 5, `color` `#RRGGBB`, `font` system, serif, mono or rounded.

## Toggles

Children follow the toggle with a higher `indentationLevel`. Do not put them in `content`.

```json
[
  {"type":"text","listStyle":"toggle","markdown":"Release notes"},
  {"type":"text","listStyle":"bullet","indentationLevel":1,"markdown":"Faster search"},
  {"type":"text","listStyle":"bullet","indentationLevel":1,"markdown":"Fixed undo"}
]
```

Use a page for content people open on its own and a toggle for detail on the current page. Never set `listStyle` toggle on a page.

## Callouts

Consecutive blocks with `"decorations":["callout"]` render as one panel. Keep one point per block and repeat the decoration.

## Links and dates

- Inside Craft: `[Title](block://ID)`. Outside Craft: `craftdocs://open?spaceId=SPACE&blockId=ID`.
- Date chip: `[27 Sep 2026](date://2026-09-27)`.
- Highlight: `<highlight color="green">shipped</highlight>`.
- Link pages by readable title. A placeholder such as `block://ID` in live text becomes a broken link; wrap examples in inline code.

## Do not

- Bold a paragraph to fake a heading.
- Squash several points into one block with line breaks.
- Paste notes into code blocks to keep their formatting.
- Use task blocks for tips or criteria: each one lands in the user's task list.
- Put `- `, `1. ` or `+ ` in `markdown` when you also set `listStyle`. Markers are parsed.

## Check

`craft blocks get PAGE --json --source api`: check `listStyle`, `indentationLevel`, `textStyle` and that links carry real ids. Diagrams and layout only show in the app.
