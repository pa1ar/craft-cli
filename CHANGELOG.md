# Changelog

All notable changes to craft-cli are recorded here.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [SemVer](https://semver.org/).

Each commit should be one change, scoped enough to land in a single line here.

## [Unreleased]

### Added
- `docs dump --json` returns every document in the active space's local cache as Markdown in one read, and marks documents without a cached body.

## [0.13.3] - 2026-12-17

### Fixed
- `docs mv` refuses subpage and block ids. Craft's API moved the whole containing document for them and reported success.

## [0.13.2] - 2026-12-17

### Fixed
- `docs rm` refuses subpage and block ids. Craft's API trashed the whole containing document for them and reported success.

## [0.13.1] - 2026-12-08

### Changed
- `craft undo` prints the journal entry, document, time and block text it would revert, then asks y/N on a terminal. Without a terminal it refuses and exits 1 unless `--yes` (`-y`) is passed.
- `craft undo --dry-run` reads nothing from Craft; `--dry-run --json` returns the plan.
- `craft undo` help and output say that a second undo reverts the next older change and that there is no redo.
- `craft log` shows the journal entry number.

### Fixed
- Flag text that looks like `--format`, such as `--markdown --format=json`, stays literal instead of turning into `--json`.
- `undo` after `blocks update` or `patch` refuses when the block's style changed since the edit, not only its text.

## [0.13.0] - 2026-12-03

### Added
- `craft <command> [subcommand] --help` and `craft help <command>` for every command, with flags and examples. Help is answered before dispatch and never executes anything.
- `--sibling ID` with `--position before|after` on `blocks append|insert|mermaid|mv`, `col mk` and `wb mk`; `--date` on `col mk` and `wb mk`.
- `blocks update` style flags: `--style`, `--list`, `--indent`, `--color`, `--decorations`, `--align`, `--task-state`. `--blocks FILE|-` updates many blocks.
- `blocks get --date`, `craft search`, `craft --version`, global flags before the command.
- Craft MCP names such as `collections items-add`, `documents list` and `--format json` are accepted.
- `canonical` ownership (`craft` or `github`) in `craft lib`: `list`, `pick` and `get` report it, `sync` mirrors only Craft-owned rows, and `sync --adopt` takes over an existing GitHub folder (#8).
- Bundled `craft-writing` and `craft-canvas` agent skills; the `craft-cli` skill is 5 KB with details in `references/`.

### Changed
- Unknown commands and flags, non-numeric numbers and impossible placements now fail before any request. They were ignored before.
- `craft undo` needs an id or `--last`: the journal is shared by every agent on the machine.
- `blocks update` and `patch` keep heading style and indentation; `undo` restores style changes.
- `raw --header` is gone; it was never sent.

### Fixed
- `blocks update ID --font X` with an empty pipe no longer wipes the text.
- `undo` after `blocks update` no longer reports a false later edit.
- `patch` inserts `$&` and similar text literally; `--flag=a=b` keeps everything after the first `=`.
- Text arguments such as `- [ ] buy milk` are no longer read as short flags.

## [0.12.0] - 2026-12-01

### Added
- `craft daily log` writes and verifies typed daily entries, appends updates to matching toggles, and flags skill issues.

## [0.11.0] - 2026-11-02

### Added
- `craft links map` exposes Craft's `/internal-links` directly: whole-space pairs, `--from`/`--to` documents, `--from-date`/`--to-date` daily notes, `--level block`, cursor paging or `--all`.
- `client.links.page/all/findRoot` and native `backlinks`/`outgoing` returning `/internal-links` items with titles; `LinkScopeError` when a card or block can't be mapped to its document.

### Changed
- `craft links in/out` and `--links` on reads use Craft's native `/internal-links` instead of title search and tree parsing. Results now include date mentions and links with custom text, and carry document titles and reference counts. Card and block ids resolve to their document through the local cache, `--doc` or `--scan`.
- The title-search path is now `--legacy` (`--text` and `--exhaustive` imply it) and is used automatically only when the endpoint is unavailable. JSON from `links` and `backlinks` arrays now use the `/internal-links` item shape.

## [0.10.0] - 2026-10-09

### Added
- `blocks mermaid` inserts native rendered diagrams from inline source, a file or stdin; command discovery and agent skills explain Mermaid rendering and payloads.

## [0.9.0] - 2026-10-08

### Added
- Canonical Craft skills documents, progressive keyword/Jev selection, offline snapshots, complete portable packages, managed local/GitHub sync, and Codex/Claude prompt hooks.

### Changed
- Install guidance selects a public stable release with its matching skill; installer skill linking now requires an explicit destination and verifies PATH/source/connection in its next steps.

## [0.8.0] - 2026-09-22

### Added
- Experimental block reminders: `craft reminders` and `client.reminders` can list, create, reschedule, complete, reopen, and delete reminders through Craft's new REST endpoints.

## [0.7.0] - 2026-09-19

- Load CLI commands on demand, batch local `cat` reads in one helper, and avoid whole-document allocation for budget-only output.

### Added
- Collection item listing supports property and text filters, compact metadata, and opt-in previews.
- `craft lib list/get/export` reads a remote skill catalog without body previews, validates publication metadata, retrieves selected skills, and exports single-file `SKILL.md` files without overwriting existing skills.
- Local-first markdown reads: `docs get`, `docs daily`, `blocks get`, and `cat` serve content from the Craft Desktop PlainTextSearch cache and fall back to the API when the local copy is missing. Reads print `(local)` or `(api)` to stderr so stdout stays pipe-clean.
- `craft read <id>` aliases `docs get`; Markdown reads support `--lines A:B`, `--head N`, `--outline`, and `--budget N` with explicit truncation and a shared budget for `cat`.

### Changed
- Expanded remote skill library help and agent manifest with the portable collection contract, setup, authoring and export workflow; bundled the adoption reference with the shipped skill.
- Local markdown output normalizes Craft's empty page heading to the real document title, and keeps the local `craftdocs://open` deeplinks that resolve cross-space links the API renders as `invalid:out_of_scope`.
- Backlinks are now opt-in via `--links`. They always need an API round trip, so reads no longer fetch them by default. `--no-links` is still accepted as a no-op.
- A markdown read without backlinks is a single API request instead of two; the structured fetch is only made when backlinks need the title.
- Keep Craft Desktop cache authoritative for ordinary reads; use `--source api` for immediate read-after-write confirmation. Remove persistent local/API equality gating.

### Fixed
- Preserve meaningful whitespace in local Markdown; enforce strict local content reads, honor raw/exhaustive flags, and validate daily dates consistently across local and API paths.
- Local `docs search` returned zero document matches for common terms. The `entityType` filter now runs in SQL instead of after a `LIMIT`, so a term like `cin` finds its documents again.

## [0.6.2] - 2026-09-16

### Fixed
- Profile-scoped local document listing and search now select the matching Craft space, and explicit `--source api` reads correctly bypass the local store.

## [0.6.1] - 2026-09-04

### Changed
- Agent-facing skill, README, CLI help, and `agent-context` now make local-first read routing explicit, distinguish local-capable commands from REST-only operations, and document current Craft API coverage without claiming app-only features.

## [0.6.0] - 2026-09-04

### Added
- Local Craft media workflows: `craft media local` resolves on-device full assets, analysis prefers them over downloads, and `craft media replace` performs a verified upload-before-delete swap.

### Changed
- Media uploads now infer common image, video, audio, and PDF content types.
- Public block types now include the latest Craft page styling and separator fields from the 2026-09-04 upstream OpenAPI snapshot.
- Retries now add jitter when Craft does not return `Retry-After`, matching current API guidance.

## [0.5.1] - 2026-08-27

### Changed
- Agent skill discovery now honors user-declared canonical skill locations and otherwise directs agents to register the bundled skill in their active harness; attribution guidance uses the harness-neutral `#by/ai` tag and preserves exact/source-only content when requested.

### Fixed
- macOS builds now re-sign and verify the completed Bun executable, preventing invalid Mach-O signatures from causing an immediate exit 137; the installer also refuses to link a binary that cannot launch.

## [0.5.0] - 2026-07-18

### Added
- Space-wide task exploration: `craft tasks` now uses the live `scope=all` endpoint by default and supports composable filters for state, document, location, text, dates, repeat, reminders/notifications, overdue tasks, native priority, and result limits; task updates can also move tasks and clear dates with `none`.

## [0.4.0] - 2026-06-29

### Added
- Collection view commands: `craft col views` can list, create, update, delete, and activate table/gallery/kanban view definitions.

## [0.3.0] - 2026-06-24

### Added
- MIT `LICENSE` file. `package.json` now declares `license: MIT` and adds `author`, `repository`, `homepage`, `bugs` fields - npm-publishable shape.
- Agent-first CLI improvements: `craft source`, `doctor`, `agent-context`, `which`, JSON `--select`, and broader write-command `--dry-run` previews.
- Demand-loaded `craft skills` command group plus bundled `media-analyze` skill and `craft media analyze <blockId>` alias.

### Changed
- `craft whoami` and `craft doctor` now use short health-check timeouts instead of waiting through long default API retries on stalled `/connection` calls.
- README: unaffiliated/unofficial disclaimer near the top.
- README: "For AI agents" section collapsed into a single paste-to-AI install block. Mirrored on https://1ar.io/projects/craft-cli (see CLAUDE.md "Sync with 1ar.io" rule).

## [0.2.0] - 2026-05-01

### Fixed
- `client.blocks.insert` no longer auto-marks `r.craft.do` media blocks as `uploaded: true`. Those URLs are signed and time-limited; storing them with `uploaded: true` meant the asset displayed "not available" once the signature rotated. The API now re-fetches and re-signs on insert.

### Changed
- `normalizeCraftMediaBlocks` is now an opt-in helper. It still injects `uploaded: true` + a default `mimeType` for `r.craft.do` blocks, but you only get that behavior if you call it explicitly.

### Internal
- Dropped obsolete `remotion/` entry from `.gitignore`.

## [0.1.0] - 2026-05-01

Baseline public release.

### Added
- Bun-compiled single binary CLI wrapping the Craft Docs REST API.
- Hybrid mode: local SQLite + PlainTextSearch reads, REST writes.
- API-only mode for Linux / headless / hosts without the Craft desktop app.
- Mutation journal (`~/.cache/craft-cli/journal.db`) with `craft cat`, `craft diff`, `craft log`, `craft undo`.
- `craft patch` find-and-replace at block granularity.
- Backlink reconstruction on document fetch via title-based search + `block://` URI filtering.
- TypeScript library export at `@1ar/craft-cli/lib` for Raycast and Node consumers.
- Agent skill bundle at `skill/SKILL.md`; `install.sh` symlinks to `~/.claude/skills/craft-cli` when present.
- Demo GIF in README.

[Unreleased]: https://github.com/pa1ar/craft-cli/compare/v0.13.3...HEAD
[0.13.3]: https://github.com/pa1ar/craft-cli/compare/v0.13.2...v0.13.3
[0.13.2]: https://github.com/pa1ar/craft-cli/compare/v0.13.1...v0.13.2
[0.13.1]: https://github.com/pa1ar/craft-cli/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/pa1ar/craft-cli/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/pa1ar/craft-cli/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/pa1ar/craft-cli/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/pa1ar/craft-cli/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/pa1ar/craft-cli/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/pa1ar/craft-cli/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/pa1ar/craft-cli/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/pa1ar/craft-cli/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/pa1ar/craft-cli/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/pa1ar/craft-cli/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/pa1ar/craft-cli/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/pa1ar/craft-cli/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/pa1ar/craft-cli/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/pa1ar/craft-cli/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/pa1ar/craft-cli/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/pa1ar/craft-cli/releases/tag/v0.1.0
