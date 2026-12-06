/**
 * dsh-myfonts — Host half.
 *
 * Font identification from an image through the WhatTheFont service by
 * Monotype, the same backend the public page on myfonts.com uses. Three
 * surfaces share one implementation:
 *
 *   POST /api/myfonts/identify            -> regions + font matches (the tab)
 *   GET  /api/myfonts/last?sid=<session>  -> the last run of the workspace
 *   GET  /api/myfonts/specimen?p=... &w=  -> specimen image, proxied
 *
 * The `myfonts_identify` tool is what a model calls; `/font` repeats a run for
 * an image already on disk. No account, key or public URL is needed; the only
 * thing that leaves the machine is the image being identified.
 */
import { isAbsolute, resolve, sep } from 'node:path'
import { stat } from 'node:fs/promises'

import { MAX_IMAGE_BYTES, loadImage } from './lib/image.mjs'
import { WhatTheFontError, fetchSpecimen, identify } from './lib/whatthefont.mjs'
import { lastPath, matchLine, readLast, short, writeLast } from './lib/store.mjs'

/** Stable Loader row id. */
export const name = 'myfonts'

/** The routes need the webserver; `/font` needs the command registry. */
export const inject = ['webServer', 'commands']

/** Answer "is the live process running this file?" without restarting anything. */
const PLUGIN_VERSION = '0.1.0'

const ROUTE_IDENTIFY = '/api/myfonts/identify'
const ROUTE_LAST = '/api/myfonts/last'
const ROUTE_SPECIMEN = '/api/myfonts/specimen'

/** Largest accepted request body: a 12 MiB image becomes ~16 MiB of base64. */
const MAX_BODY_BYTES = 22 * 1024 * 1024

/** Specimen cache: a handful of images per run, keyed by path and width. */
const specimenCache = new Map()
const SPECIMEN_CACHE_LIMIT = 120

/** IPv4 127/8 predicate. */
function isIPv4Loopback(value) {
  const parts = value.split('.')
  return parts.length === 4
    && parts[0] === '127'
    && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

/** The routes answer the local GUI only; an unknown peer is not local. */
function isLocalSocket(request) {
  const address = request.socket?.remoteAddress
  if (address === undefined || address === null || address === '') return false
  const normalized = address.toLowerCase()
  if (normalized === '::1') return true
  if (normalized.startsWith('::ffff:')) return isIPv4Loopback(normalized.slice('::ffff:'.length))
  return isIPv4Loopback(normalized)
}

/** Loopback names accepted in the Host header. */
function isLoopbackHostName(value) {
  const normalized = value.toLowerCase()
  if (normalized === 'localhost' || normalized === '::1' || normalized === '[::1]') return true
  return isIPv4Loopback(normalized)
}

/**
 * DSH answers exact plugin routes before its own `/api` browser-trust fence, so
 * the plugin enforces an equivalent one: a loopback peer, a Host header naming
 * this very port on a loopback name, no cross-site fetch context, and a
 * same-origin Origin on writes.
 */
function isTrustedRequest(request) {
  if (!isLocalSocket(request)) return false
  const host = request.headers.host
  if (typeof host !== 'string' || host === '') return false
  const match = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(host)
  if (match === null) return false
  if (!isLoopbackHostName(match[1])) return false
  const localPort = request.socket?.localPort
  if (typeof localPort === 'number' && String(localPort) !== match[2]) return false
  const site = request.headers['sec-fetch-site']
  if (typeof site === 'string' && (site === 'cross-site' || site === 'same-site')) return false
  const origin = request.headers.origin
  if ((request.method ?? 'GET').toUpperCase() !== 'GET' && typeof origin !== 'string') return false
  if (typeof origin === 'string') {
    try {
      if (new URL(origin).host !== host) return false
    } catch {
      return false
    }
  }
  return true
}

/** True when `candidate` is the root itself or below it. */
function isInside(root, candidate) {
  const base = resolve(root)
  const target = resolve(candidate)
  return target === base || target.startsWith(`${base}${sep}`)
}

/** Answer one JSON response. */
function sendJson(response, status, payload) {
  const body = `${JSON.stringify(payload)}\n`
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    vary: 'Origin',
  })
  response.end(body)
}

/** Request failure with the HTTP status the client should see. */
function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

