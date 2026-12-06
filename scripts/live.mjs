#!/usr/bin/env node
/**
 * Live check: one real identification through WhatTheFont, no chat and no GUI.
 *
 *   node scripts/live.mjs                          # test/fixtures/banner.png
 *   node scripts/live.mjs path/to/logo.png         # any PNG, JPEG, GIF, WebP, BMP
 *   node scripts/live.mjs logo.png --region 1 --limit 10 --min 0.5
 *   node scripts/live.mjs logo.png --json          # full payload as JSON
 *
 * Exit codes: 0 when the service answered with at least one font, 1 when it
 * answered with none, 2 when the request itself failed. `npm test` stays fully
 * offline; this script is what `npm run test:live` runs, because it needs the
 * network and goes to Monotype.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { loadImage } from '../lib/image.mjs'
import { identify } from '../lib/whatthefont.mjs'

/** Read `--flag value` and boolean `--flag` pairs. */
function parseArgs(argv) {
  const options = { json: false, min: 0 }
  const rest = []
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--json') options.json = true
    else if (token === '--region' || token === '--limit' || token === '--max-regions' || token === '--min') {
      const value = Number(argv[index + 1])
      index += 1
      if (!Number.isFinite(value)) throw new Error(`${token}: needs a number`)
      options[token.slice(2).replace(/-([a-z])/g, (_m, letter) => letter.toUpperCase())] = value
    } else if (token.startsWith('--')) {
      throw new Error(`unknown flag: ${token}`)
    } else {
      rest.push(token)
    }
  }
  return { options, image: rest[0] }
}

const { options, image } = parseArgs(process.argv.slice(2))
const target = resolve(image ?? 'test/fixtures/banner.png')

try {
  const buffer = await readFile(target)
  const loaded = await loadImage(target, { baseDir: process.cwd(), maxBytes: 12 * 1024 * 1024 })
  const startedAt = Date.now()
  const result = await identify({
    imageBase64: loaded.base64,
    regionIndex: Number.isInteger(options.region) ? options.region : undefined,
    maxRegions: Number.isInteger(options.maxRegions) ? options.maxRegions : 3,
    limit: Number.isInteger(options.limit) ? options.limit : 5,
    minConfidence: Number.isFinite(options.min) ? options.min : 0,
  })
  const elapsed = Date.now() - startedAt

  if (options.json) {
    console.log(JSON.stringify({ target, bytes: buffer.length, elapsed, ...result }, null, 2))
  } else {
    console.log(`image   ${target} (${loaded.mime}, ${buffer.length} bytes${loaded.size ? `, ${loaded.size.width}×${loaded.size.height}` : ''})`)
    console.log(`regions ${result.regions.length}${result.regions.length > 0 ? `: ${result.regions.map(region => `#${region.index} «${region.text}»`).join(', ')}` : ''}`)
    console.log(`language ${result.languages.length > 0 ? result.languages.join(', ') : '—'}`)
    console.log(`timing  ${elapsed} ms (crop ${result.timings.crop}, predict ${result.timings.predict}, search ${result.timings.search})`)
    if (result.matches.length === 0) {
      console.log('\nno font matches')
      process.exit(result.regions.length === 0 ? 1 : 1)
    }
    console.log('')
    result.matches.forEach((match, index) => {
      console.log(`${String(index + 1).padStart(2)}. ${String(match.percent).padStart(5)} %  ${match.family} — ${match.style} (${match.foundry})`)
      if (match.page !== undefined) console.log(`          ${match.page}`)
    })
  }
  process.exit(result.matches.length > 0 ? 0 : 1)
} catch (error) {
  console.error(`live: ${String(error?.message ?? error)}`)
  process.exit(2)
}
