# MyFonts

Identify a font from an image inside DeepSeek Harness, through the
[WhatTheFont](https://www.myfonts.com/pages/whatthefont/) service by Monotype —
the same service behind the public MyFonts page. No API key, no account, no
public URL for the image.

![The Fonts tab: an uploaded banner, two text regions, five MyFonts families with specimen renders and confidence badges](assets/preview.png)

## What it adds

| Surface | What it does |
|---|---|
| `myfonts_identify` tool | The model sends a picture of text — a logo, a screenshot crop, a photo of a sign — and gets back the text regions it found plus the MyFonts families ranked by confidence, with specimen and page links. |
| `/font` command | The same run for an image already on disk, without a model call. |
| «Fonts» tab | A right-sidebar panel: drag a file in or paste from the clipboard (⌘V), switch between the text regions of the image, open specimen renders and font pages. It restores the last run of the workspace when you come back to it. |
| Workspace store | `.dsh/myfonts/last.json` — the tab, the command and the tool all read the same result, so the panel and the chat never disagree. |

The tab UI follows the browser language (English, Russian, Chinese).

## Install

From the repository directory:

```sh
dsh plugin --profile desktop add link:"$(pwd)"
```

Or copy the directory into the profile and add it as a bundle in
**Plugins → Bundles**. The bundle patch inserts one Host row (`myfonts`) and the
client module declared in `package.json` (`dsh.client`). There are no
dependencies, no install scripts and no binaries — the plugin is four JavaScript
files.

Restart DeepSeek Harness after installing: the Host routes and the tab are
registered at startup.

## Use

Ask in chat:

```
identify the font in design/hero.png
what font is on this image? https://example.com/sign.jpg
распознай шрифт: logo.png #0
```

The tool takes:

| Parameter | Meaning |
|---|---|
| `image` | Path relative to the workspace, absolute path, `http(s)` URL, or `data:image/…;base64,…` |
| `region` | Identify one text region, by the index a previous call listed; omit for the largest regions |
| `maxRegions` | How many of the largest text regions to identify when `region` is omitted, 1–8, default 3 |
| `limit` | How many font families to return, 1–20, default 5 |
| `minConfidence` | Drop matches below this confidence (0–1), e.g. `0.6` |

Without a model:

```
/font banner.png
/font logo.png #2
/font sign.jpg limit=10 confidence=0.6
```

In the tab: drop an image, watch the text regions appear as chips, click a chip
to identify just that region, follow «Font page ↗» for the full family or
«Buy ↗» for the store page. The specimen renders come through the plugin's own
route, so the panel needs no access to the image CDN.

## How the identification works

The plugin talks to the same three endpoints the public page uses:

1. `POST https://fi-api.monotype.com/autocrop` — finds text regions in the
   image and returns their boxes, the recognised text and an image `md5`.
2. `POST https://fi-api.monotype.com/v1/prediction` — returns up to 100 style
   identifiers with a confidence each, for one annotation index.
3. `POST https://search-myfonts-api.monotype.com/v1/myfonts-search` — the
   Algolia index behind MyFonts, resolving those identifiers to families with
   names, foundries, specimen images and prices.

Numeric identifiers are matched on `font_data.pim_style_id`, 40-hex ones on
`font_data.visual_hash`. Styles of one family are folded into a single card,
because a family page is what a person can actually open, and the list is
sorted by confidence.

Two things the plugin deliberately says out loud, in the tool output and in the
tab: the percentages are the service's confidence over the image regions, not a
guarantee, and only fonts in the MyFonts catalogue can be found — free and
custom fonts are often absent. See [docs/DETAIL.md](docs/DETAIL.md) for what the
numbers mean and how to read a failed run.

## Data and network

Leaves the machine: the image being identified — base64 to `fi-api.monotype.com`
for the crop and the prediction, and nothing else. Font pages and specimen
images are fetched only when the tab or the tool needs them.

Stays on the machine: `.dsh/myfonts/last.json` in the workspace (image name,
size, regions, matches, timings) and the in-memory specimen cache of the Host
process. The plugin keeps no uploads, no accounts and no tokens; there is
nothing to configure.

The service is the one behind Monotype's public page: no key is sent and none is
needed. It is not a published API with a compatibility promise, so a change on
their side can break identification — the plugin then reports the HTTP failure
instead of guessing. MyFonts, WhatTheFont and Monotype are trademarks of
Monotype Imaging Inc.; this plugin is not affiliated with them.

## Security

- **No credentials.** Nothing to store, nothing to leak; the plugin cannot reach
  an account.
- **Local routes only.** The three `/api/myfonts/*` routes answer a loopback
  peer, require a `Host` header naming this very port on a loopback name, reject
  cross-site fetch contexts, and need a same-origin `Origin` for writes.
- **No open proxy.** `/api/myfonts/specimen` takes a path — never a host — and
  refuses anything that is not `/...` without `..`.
- **Bounded input.** Images are capped at 12 MiB, request bodies at 22 MiB, and
  identifications at 8 regions and 100 styles per region.
- **No install scripts, no shell, no dependencies.** Four `.js` files and a
  manifest.

## Requirements

- DeepSeek Harness `>= 0.2.2-rc.1` with the right sidebar and the command
  registry (both are part of the desktop profile).
- Node.js 22 or newer on the Host side.
- Network access to `fi-api.monotype.com`, `search-myfonts-api.monotype.com`
  and `cdn.myfonts.net`.

## Development

```sh
npm test               # offline: sniffing, store, guards, syntax, packaging
npm run test:live      # one real identification of test/fixtures/banner.png
npm run verify         # publishing checklist (manifest, locales, docs, CI)
```

`test/fixtures/banner.png` is a 900×260 render of “Sunshine Bakery” in Abril
Fatface. `npm run test:live -- path/to/image.png --region 1 --limit 10` runs any
image you have.

## License

MIT © 2026 maxisoft-git. The plugin contains no Monotype code, fonts or data; it
calls their public endpoints the way the browser page does.
