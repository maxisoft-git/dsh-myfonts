/**
 * Image intake: a workspace path, an http(s) URL, a `data:` URL or raw base64.
 *
 * The WhatTheFont image services take a bare base64 string, so everything the
 * plugin accepts is normalised to one here — and refused early when the type is
 * not an image or the file is larger than the upload limits allow.
 */
import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'

import { WhatTheFontError } from './whatthefont.mjs'

/** Largest image the services accept from this plugin (12 MiB decoded). */
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024

/** User-Agent for image URLs; the same browser identity the API expects. */
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'

/**
 * Split a `data:` URL.
 * @param {string} value - candidate.
 * @returns {{ mime: string, base64: string } | undefined}
 */
export function parseDataUrl(value) {
  const match = /^data:([\w.+-]+\/[\w.+-]+)?;base64,(.*)$/s.exec(value)
  if (match === null) return undefined
  return { mime: match[1] ?? 'application/octet-stream', base64: match[2].replace(/\s+/g, '') }
}

/**
 * Recognise an image by its first bytes; the services only take real images.
 * @param {Buffer} buffer - file contents.
 * @returns {string | undefined} MIME type.
 */
export function sniffMime(buffer) {
  if (buffer.length < 12) return undefined
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png'
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (buffer.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif'
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return 'image/bmp'
  return undefined
}

/**
 * Read the pixel size of a PNG, JPEG, GIF or WebP without decoding it.
 * @param {Buffer} buffer - image bytes.
 * @returns {{ width: number, height: number } | undefined} size in pixels.
 */
export function imageSize(buffer) {
  try {
    if (buffer[0] === 0x89 && buffer[1] === 0x50) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) { offset += 1; continue }
        const marker = buffer[offset + 1]
        const length = buffer.readUInt16BE(offset + 2)
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) }
        }
        offset += 2 + length
      }
      return undefined
    }
    if (buffer.subarray(0, 4).toString('latin1') === 'GIF8') {
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) }
    }
    if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') {
      const kind = buffer.subarray(12, 16).toString('latin1')
      if (kind === 'VP8 ') return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff }
      if (kind === 'VP8L') {
        const bits = buffer.readUInt32LE(21)
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
      }
      if (kind === 'VP8X') return { width: buffer.readUIntLE(24, 3) + 1, height: buffer.readUIntLE(27, 3) + 1 }
    }
  } catch {
    // A truncated header is not an error worth failing an upload over.
  }
  return undefined
}

/**
 * Normalise one caller-supplied image into base64 the services accept.
 *
 * @param {string} input - path, URL, `data:` URL or raw base64.
 * @param {{ baseDir?: string, maxBytes?: number }} [options] - `baseDir` resolves
 *   relative paths (the session workspace); `maxBytes` overrides the limit.
 * @returns {Promise<{ base64: string, mime: string, bytes: number, source: string, name: string, size?: { width: number, height: number } }>}
 */
export async function loadImage(input, options = {}) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new WhatTheFontError('no image given: a path, a URL or data:base64', 'NO_IMAGE')
  }
  const value = input.trim()
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES

  const fromData = parseDataUrl(value)
  if (fromData !== undefined) {
    if (!fromData.mime.startsWith('image/')) {
      throw new WhatTheFontError(`data: URL must be image/*, not ${fromData.mime}`, 'NOT_IMAGE')
    }
    const buffer = Buffer.from(fromData.base64, 'base64')
    return finish(buffer, fromData.base64, 'data:', 'image', maxBytes)
  }

  if (/^https?:\/\//i.test(value)) {
    let response
    try {
      response = await fetch(value, { headers: { 'user-agent': USER_AGENT, accept: 'image/*' }, signal: AbortSignal.timeout(30000) })
    } catch (error) {
      throw new WhatTheFontError(`could not download the image: ${String(error?.message ?? error)}`, 'IMAGE_FETCH')
    }
    if (!response.ok) throw new WhatTheFontError(`HTTP ${response.status} while downloading ${value}`, 'IMAGE_FETCH', { status: response.status })
    const declared = Number(response.headers.get('content-length') ?? 0)
    if (declared > maxBytes) throw new WhatTheFontError(`image is larger than ${Math.round(maxBytes / 1024 / 1024)} MiB`, 'IMAGE_TOO_LARGE')
    const buffer = Buffer.from(await response.arrayBuffer())
    const name = value.split('/').pop()?.split('?')[0] ?? 'image'
    return finish(buffer, buffer.toString('base64'), value, name, maxBytes)
  }

  // A bare base64 payload has no path separator of its own: `+`, `/` and `=`
  // are part of its alphabet, so the only reliable test is to decode it and
  // look at the bytes. A string that decodes to a known image is a payload;
  // anything else is treated as a path below.
  const compact = value.replace(/\s+/g, '')
  if (compact.length > 64 && compact.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    const buffer = Buffer.from(compact, 'base64')
    if (sniffMime(buffer) !== undefined) return finish(buffer, compact, 'base64:', 'image', maxBytes)
  }

  const path = isAbsolute(value) ? value : resolve(options.baseDir ?? process.cwd(), value)
  let buffer
  try {
    buffer = await readFile(path)
  } catch (error) {
    if (error?.code === 'ENOENT') throw new WhatTheFontError(`file not found: ${path}`, 'IMAGE_MISSING')
    if (error?.code === 'EACCES') throw new WhatTheFontError(`no access to the file: ${path}`, 'IMAGE_FORBIDDEN')
    throw new WhatTheFontError(`could not read ${path}: ${String(error?.message ?? error)}`, 'IMAGE_READ')
  }
  return finish(buffer, buffer.toString('base64'), path, path.split('/').pop() ?? 'image', maxBytes)
}

/** Validate the bytes and build the normalised result. */
function finish(buffer, base64, source, name, maxBytes) {
  if (buffer.length === 0) throw new WhatTheFontError('empty file', 'EMPTY_IMAGE')
  if (buffer.length > maxBytes) {
    throw new WhatTheFontError(`image is ${Math.round(buffer.length / 1024 / 1024)} MiB — over the limit of ${Math.round(maxBytes / 1024 / 1024)} MiB`, 'IMAGE_TOO_LARGE')
  }
  const mime = sniffMime(buffer)
  if (mime === undefined) throw new WhatTheFontError('not a PNG, JPEG, GIF, WebP or BMP', 'NOT_IMAGE')
  return { base64, mime, bytes: buffer.length, source, name, size: imageSize(buffer) }
}
