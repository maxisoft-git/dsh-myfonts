/**
 * The last identification of one workspace, kept on disk so the right-sidebar
 * tab and a fresh session can show it without repeating the network calls.
 *
 * File: `<workspace>/.dsh/myfonts/last.json`.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

/** Directory holding the plugin's state for one workspace. */
export function storeDir(dir) {
  return join(dir, '.dsh', 'myfonts')
}

/** Path of the stored result. */
export function lastPath(dir) {
  return join(storeDir(dir), 'last.json')
}

/** Create the store directory when missing. */
export async function ensureStore(dir) {
  await mkdir(storeDir(dir), { recursive: true })
}

/** Read the stored result, or `undefined` when there is none. */
export async function readLast(dir) {
  try {
    const raw = await readFile(lastPath(dir), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

/** Replace the stored result. */
export async function writeLast(dir, payload) {
  await ensureStore(dir)
  await writeFile(lastPath(dir), `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

/**
 * A path as short as it can be without becoming ambiguous: relative to the
 * workspace when inside it, otherwise the absolute path.
 */
export function short(value, root) {
  if (typeof value !== 'string' || value === '') return '—'
  if (root === undefined) return value
  const rel = relative(root, value)
  return rel === '' || rel.startsWith('..') ? value : rel
}

/**
 * One-line description of a match for chat output.
 * @param {object} match - card from `identify`.
 * @returns {string} e.g. `Abril Fatface — TypeTogether — 97 %`.
 */
export function matchLine(match) {
  const parts = [match.family]
  if (match.style !== undefined && match.style !== '' && match.style !== match.family) parts.push(match.style)
  if (match.foundry !== undefined && match.foundry !== '') parts.push(match.foundry)
  const confidence = Number(match.percent)
  return `${parts.join(' · ')} — ${Number.isFinite(confidence) ? confidence : '?'} %`
}
