#!/usr/bin/env node
/**
 * Offline smoke test: no network, no DSH, no GUI.
 *
 *   npm test        # this file
 *
 * It checks the parts that can break without anyone noticing: image sniffing
 * and sizing, the workspace store, the specimen guard, source syntax, the
 * packaging files the Loader and the plugin page read, and that no absolute
 * path from a development machine leaked into the sources.
 */
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { MAX_IMAGE_BYTES, loadImage, sniffMime } from '../lib/image.mjs'
import { lastPath, matchLine, readLast, short, storeDir, writeLast } from '../lib/store.mjs'
import { specimenUrl, fetchSpecimen } from '../lib/whatthefont.mjs'

const run = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fixture = join(root, 'test', 'fixtures', 'banner.png')

let passed = 0
let failed = 0
const failures = []

/** One assertion with its label. */
async function check(label, body) {
  try {
    await body()
    passed += 1
    process.stdout.write(`  ok   ${label}\n`)
  } catch (error) {
    failed += 1
    failures.push(`${label}: ${String(error?.message ?? error)}`)
    process.stdout.write(`  FAIL ${label}\n         ${String(error?.message ?? error)}\n`)
  }
}

/** Throwing assertion. */
function assert(condition, message) {
  if (!condition) throw new Error(message)
}

/** Expect `body` to reject; returns the error for further checks. */
async function rejects(label, body) {
  try {
    await body()
  } catch (error) {
    return error
  }
  throw new Error(`${label}: expected a rejection`)
}

/** Every source file of the plugin, tests excluded. */
async function listSources() {
  const output = []
  const walk = async directory => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const path = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'test' || entry.name === 'scripts') continue
        await walk(path)
      } else if (/\.(js|mjs|json|yml|yaml|md|svg)$/.test(entry.name)) {
        output.push(path)
      }
    }
  }
  await walk(root)
  return output
}

process.stdout.write('dsh-myfonts smoke test\n\n')

await check('image sniffing and sizing', async () => {
  const buffer = await readFile(fixture)
  assert(sniffMime(buffer) === 'image/png', `mime ${sniffMime(buffer)}`)
  const loaded = await loadImage(fixture, { baseDir: root })
  assert(loaded.mime === 'image/png', 'mime from loadImage')
  assert(loaded.size?.width === 900 && loaded.size?.height === 260, `size ${JSON.stringify(loaded.size)}`)
  assert(loaded.bytes === buffer.length, 'byte count')
  assert(loaded.base64.length > 1000, 'base64 payload')
  assert(typeof loaded.name === 'string' && loaded.name.endsWith('banner.png'), 'name')
})

await check('loadImage accepts a data: URL and raw base64', async () => {
  const buffer = await readFile(fixture)
  const dataUrl = `data:image/png;base64,${buffer.toString('base64')}`
  const fromData = await loadImage(dataUrl, { baseDir: root })
  assert(fromData.bytes === buffer.length, 'data URL bytes')
  const raw = await loadImage(buffer.toString('base64'), { baseDir: root })
  assert(raw.mime === 'image/png', 'raw base64 mime')
})

await check('loadImage reports missing and non-image input', async () => {
  const missing = await rejects('missing file', () => loadImage('no-such-file.png', { baseDir: root }))
  assert(missing.code === 'IMAGE_MISSING', `code ${missing.code}`)
  const bad = join(tmpdir(), `myfonts-not-an-image-${process.pid}.png`)
  await writeFile(bad, 'this is not a png')
  try {
    const error = await rejects('text file', () => loadImage(bad, { baseDir: root }))
    assert(error.code === 'NOT_IMAGE', `code ${error.code}`)
  } finally {
    await rm(bad, { force: true })
  }
})

await check(`size guard is ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MiB`, async () => {
  assert(MAX_IMAGE_BYTES === 12 * 1024 * 1024, 'MAX_IMAGE_BYTES')
})

