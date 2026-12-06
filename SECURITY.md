# Security

## What the plugin touches

The plugin has four surfaces: one model-facing tool (`myfonts_identify`), one
command (`/font`), three local HTTP routes under `/api/myfonts/`, and one
right-sidebar tab. All of them end in the same code path, which reads an image,
sends it to Monotype's WhatTheFont endpoints, resolves the answer and stores the
result inside the workspace.

## Data that leaves the machine

- **The image being identified**, base64-encoded, to `fi-api.monotype.com` — the
  crop call and the prediction call.
- **The resolved style identifiers**, to `search-myfonts-api.monotype.com`, only
  if the prediction returned any.
- **Specimen image requests**, to `cdn.myfonts.net`, only when the tab shows a
  card or the tool needs a specimen URL.

Nothing else is sent: no account, no token, no file names, no paths, no chat
content, no telemetry. The image is the only user data involved, and it is the
same request the public WhatTheFont page makes when a person drops a file there.

## Data kept on the machine

- `.dsh/myfonts/last.json` in the session workspace: the image name, size, mime,
  the text regions, the matches and the timings. The image itself is not stored.
- An in-memory cache of at most 120 specimen images in the Host process. It is
  not written to disk and disappears with the process.

## Local routes

`/api/myfonts/identify` (POST), `/api/myfonts/last` (GET) and
`/api/myfonts/specimen` (GET) protect themselves:

- the socket peer must be loopback (`127.0.0.0/8`, `::1`, or the IPv4-mapped
  form);
- the `Host` header must name the port the request arrived on, under a loopback
  name, which stops DNS-rebinding pages;
- a `Sec-Fetch-Site` of `cross-site` or `same-site` is rejected;
- a non-GET request needs an `Origin` that equals the `Host`, so another origin
  cannot drive an identification with the victim's browser;
- the specimen route only accepts a path (`/...`, no `..`), never a host, so it
  cannot be used as an open proxy;
- bodies are bounded (22 MiB) and images are bounded (12 MiB) before the work
  starts.

## Credentials and dependencies

The plugin stores, reads and transmits no credentials, and has no configuration.
It has no dependencies, no install scripts, no native code and no shell access;
`package.json` lists four JavaScript entry points. The bundle patch inserts one
Host row and the client module; nothing in the profile is rewritten.

## Reporting

Open an issue at https://github.com/maxisoft-git/dsh-myfonts/issues or, for
something you would rather not publish, email the maintainer through the address
on the GitHub profile. Please include the plugin version and the exact error
text; do not include the image or anything private from a session.

## Supported versions

Only the latest release receives fixes. The plugin is tested against the Node.js
version shipped with DeepSeek Harness and the current desktop profile.