/** Read and parse a bounded JSON body. */
async function readJsonBody(request) {
  const declared = Number(request.headers['content-length'] ?? 0)
  if (declared > MAX_BODY_BYTES) {
    throw httpError(413, `body is larger than ${Math.round(MAX_BODY_BYTES / 1024 / 1024)} MiB`)
  }
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    total += chunk.length
    if (total > MAX_BODY_BYTES) throw httpError(413, `body is larger than ${Math.round(MAX_BODY_BYTES / 1024 / 1024)} MiB`)
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') return {}
  try {
    const parsed = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch {
    throw httpError(400, 'request body is not JSON')
  }
}

/** The directory the session works in; newest sessions may not have one yet. */
function sessionDirectory(ctx, agent) {
  try {
    const service = ctx.workingDirectory
    if (service !== undefined && typeof service.get === 'function') {
      const directory = service.get(agent?.session)
      if (typeof directory === 'string' && directory !== '') return directory
    }
  } catch {
    // Service absent or the session has no directory: fall back below.
  }
  const header = agent?.session?.header?.cwd
  if (typeof header === 'string' && header !== '') return header
  return process.cwd()
}

/** Absolute path or nothing. */
function absolutePath(value) {
  return typeof value === 'string' && isAbsolute(value) ? value : undefined
}

/** Resolve the session's directory from the live registry, then stored headers. */
async function directoryForSession(ctx, sid) {
  try {
    const sessions = ctx.get?.('sessions')
    if (sessions !== undefined && typeof sessions.list === 'function') {
      const live = [...sessions.list()].find(session => session?.id === sid)
      const directory = absolutePath(live?.header?.cwd)
      if (directory !== undefined) return directory
    }
  } catch {
    // Fall through to the stored headers.
  }
  try {
    const query = ctx.get?.('sessionQuery')
    if (query !== undefined && typeof query.listSessions === 'function') {
      const records = await query.listSessions()
      const record = records.find(entry => entry?.header?.id === sid)
      const directory = absolutePath(record?.header?.cwd)
      if (directory !== undefined) return directory
    }
  } catch {
    // Unknown session: the caller gets a 404 below.
  }
  return undefined
}

/** Session id, then `dir`, then the process directory. */
async function requestDirectory(ctx, url) {
  const sid = url.searchParams.get('sid')
  if (typeof sid === 'string' && sid !== '') {
    const directory = await directoryForSession(ctx, sid)
    if (directory === undefined) throw httpError(404, `session has no known working directory: ${sid}`)
    const info = await stat(directory).catch(() => undefined)
    if (info === undefined || !info.isDirectory()) throw httpError(404, `directory does not exist: ${directory}`)
    return directory
  }
  const explicit = url.searchParams.get('dir')
  if (typeof explicit === 'string' && explicit !== '') {
    if (!isInside(process.cwd(), explicit)) throw httpError(403, 'dir must be inside the session directory')
    return explicit
  }
  return process.cwd()
}

/** Compact chat text for one run. */
function describe(result, image) {
  const lines = []
  const language = Array.isArray(result.languages) && result.languages.length > 0 ? ` · language: ${result.languages.join(', ')}` : ''
  const regions = Array.isArray(result.regions) ? result.regions : []
  lines.push(`Image: ${image.name}${image.size ? `, ${image.size.width}×${image.size.height}` : ''}${language}`)
  if (regions.length > 0) {
    const listed = regions.slice(0, 6).map(region => `#${region.index} «${region.text}»${region.box ? ` ${region.box.width}×${region.box.height}` : ''}`)
    const more = regions.length > listed.length ? `, ${regions.length - listed.length} more` : ''
    lines.push(`Text regions (${regions.length}): ${listed.join(', ')}${more}`)
  } else {
    lines.push('No text found in the image: the crop needs a readable line of text.')
  }
  const matches = Array.isArray(result.matches) ? result.matches : []
  if (matches.length === 0 && regions.length > 0) {
    lines.push('No matches: the service found no font from the MyFonts catalogue.')
  }
  matches.forEach((match, index) => {
    lines.push(`${index + 1}. ${matchLine(match)}`)
    if (match.page !== undefined) lines.push(`   ${match.page}`)
  })
  if (matches.length > 0) {
    lines.push('Percentages are the service confidence over the image regions; styles of one family are folded into one line.')
  }
  return lines.join('\n')
}

/**
 * Run one identification and remember it for the workspace.
 * @param {{ ctx: object, dir: string, input: object }} params
 * @returns {Promise<object>} the payload stored on disk and returned to callers.
 */
async function runIdentification({ ctx, dir, input }) {
  const image = await loadImage(input.image, { baseDir: dir, maxBytes: MAX_IMAGE_BYTES })
  // An upload knows the file it came from; the services only see bytes, so the
  // name travels alongside the payload instead of inside it.
  const name = typeof input.name === 'string' && input.name.trim() !== ''
    ? input.name.trim().split(/[\\/]/).pop().slice(0, 120)
    : image.name
  const result = await identify({
    imageBase64: image.base64,
    regionIndex: Number.isInteger(input.region) ? input.region : undefined,
    maxRegions: Number.isInteger(input.maxRegions) ? input.maxRegions : undefined,
    limit: Number.isInteger(input.limit) ? input.limit : undefined,
    minConfidence: Number.isFinite(input.minConfidence) ? input.minConfidence : undefined,
  })
  const payload = {
    at: new Date().toISOString(),
    version: PLUGIN_VERSION,
    image: {
      name,
      source: short(image.source, dir),
      mime: image.mime,
      bytes: image.bytes,
      size: image.size ?? null,
    },
    languages: result.languages,
    regions: result.regions,
    used: result.used,
    matches: result.matches,
    timings: result.timings,
  }
  await writeLast(dir, payload).catch(error => {
    ctx.logger?.warn?.(`myfonts: could not store the result: ${String(error?.message ?? error)}`)
  })
  return payload
}

/** Route: identify an uploaded or referenced image. */
async function handleIdentify(ctx, request, response) {
  if (!isTrustedRequest(request)) {
    sendJson(response, 403, { error: 'local same-origin requests only' })
    return
  }
  if ((request.method ?? 'GET').toUpperCase() !== 'POST') {
    sendJson(response, 405, { error: 'method not allowed' })
    return
  }
  const url = new URL(request.url ?? ROUTE_IDENTIFY, 'http://localhost')
  try {
    const body = await readJsonBody(request)
    const dir = await requestDirectory(ctx, url)
    const payload = await runIdentification({
      ctx,
      dir,
      input: {
        image: body.image,
        name: body.name,
        region: body.region,
        maxRegions: body.maxRegions,
        limit: body.limit,
        minConfidence: body.minConfidence,
      },
    })
    sendJson(response, 200, { ok: true, dir, ...payload })
  } catch (error) {
    const status = typeof error?.status === 'number' ? error.status : 400
    sendJson(response, status, {
      ok: false,
      error: String(error?.message ?? error),
      code: error?.code,
    })
  }
}

/** Route: last identification of the workspace. */
async function handleLast(ctx, request, response) {
  if (!isTrustedRequest(request)) {
    sendJson(response, 403, { error: 'local same-origin requests only' })
    return
  }
  if ((request.method ?? 'GET').toUpperCase() !== 'GET') {
    sendJson(response, 405, { error: 'method not allowed' })
    return
  }
  const url = new URL(request.url ?? ROUTE_LAST, 'http://localhost')
  try {
    const dir = await requestDirectory(ctx, url)
    const payload = await readLast(dir)
    sendJson(response, 200, {
      ok: true,
      dir,
      empty: payload === undefined,
      result: payload ?? null,
      lastPath: short(lastPath(dir), dir),
    })
  } catch (error) {
    const status = typeof error?.status === 'number' ? error.status : 400
    sendJson(response, status, { ok: false, error: String(error?.message ?? error) })
  }
}

/** Route: specimen image bytes, proxied so the tab needs no external origin. */
async function handleSpecimen(ctx, request, response) {
  if (!isTrustedRequest(request)) {
    response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('local same-origin requests only')
    return
  }
  if ((request.method ?? 'GET').toUpperCase() !== 'GET') {
    response.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('method not allowed')
    return
  }
  const url = new URL(request.url ?? ROUTE_SPECIMEN, 'http://localhost')
  const path = url.searchParams.get('p') ?? ''
  const width = Number(url.searchParams.get('w') ?? 640)
  const key = `${path}|${Number.isFinite(width) ? width : 640}`
  try {
    let entry = specimenCache.get(key)
    if (entry === undefined) {
      const fetched = await fetchSpecimen(path, Number.isFinite(width) ? width : 640)
      entry = fetched
      if (specimenCache.size >= SPECIMEN_CACHE_LIMIT) specimenCache.clear()
      specimenCache.set(key, entry)
    }
    response.writeHead(200, {
      'content-type': entry.contentType,
      'content-length': entry.body.length,
      'cache-control': 'public, max-age=86400',
    })
    response.end(entry.body)
  } catch (error) {
    ctx.logger?.warn?.(`myfonts: specimen not fetched: ${String(error?.message ?? error)}`)
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('specimen unavailable')
  }
}

/**
 * The model-facing tool.
 * @param ctx - Host context used to resolve the session directory.
 * @returns a registry-ready tool definition.
 */
export function createMyFontsTool(ctx) {
  return {
    name: 'myfonts_identify',
    description:
      'Identify a font from an image through WhatTheFont by Monotype (no API key needed). '
      + 'Give a picture of one line of text — a logo, a screenshot crop, a photo of a sign — and get the text regions it found, the MyFonts font families ranked by confidence, with specimen and page links. '
      + 'Accepts a workspace path, an http(s) URL or a data:base64 image. The result is stored in .dsh/myfonts/ and shown in the «Fonts» tab of the right sidebar.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        image: {
          type: 'string',
          description: 'Image to identify: path relative to the workspace, absolute path, http(s) URL, or data:image/...;base64,...',
        },
        region: {
          type: 'integer',
          description: 'Identify only one text region, by the index a previous call listed. Omit to identify the largest regions',
        },
        maxRegions: {
          type: 'integer',
          description: 'How many of the largest text regions to identify when region is omitted. 1–8, default 3',
        },
        limit: {
          type: 'integer',
          description: 'How many font families to return. 1–20, default 5',
        },
        minConfidence: {
          type: 'number',
          description: 'Drop matches below this confidence (0–1), e.g. 0.6 to keep only close guesses',
        },
      },
      required: ['image'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string' },
          ok: { type: 'boolean' },
          matches: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: true,
              properties: {
                family: { type: 'string' },
                style: { type: 'string' },
                foundry: { type: 'string' },
                percent: { type: 'number' },
                page: { type: 'string' },
              },
            },
          },
        },
        required: ['text', 'ok'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    async execute(args, exec) {
      const dir = sessionDirectory(ctx, exec?.agent)
      try {
        const payload = await runIdentification({
          ctx,
          dir,
          input: {
            image: args?.image,
            region: Number.isInteger(args?.region) ? args.region : undefined,
            maxRegions: Number.isInteger(args?.maxRegions) ? args.maxRegions : undefined,
            limit: Number.isInteger(args?.limit) ? args.limit : undefined,
            minConfidence: Number.isFinite(args?.minConfidence) ? args.minConfidence : undefined,
          },
        })
        return {
          text: describe(payload, payload.image),
          ok: true,
          matches: payload.matches,
        }
      } catch (error) {
        const message = error instanceof WhatTheFontError ? error.message : String(error?.message ?? error)
        const hint = error?.code === 'NOT_IMAGE'
          ? ' Expected PNG, JPEG, GIF, WebP or BMP.'
          : error?.code === 'IMAGE_MISSING'
            ? ' The path is resolved against the session working directory.'
            : ''
        return { text: `myfonts_identify: ${message}${hint}`, ok: false, matches: [] }
      }
    },
  }
}

