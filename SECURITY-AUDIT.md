# Security audit — 0.1.0

Date: 2026-12-06. Scope: the whole repository at 0.1.0, with the plugin loaded
into a desktop DeepSeek Harness profile.

## What was checked

| Area | Check | Result |
|---|---|---|
| Credentials | grep for keys, tokens, cookies, passwords in sources and fixtures | none |
| Dependencies | `package.json` has no `dependencies`/`devDependencies`; four `.js` files ship | none |
| Install scripts | no `preinstall`/`postinstall`/`prepare`; `scripts` are `test`, `test:live`, `verify` | none |
| Shell access | no `child_process`, `exec`, `spawn` in the plugin | none |
| Filesystem writes | only `.dsh/myfonts/last.json` inside the session workspace | confirmed in code and in a live run |
| Reads | image input (path/URL/base64) and the stored JSON only | confirmed |
| Outbound hosts | fixed set: `fi-api.monotype.com`, `search-myfonts-api.monotype.com`, `cdn.myfonts.net` | confirmed by reading the three modules |
| Local routes | loopback peer, `Host` port match, `Sec-Fetch-Site`, same-origin `Origin` on POST | covered by the smoke test (`isTrustedRequest` in the source) and by a live page reload |
| Specimen route | rejects `http://`, `//host`, `..` and relative paths | covered by `npm test` |
| Input bounds | 12 MiB image, 22 MiB body, 8 regions, 100 styles per region | covered by `npm test` |
| HTML injection | font names are decoded from entities and rendered as React text, never as HTML | by construction (no `dangerouslySetInnerHTML`) |
| External links | `target="_blank"` always with `rel="noopener noreferrer"` | confirmed in `client.js` |
| Absolute paths in sources | no developer path leaked into the published tree | covered by `npm test` |

## Live run

`npm run test:live` on `test/fixtures/banner.png` returned two regions
(`Sunshine`, `Bakery`), language `en` and five MyFonts families with specimen
paths, in ~4 s. The Host tab and the `/font` command returned the same JSON from
the same store file.

## Known limitations

- The endpoints belong to Monotype's public page, not to a published API. Their
  shape can change without notice; the plugin reports the HTTP failure rather
  than retrying blindly.
- Confidence is relative to the returned candidates, so a high percentage does
  not prove the font matches. The tab and the tool output say so.
- Only the MyFonts catalogue can be identified; free and custom fonts are often
  absent.
- The service sees the uploaded image. Do not identify images you are not
  allowed to send to a third party.
