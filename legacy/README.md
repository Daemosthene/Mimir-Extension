# legacy/

The pre-WXT (webpack, plain JS) version of Mimir, kept only for reference while
4.1.0 is tested. Nothing here is built or shipped, and lint ignores it.

- `webpack-v4/` — the old root files. Some had uncommitted edits when the project
  moved to TypeScript + WXT, so they were moved here rather than deleted.
  `bubble_mode.*` was never wired into the extension (the popup's injected bubble
  replaced it).

Once 4.1.0 is verified, delete this folder; everything is also in git history.