/** Parse `/font` input: an image, optionally `#N` or `region=N` and `limit=N`. */
function parseCommandInput(rawInput) {
  const tokens = String(rawInput ?? '').trim().split(/\s+/).filter(Boolean)
  const result = {}
  for (const token of tokens) {
    const region = /^#?(\d+)$/.exec(token)
    const assignment = /^(region|limit|confidence)=(.+)$/.exec(token)
    if (region !== null && result.image !== undefined) result.region = Number(region[1])
    else if (assignment !== null) {
      if (assignment[1] === 'region') result.region = Number(assignment[2])
      else if (assignment[1] === 'limit') result.limit = Number(assignment[2])
      else result.minConfidence = Number(assignment[2])
    } else if (result.image === undefined) result.image = token
  }
  return result
}

/**
 * Mount the routes, the tool, and `/font`; unloading the plugin removes them.
 * @param ctx - Host context.
 */
export function apply(ctx) {
  const route = (path, handler, label) => ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path,
    handler: (request, response) => {
      Promise.resolve(handler(ctx, request, response)).catch(error => {
        ctx.logger?.warn?.(`myfonts: ${label} failed: ${String(error?.stack ?? error)}`)
        if (!response.headersSent) sendJson(response, 500, { ok: false, error: 'internal' })
      })
    },
  }), `myfonts: ${path} route`)

  route(ROUTE_IDENTIFY, handleIdentify, 'identify')
  route(ROUTE_LAST, handleLast, 'last')
  route(ROUTE_SPECIMEN, handleSpecimen, 'specimen')

  ctx.inject(['tools'], toolCtx => {
    toolCtx.tools.register(createMyFontsTool(ctx))
  })

  ctx.commands.register({
    name: 'font',
    description: 'Identify the font of an image through WhatTheFont (no key): /font <image> [#region] [limit=5]',
    input: { hint: '<image path|url> [#region] [limit=5] [confidence=0.6]' },
    handler: async invocation => {
      const dir = sessionDirectory(ctx, invocation.agent)
      const parsed = parseCommandInput(invocation.rawInput)
      if (parsed.image === undefined) {
        return {
          kind: 'error',
          text: 'Name an image: /font banner.png, /font https://example.com/logo.png, /font banner.png #2',
        }
      }
      try {
        const payload = await runIdentification({ ctx, dir, input: parsed })
        return { kind: 'success', text: describe(payload, payload.image) }
      } catch (error) {
        const message = error instanceof WhatTheFontError ? error.message : String(error?.message ?? error)
        return { kind: 'error', text: `font: ${message}` }
      }
    },
  })
}

/** Exported for the smoke script: the store path of one workspace. */
export { lastPath }
