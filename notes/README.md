# Release notes (`notes/`)

Add one tiny file here for your pull request instead of editing `CHANGELOG.md` directly — so parallel pull requests never clash.

## How to write a note

1. Name it `YYYY-MM-DD-<short-slug>.md`, e.g. `notes/2026-12-30-41-hall.md` (keep `README.md` as is).
2. Write one or more plain-language bullet lines starting with `- ` (indented continuations/sub-bullets, trailing two-space Markdown breaks, and UTF-8 English/日本語/한국어/emoji inside the note are preserved; leading/trailing empty lines at file boundaries and CRLF endings are normalized).
3. Keep your note file in `notes/` permanently — the script never modifies or deletes note files.

## Updating `CHANGELOG.md` (single-writer release step)

Run when cutting a release:

```bash
node scripts/fold-notes.mjs
```

- **Generated block scope:** Everything between `<!-- notes-start -->` and `<!-- notes-end -->` is owned by this script and regenerated from `notes/YYYY-MM-DD-*.md` (newest date first). Treat running the script as a single-writer release step, and keep any manual edits strictly **outside** those markers (in the header above or historical sections below).
- **Historical sections:** All historical headings and bullets below `<!-- notes-end -->` are kept intact (blank lines directly around the markers may be normalized to standard spacing).
- **Safe re-runs:** Writes `CHANGELOG.md` atomically via temp file + rename. Stopping in the middle and re-running is always safe.
