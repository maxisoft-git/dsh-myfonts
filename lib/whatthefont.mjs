/**
 * WhatTheFont client by Monotype.
 *
 * The plugin talks to the same three services the WhatTheFont page on
 * `myfonts.com` uses, so no API key, account or public image hosting is needed:
 *
 *   1. POST https://fi-api.monotype.com/autocrop        — text regions in an image;
 *   2. POST https://fi-api.monotype.com/v1/prediction   — style ids for one region,
 *      ranked by confidence;
 *   3. POST https://search-myfonts-api.monotype.com     — the ids resolved to font
 *      families, style names, foundries, prices and specimen URLs.
 *
 * Step 3 is an Algolia proxy over MyFonts' `universal_search_data` index: the
 * ids arrive as Algolia numeric filters (`font_data.pim_style_id:205306`) or as
 * quoted visual hashes (`font_data.visual_hash:"eb2e83..."`), and the order is
 * carried by the `<score=NN>` suffix. Identifiers that no longer exist in the
 * index simply come back without a hit.
 */

/** Endpoint of the image services (crop + prediction). */
export const IMAGE_API = 'https://fi-api.monotype.com'

/** Algolia proxy used by the MyFonts search page. */
export const SEARCH_API = 'https://search-myfonts-api.monotype.com/v1/myfonts-search?x-algolia-application-id=P11UZVL396'

/** Image host of the font specimens; a path from `image_urls` is appended. */
export const SPECIMEN_BASE = 'https://cdn.myfonts.net/cdn-cgi/image'

/** Public font family page. */
export const FAMILY_PAGE = 'https://www.myfonts.com/collections'

/**
 * The services answer a browser only: without a browser User-Agent the image
 * endpoints reply 403, so the header is part of the contract, not a nicety.
 */
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'

/** Hard ceiling on ids sent to the search index in one filter. */
const MAX_IDS = 100

/** One failed call, with the status the service answered. */
export class WhatTheFontError extends Error {
  /**
   * @param {string} message - what went wrong, readable by a person.
   * @param {string} code - stable machine code (`HTTP_403`, `EMPTY_IMAGE`, ...).
   * @param {{ status?: number, detail?: string }} [meta] - transport details.
   */
  constructor(message, code, meta = {}) {
    super(message)
    this.name = 'WhatTheFontError'
    this.code = code
    this.status = meta.status
    this.detail = meta.detail
  }
}

/** Sleep helper for the single retry the search index occasionally needs. */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * POST JSON and parse JSON, with the browser headers both services expect.
 * @param {string} url - absolute endpoint.
 * @param {unknown} body - JSON-serialisable payload.
 * @param {{ timeoutMs?: number }} [options] - per-call timeout.
 * @returns {Promise<any>} parsed response.
 */
async function postJson(url, body, options = {}) {
  const timeoutMs = options.timeoutMs ?? 60000
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/plain, */*',
        origin: 'https://www.myfonts.com',
        referer: 'https://www.myfonts.com/',
        'user-agent': USER_AGENT,
        'accept-language': 'en-US,en;q=0.9',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError'
    throw new WhatTheFontError(
      timedOut ? `the service did not answer within ${Math.round(timeoutMs / 1000)} s` : `network unavailable: ${String(error?.message ?? error)}`,
      timedOut ? 'TIMEOUT' : 'NETWORK',
      { detail: String(error?.stack ?? error) },
    )
  }

  const text = await response.text()
  let payload
  try {
    payload = text === '' ? {} : JSON.parse(text)
  } catch {
    throw new WhatTheFontError(
      `the service answered with non-JSON (HTTP ${response.status})`,
      'BAD_JSON',
      { status: response.status, detail: text.slice(0, 400) },
    )
  }

  if (!response.ok) {
    const message = typeof payload?.message === 'string' && payload.message !== ''
      ? payload.message
      : text.slice(0, 200)
    throw new WhatTheFontError(
      `HTTP ${response.status}: ${message || 'no description'}`,
      `HTTP_${response.status}`,
      { status: response.status, detail: text.slice(0, 400) },
    )
  }
  return payload
}

/** Normalise one `vertices` pair (top-left, bottom-right) into a box. */
function verticesToBox(vertices) {
  const points = Array.isArray(vertices) ? vertices : []
  const xs = points.map(point => Number(point?.x)).filter(Number.isFinite)
  const ys = points.map(point => Number(point?.y)).filter(Number.isFinite)
  if (xs.length === 0 || ys.length === 0) return null
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(Math.max(...xs) - x),
    height: Math.round(Math.max(...ys) - y),
  }
}

