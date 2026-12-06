# Changelog

## [0.1.1] — 2026-12-06

### Changed

- The tab is more compact: smaller paddings and type scale, a 112×56 specimen
  thumb instead of 148×74, and tighter card spacing, so all five matches and the
  caveat fit on one screen of a 1280×800 window.

### Fixed

- The uploaded file's own name is shown in the tab instead of `image`.

## [0.1.0] — 2026-12-06

First public release.

### Added

- `myfonts_identify` tool: text regions from an image plus MyFonts font families
  ranked by confidence, with specimen and page links. Path, `http(s)` URL or
  `data:base64` input; `region`, `maxRegions`, `limit`, `minConfidence` options.
- `/font` command: the same run for a file already on disk, without a model call.
- «Fonts» tab in the right sidebar: drag-and-drop and clipboard paste, text
  region chips, specimen renders through the plugin route, links to the family
  and store pages, the last run of the workspace restored on open. UI follows
  the browser language (en/ru/zh).
- Identification through the endpoints behind the public WhatTheFont page:
  `autocrop`, `v1/prediction` and the MyFonts search index. No key or account.
- Last result stored in `.dsh/myfonts/last.json` inside the workspace.

### Security

- `/api/myfonts/*` routes answer loopback peers only, require a matching `Host`
  header, reject cross-site fetch contexts and require a same-origin `Origin`
  for writes.
- The specimen route accepts a path, never a host, and refuses `..`.
- Images are capped at 12 MiB, request bodies at 22 MiB.
- No dependencies, no install scripts, no shell.
