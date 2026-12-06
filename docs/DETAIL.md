# How the numbers are produced

The tool returns one run of the WhatTheFont pipeline. Three calls happen per
image, and each contributes something different to the answer.

## 1. Regions (autocrop)

`POST fi-api.monotype.com/autocrop` returns the boxes it considers text, each
with the string it read and the detected language. A run of the banner fixture
“Sunshine Bakery” reports two regions — `#0 «Sunshine» 467×107` and
`#1 «Bakery» 367×105` — and language `en`.

This step decides what gets compared. Text is picked by area: the largest
regions are identified unless `region` names one explicitly. A decorative logo
whose letters touch, a single word on a curved sign, or very low contrast can
come back as no regions at all; the tool then says so instead of inventing a
result.

## 2. Prediction

`POST fi-api.monotype.com/v1/prediction` returns up to 100 style identifiers for
one annotation index, each with a `confidence` in `[0, 1)`. The confidence is
the service's own — a relative ranking over the returned candidates, not a
probability that the font is correct. It can legitimately be high for the wrong
family: the Abril Fatface fixture comes back with 96.7 % for a sans-serif,
because the ranking compares shapes inside a catalogue that does not contain the
font at all.

That is why every surface in this plugin prints the number with the caveat
attached, and why the list is shown rather than a single answer.

## 3. Resolution (search)

The identifiers are resolved in one Algolia query against `universal_search_data`
through `search-myfonts-api.monotype.com`. Two kinds of identifier exist:

- a decimal id, matched on `font_data.pim_style_id:<id>`;
- a 40-hex sha1, matched on `font_data.visual_hash:"<hash>"`.

Every term carries its rank as an Algolia score (`<score=100>`, `<score=99>`, …)
so the index orders the response the way the prediction ranked it. If the filter
returns nothing, the plugin retries once without the scores: a filter the index
does not understand answers with zero hits rather than an error.

The hits carry the family name, the style name, the foundry, specimen image
paths and the cheapest price per currency. Styles of one family are folded into
a single card — a family page is what a person can open — and the cards are
sorted by their best confidence. `limit` then trims the list.

## A failed run, and what it means

| What you see | Why | What to try |
|---|---|---|
| `No text found in the image` | autocrop found no text boxes | a tighter crop, one line of text, more contrast |
| `No matches: the service found no font…` | the ids resolved to no catalogue hit | another region, or accept that the font is not in MyFonts |
| `WhatTheFont refused the request (403)` | the endpoints answered something that is not the browser-shaped request | retry later; the service changed or rate-limited |
| `the service did not answer within …` | the request timed out | retry; smaller images answer faster |
| `image is larger than 12 MiB` | the size cap | downscale the crop |

The plugin never substitutes a guess for an error: a run either has matches or
says why it does not.

## Timing

A two-region banner run measures roughly 0.6 s for the crop, 1.3 s per predicted
region and 0.7 s for the resolution query on a normal connection — the tab shows
the total and the tool returns the split. Prediction is the slow part and is
called once per identified region.

## Privacy

The only thing sent to Monotype is the image itself, base64, on the crop and
prediction calls, with the origin and referer the browser page sends. The result
is written to `.dsh/myfonts/last.json` inside the workspace; specimen images are
proxied and cached in memory, never written to disk. No account, token or
telemetry is involved, and the plugin has no configuration to leak.
