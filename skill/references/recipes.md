# Recipes

## Find a document by exact title

```sh
craft search '^LTM$' --source api --json | jq -r '.items[0].documentId'
```

## Rename a tag everywhere

```sh
craft search '#type/idea' --fetch-blocks --json |
  jq -r '.items[].blocks[] | select(.markdown | contains("#type/idea")) | .id' |
  while read -r id; do
    craft blocks get "$id" --json --depth 0 | jq -r .markdown | sed 's|#type/idea|#idea|g' |
      craft blocks update "$id" -
  done
```

## Restyle many blocks

```sh
craft blocks get PAGE --json | jq '[.content[] | select(.textStyle=="h4") | {id, textStyle:"h3"}]' > u.json
craft blocks update --blocks u.json --dry-run --json
craft blocks update --blocks u.json
```

## Daily log entry

`craft daily log --help` is the whole format. It adds time and agent tag, creates a missing note, verifies indentation and prints the toggle id.

```sh
craft daily log "Project: what shipped" --agent claude \
  --bullet "Request: ..." --bullet "Result: ..." --bullet "Links: [Page](block://ID)"
```

`--update` adds to your latest entry for that project, `--issue` tags it `#to/fix`. A daily note in Recently Deleted must be restored in the app.

## Media

```sh
craft media local BLOCK            # on-device file path; treat as read-only
craft media analyze BLOCK --estimate
craft media replace BLOCK new.mov  # new block id; old block removed after verification
```

`analyze` uses OpenAI (`OPENAI_API_KEY`, `ffmpeg` for video and audio) and is capped at EUR 1 unless `--max-cost` changes it. It writes a run block under the source block.

## Automation skills

`craft skills ls|search|show|validate|run` runs bundled skills and those in `~/.craft-cli/skills` as subprocesses with JSON in and out. The CLI performs the Craft writes and journals them. Default cap EUR 1; `--estimate` runs nothing.

## Mermaid

Pass bare source without fences. Craft renders the block; the API returns the source. Use `LR` for horizontal and `TB` for vertical flow. The CLI does not validate syntax, so check the app when it matters.

## History

```sh
craft log PAGE --last 5
craft diff PAGE
craft undo PAGE --dry-run
craft undo PAGE --yes
```

The journal (`~/.cache/craft-cli/journal.db`) is shared by every agent on the machine. `undo` therefore wants an id.

`undo` prints the journal entry, document, time and block text before it writes. Without a terminal it refuses unless `--yes` is passed. A second undo reverts the next older change, not the first undo, and there is no redo. The text an undo replaced stays in `craft log --json`.

## TypeScript

```ts
import { CraftClient } from "@1ar/craft-cli/lib";
const c = new CraftClient({ url: process.env.CRAFT_URL!, key: process.env.CRAFT_KEY! });
const hits = await c.documents.search({ regexps: "LTM|memory" });
```