await check('workspace store round trip', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'myfonts-store-'))
  try {
    const empty = await readLast(workspace)
    assert(empty === undefined, 'empty workspace has no result')
    const payload = { at: new Date().toISOString(), image: { name: 'banner.png' }, matches: [{ family: 'Abril' }] }
    await writeLast(workspace, payload)
    const back = await readLast(workspace)
    assert(back !== undefined && back.image.name === 'banner.png', 'payload survived')
    assert(lastPath(workspace).endsWith(join('.dsh', 'myfonts', 'last.json')), `path ${lastPath(workspace)}`)
    assert(storeDir(workspace).endsWith(join('.dsh', 'myfonts')), 'store dir')
    const info = await stat(lastPath(workspace))
    assert(info.isFile() && info.size > 0, 'file written')
    assert(short(join(workspace, 'a', 'b.png'), workspace) === join('a', 'b.png'), 'short inside root')
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

await check('match line and specimen URL', async () => {
  const line = matchLine({ family: 'Abril', style: 'Abril Fatface', foundry: 'TypeTogether', percent: 91.2 })
  assert(/Abril/.test(line) && /91/.test(line), `line: ${line}`)
  const url = specimenUrl({ image_urls: ['/10000/abc.png'] }, 400, 160)
  assert(url.includes('/images/pim/10000/abc.png') && url.includes('width=400'), `url: ${url}`)
  assert(specimenUrl({}) === undefined, 'no image_urls means no URL')
})

await check('specimen proxy refuses anything but a path', async () => {
  for (const value of ['https://evil.example/x.png', '//evil.example/x.png', '/a/../../b.png', 'plain.png']) {
    const error = await rejects(value, () => fetchSpecimen(value))
    assert(error.code === 'BAD_SPECIMEN_PATH', `${value} → ${error.code}`)
  }
})

await check('host module exports', async () => {
  const host = await import('../index.js')
  assert(host.name === 'myfonts', `name ${host.name}`)
  assert(Array.isArray(host.inject) && host.inject.includes('webServer') && host.inject.includes('commands'), 'inject')
  assert(typeof host.apply === 'function', 'apply')
  assert(typeof host.createMyFontsTool === 'function', 'createMyFontsTool')
  const hostSource = await readFile(join(root, 'index.js'), 'utf8')
  assert(hostSource.includes("'/api/myfonts/identify'"), 'identify route')
  assert(hostSource.includes("'/api/myfonts/last'"), 'last route')
  assert(hostSource.includes("'/api/myfonts/specimen'"), 'specimen route')
  assert(hostSource.includes('myfonts_identify'), 'tool name')
  assert(hostSource.includes("name: 'font'"), 'command name')
})

await check('client bundle shape', async () => {
  const source = await readFile(join(root, 'client.js'), 'utf8')
  assert(source.includes('window.__ModuleLoader__.load('), 'ModuleLoader entry')
  assert(source.includes("id: 'dsh-myfonts'"), 'module id matches the package')
  assert(source.includes("inject: ['slots', 'sidebarRightTabs', 'sidebarRight']"), 'client inject list')
  assert(source.includes("name: 'sidebar.right.pane.tab'"), 'tab slot')
  assert(source.includes('myfonts-panel'), 'commandUi entry, distinct from the /font host command')
  assert(!/require\(['"](?!react['"])/.test(source), 'only the `react` require is used')
})

await check('sources are syntactically valid ES modules', async () => {
  const files = ['index.js', 'client.js', 'lib/image.mjs', 'lib/store.mjs', 'lib/whatthefont.mjs', 'scripts/live.mjs', 'scripts/smoke.mjs']
  for (const file of files) {
    await run(process.execPath, ['--check', join(root, file)], { cwd: root })
  }
})

await check('manifest, locale, patch and icon are loadable', async () => {
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  assert(manifest.name === 'dsh-myfonts', 'package name')
  assert(manifest.type === 'module', 'type module')
  assert(manifest.dsh?.bundle?.patch === './cordis.patch.yml', 'bundle patch')
  assert(manifest.dsh?.client?.platform === 'web', 'client platform')
  assert(Array.isArray(manifest.dsh.client.inject) && manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar-right'), 'client inject')
  for (const [key, target] of Object.entries(manifest.exports)) {
    const path = typeof target === 'string' ? target : target.import
    assert(typeof path === 'string', `export ${key}`)
    // Wildcard subpath exports (`./locale/*.json`) name a pattern, not a file.
    if (path.includes('*')) {
      const prefix = path.slice(0, path.indexOf('*'))
      const directory = join(root, prefix)
      await stat(directory).catch(() => { throw new Error(`export ${key} → missing ${directory}`) })
      continue
    }
    await stat(join(root, path)).catch(() => { throw new Error(`export ${key} → missing ${path}`) })
  }
  const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
  assert(/id:\s*myfonts/.test(patch), 'patch row id')
  assert(/name:\s*['"]dsh-myfonts['"]/.test(patch), 'patch row name')
  for (const locale of ['en', 'ru', 'zh']) {
    const data = JSON.parse(await readFile(join(root, 'locale', `${locale}.json`), 'utf8'))
    assert(typeof data.meta?.title === 'string' && data.meta.title !== '', `${locale}: meta.title`)
    assert(typeof data.meta?.description === 'string' && data.meta.description.length > 20, `${locale}: meta.description`)
    if (data.meta.detail !== undefined) {
      const path = resolve(root, data.meta.detail)
      await stat(path).catch(() => { throw new Error(`${locale}: meta.detail missing ${data.meta.detail}`) })
    }
  }
  const icon = await readFile(join(root, 'icon.svg'), 'utf8')
  assert(icon.includes('viewBox'), 'icon viewBox')
  assert(!/<script|<foreignObject|<image/.test(icon), 'icon has no script or raster')
  const info = await stat(join(root, 'icon.svg'))
  assert(info.size < 256 * 1024, `icon size ${info.size}`)
})

await check('documentation referenced by the manifest exists', async () => {
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  for (const file of manifest.files) {
    if (!file.startsWith('docs/')) continue
    const path = join(root, file)
    await stat(path).catch(() => { throw new Error(`files entry missing: ${file}`) })
  }
  for (const file of ['README.md', 'README.ru.md', 'README.zh.md', 'CHANGELOG.md', 'SECURITY.md', 'LICENSE', '.gitignore']) {
    await stat(join(root, file)).catch(() => { throw new Error(`missing ${file}`) })
  }
})

await check('no development paths or credentials in the sources', async () => {
  const leaks = ['/Volumes/Work', '/Users/maxisoft', 'ghp_', 'sk-live', 'AKIA']
  for (const file of await listSources()) {
    const text = await readFile(file, 'utf8')
    for (const leak of leaks) {
      assert(!text.includes(leak), `${file.replace(root + '/', '')} contains ${leak}`)
    }
  }
})

process.stdout.write(`\n${passed} passed, ${failed} failed\n`)
if (failed > 0) {
  process.stdout.write(`\n${failures.map(failure => `· ${failure}`).join('\n')}\n`)
  process.exit(1)
}