/**
 * Detect the text areas of an image.
 * @param {string} imageBase64 - raw base64 (no `data:` prefix).
 * @returns {Promise<{ regions: Array<{ index: number, text: string, box: object|null }>, md5: string, largestIndex: number, languages: string[] }>}
 */
export async function autocrop(imageBase64) {
  if (typeof imageBase64 !== 'string' || imageBase64 === '') {
    throw new WhatTheFontError('empty image', 'EMPTY_IMAGE')
  }
  let payload
  try {
    payload = await postJson(`${IMAGE_API}/autocrop`, { image: imageBase64 })
  } catch (error) {
    if (error instanceof WhatTheFontError && error.status === 403) {
      throw new WhatTheFontError('WhatTheFont refused the request (403): the service only answers requests shaped like the browser\'s', 'BLOCKED', { status: 403 })
    }
    throw error
  }
  const raw = Array.isArray(payload?.data) ? payload.data : []
  const regions = raw.map((region, index) => ({
    index,
    text: typeof region?.text === 'string' ? region.text : '',
    box: verticesToBox(region?.vertices),
  }))
  const languages = Array.isArray(payload?.detectedLanguages)
    ? payload.detectedLanguages.map(entry => entry?.languageCode).filter(code => typeof code === 'string')
    : []
  const largestIndex = Number.isInteger(payload?.largestVerticesIndex)
    ? payload.largestVerticesIndex
    : regions
      .map(region => ({ index: region.index, area: (region.box?.width ?? 0) * (region.box?.height ?? 0) }))
      .sort((left, right) => right.area - left.area)[0]?.index ?? 0
  return { regions, md5: String(payload?.md5 ?? ''), largestIndex, languages }
}

/**
 * Predict the font of one text region.
 * @param {{ imageBase64: string, md5: string, annotationIndex: number, limit?: number }} input
 * @returns {Promise<Array<{ id: string, confidence: number }>>} ranked style ids.
 */
export async function predict(input) {
  const payload = await postJson(`${IMAGE_API}/v1/prediction`, {
    image: input.imageBase64,
    annotationIndex: String(input.annotationIndex ?? 0),
    md5: input.md5,
    experimentData: {},
    platform: 'Store',
    limit: Math.max(1, Math.min(100, input.limit ?? 100)),
  })
  const list = Array.isArray(payload?.styleIds) ? payload.styleIds : []
  return list
    .map(entry => ({
      id: String(entry?.id ?? ''),
      confidence: Number(entry?.confidence ?? 0),
    }))
    .filter(entry => entry.id !== '' && Number.isFinite(entry.confidence))
}

/**
 * Algolia returns font names with HTML entities left inside highlights
 * ("Avenir&reg Next Cyrillic"); display text must not carry them.
 * @param {unknown} value - raw index string.
 * @returns {string} the same text with entities decoded.
 */
function decodeEntities(value) {
  if (typeof value !== 'string' || value === '') return ''
  return value
    .replace(/&(?:reg|#174|#xAE|#xae);?/gi, '®')
    .replace(/&(?:trade|#8482|#x2122);?/gi, '™')
    .replace(/&(?:copy|#169|#xA9|#xa9);?/gi, '©')
    .replace(/&(?:amp|#38|#x26);?/gi, '&')
    .replace(/&(?:quot|#34|#x22);?/gi, '"')
    .replace(/&(?:apos|#39|#x27);?/gi, "'")
    .replace(/&(?:lt|#60|#x3C);?/gi, '<')
    .replace(/&(?:gt|#62|#x3E);?/gi, '>')
    .replace(/&(?:nbsp|#160|#xA0);?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** True for a decimal identifier (a `pim_style_id`). */
function isNumericId(id) {
  return /^\d+$/.test(id)
}

/** One Algolia filter term for a style id, with its rank as score. */
function filterTerm(id, score) {
  const term = isNumericId(id) ? `font_data.pim_style_id:${id}` : `font_data.visual_hash:"${id}"`
  return `${term}<score=${Math.max(1, score)}>`
}

/** Every identifier a hit can be known by. */
function hitIds(hit) {
  const ids = []
  const pim = hit?.font_data?.pim_style_id
  if (typeof pim === 'number' || typeof pim === 'string') ids.push(String(pim))
  const visual = hit?.font_data?.visual_hash
  if (Array.isArray(visual)) {
    for (const value of visual) if (typeof value === 'string') ids.push(value)
  } else if (typeof visual === 'string') {
    ids.push(visual)
  }
  return ids
}

/** Specimen image URL from a hit, or nothing when MyFonts has no render. */
export function specimenUrl(hit, width = 640, height = 200) {
  const path = Array.isArray(hit?.image_urls) ? hit.image_urls[0] : undefined
  if (typeof path !== 'string' || path === '') return undefined
  return `${SPECIMEN_BASE}/width=${width},height=${height},fit=contain,format=auto/images/pim${path}`
}

/** Cheapest price of a family per currency, if the hit carries one. */
function priceOf(hit) {
  const prices = hit?.prices
  if (prices === null || typeof prices !== 'object') return undefined
  for (const currency of ['EUR', 'USD']) {
    const entry = prices[currency]
    const value = Number(entry?.min_price_num)
    if (Number.isFinite(value) && value > 0) return { amount: value, currency }
  }
  return undefined
}

/**
 * Resolve predicted style ids to font families.
 *
 * All ids go in one filter so the index ranks the response itself; the returned
 * hits are then matched back to the prediction confidences.
 *
 * @param {Array<{ id: string, confidence: number }>} styleIds - prediction output.
 * @returns {Promise<Array<object>>} font cards, richest confidence first.
 */
export async function resolveStyles(styleIds) {
  const ranked = [...styleIds]
    .filter(entry => typeof entry?.id === 'string' && entry.id !== '')
    .sort((left, right) => right.confidence - left.confidence)
    .slice(0, MAX_IDS)
  if (ranked.length === 0) return []

  const confidenceById = new Map(ranked.map((entry, index) => [entry.id, { confidence: entry.confidence, rank: index }]))
  const scored = `(${ranked.map((entry, index) => filterTerm(entry.id, 100 - index)).join(' OR ')})`
  const plain = `(${ranked.map(entry => filterTerm(entry.id, 1).replace(/<score=1>$/, '')).join(' OR ')})`

  const request = filters => ({
    requests: [{
      indexName: 'universal_search_data',
      params: {
        analyticsTags: ['whatthefontMyfonts'],
        analytics: false,
        attributesToHighlight: [],
        distinct: false,
        facets: ['*'],
        filters,
        hitsPerPage: Math.min(100, ranked.length),
        attributesToRetrieve: [
          'name', 'title', 'handle', 'render_text', 'image_urls', 'prices',
          'foundry_handle', 'foundry_id', 'foundry_name', 'foundry_title',
          'family_id', 'has_free', 'font_count', 'public_tags', 'font_data',
        ],
      },
    }],
  })

  let payload = await postJson(SEARCH_API, request(scored), { timeoutMs: 45000 })
  let result = payload?.results?.[0]
  // A filter the index does not understand comes back as zero hits; the plain
  // form drops the score suffixes and is retried once before giving up.
  if ((result?.nbHits ?? 0) === 0) {
    await sleep(120)
    payload = await postJson(SEARCH_API, request(plain), { timeoutMs: 45000 })
    result = payload?.results?.[0]
  }
  const hits = Array.isArray(result?.hits) ? result.hits : []

  const cards = []
  for (const hit of hits) {
    const known = hitIds(hit)
      .map(id => confidenceById.get(id))
      .filter(entry => entry !== undefined)
      .sort((left, right) => right.confidence - left.confidence)[0]
    if (known === undefined) continue
    const handle = typeof hit?.handle === 'string' ? hit.handle : ''
    const style = decodeEntities(
      typeof hit?.font_data?.name === 'string' && hit.font_data.name !== ''
        ? hit.font_data.name
        : hit?.name,
    )
    const family = decodeEntities(hit?.name) || style
    const price = priceOf(hit)
    cards.push({
      family,
      style,
      foundry: decodeEntities(
        typeof hit?.foundry_title === 'string' && hit.foundry_title !== ''
          ? hit.foundry_title
          : hit?.foundry_name,
      ),
      foundryHandle: typeof hit?.foundry_handle === 'string' ? hit.foundry_handle : '',
      handle,
      familyId: Number.isFinite(Number(hit?.family_id)) ? Number(hit.family_id) : undefined,
      specimenPath: Array.isArray(hit?.image_urls) && typeof hit.image_urls[0] === 'string' ? hit.image_urls[0] : undefined,
      confidence: Number(known.confidence.toFixed(4)),
      percent: Math.round(known.confidence * 1000) / 10,
      specimen: specimenUrl(hit),
      page: handle === '' ? undefined : `${FAMILY_PAGE}/${handle}`,
      buy: handle === '' ? undefined : `${FAMILY_PAGE}/${handle}/buy`,
      price,
      hasFree: hit?.has_free === true,
      fontCount: Number.isFinite(Number(hit?.font_count)) ? Number(hit.font_count) : undefined,
      tags: Array.isArray(hit?.public_tags) ? hit.public_tags.slice(0, 6).map(tag => decodeEntities(tag)).filter(Boolean) : [],
    })
  }

  // One card per family: a family page is what a person can actually open, and
  // several styles of the same family would otherwise fill the whole list.
  const byFamily = new Map()
  for (const card of cards) {
    const key = card.handle !== '' ? card.handle : `${card.family}|${card.foundry}`
    const current = byFamily.get(key)
    if (current === undefined || card.confidence > current.confidence) byFamily.set(key, card)
  }
  return [...byFamily.values()].sort((left, right) => right.confidence - left.confidence)
}

/**
 * Full identification run: regions, prediction per region, fonts for all of them.
 *
 * @param {{
 *   imageBase64: string,
 *   regionIndex?: number,
 *   maxRegions?: number,
 *   limit?: number,
 *   minConfidence?: number,
 * }} input
 * @returns {Promise<{ regions: Array<object>, matches: Array<object>, languages: string[], used: number[], timings: object }>}
 */
export async function identify(input) {
  const startedAt = Date.now()
  const crop = await autocrop(input.imageBase64)
  const afterCrop = Date.now()

  const withText = crop.regions.filter(region => region.text.trim() !== '')
  if (withText.length === 0) {
    return { regions: crop.regions, matches: [], languages: crop.languages, used: [], timings: { crop: afterCrop - startedAt, predict: 0, search: 0 } }
  }

  const maxRegions = Math.max(1, Math.min(8, input.maxRegions ?? 3))
  let targets
  if (Number.isInteger(input.regionIndex)) {
    const wanted = crop.regions.find(region => region.index === input.regionIndex)
    targets = wanted === undefined ? [] : [wanted]
    if (targets.length === 0) {
      throw new WhatTheFontError(`no region #${input.regionIndex} in the image (found ${crop.regions.length})`, 'NO_REGION')
    }
  } else {
    targets = [...withText]
      .sort((left, right) => (right.box?.width ?? 0) * (right.box?.height ?? 0) - (left.box?.width ?? 0) * (left.box?.height ?? 0))
      .slice(0, maxRegions)
  }

  const predictionCache = new Map()
  const perRegion = []
  for (const region of targets) {
    const key = region.index
    if (!predictionCache.has(key)) {
      const ids = await predict({ imageBase64: input.imageBase64, md5: crop.md5, annotationIndex: region.index })
      predictionCache.set(key, ids)
    }
    perRegion.push({ region, ids: predictionCache.get(key) })
  }
  const afterPredict = Date.now()

  const union = new Map()
  for (const entry of perRegion) {
    for (const item of entry.ids) {
      const current = union.get(item.id)
      if (current === undefined || item.confidence > current.confidence) union.set(item.id, item)
    }
  }

  const minConfidence = Number.isFinite(input.minConfidence) ? Math.max(0, Math.min(1, input.minConfidence)) : 0
  const cards = (await resolveStyles([...union.values()])).filter(card => card.confidence >= minConfidence)
  const afterSearch = Date.now()

  const limit = Math.max(1, Math.min(20, input.limit ?? 5))
  return {
    regions: crop.regions,
    languages: crop.languages,
    used: targets.map(region => region.index),
    matches: cards.slice(0, limit),
    timings: {
      crop: afterCrop - startedAt,
      predict: afterPredict - afterCrop,
      search: afterSearch - afterPredict,
    },
  }
}

/**
 * Fetch one specimen image through the plugin route (same origin as the GUI).
 * The caller may only name a path, never a host, so this is not an open proxy.
 * @param {string} path - `image_urls` entry, starting with `/`.
 * @param {number} [width] - rendered width in pixels.
 * @returns {Promise<{ body: Buffer, contentType: string }>}
 */
export async function fetchSpecimen(path, width = 640) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('..')) {
    throw new WhatTheFontError('expected a path like /10000/file.png', 'BAD_SPECIMEN_PATH')
  }
  const url = `${SPECIMEN_BASE}/width=${Math.max(80, Math.min(1280, width))},height=auto,fit=contain,format=auto/images/pim${path}`
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'image/*' }, signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new WhatTheFontError(`HTTP ${response.status} for the specimen image`, `HTTP_${response.status}`, { status: response.status })
  const type = response.headers.get('content-type') ?? 'image/png'
  if (!type.startsWith('image/')) throw new WhatTheFontError('the CDN answered with something that is not an image', 'BAD_SPECIMEN')
  return { body: Buffer.from(await response.arrayBuffer()), contentType: type }
}
