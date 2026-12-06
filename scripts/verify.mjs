#!/usr/bin/env node
/**
 * Publishing checklist: `npm run verify`.
 *
 * The smoke test proves the code runs; this one proves the repository can be
 * published — manifest metadata, the three locales, the docs the plugin page
 * links to, the workflow, and no leftover placeholders. It never touches the
 * network.
 */
import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const README_LANGS = [
  { file: 'README.md', headings: ['## Install', '## Use', '## Security', '## License'] },
  { file: 'README.ru.md', headings: ['## Установка', '## Использование', '## Безопасность', '## Лицензия'] },
  { file: 'README.zh.md', headings: ['## 安装', '## 使用', '## 安全', '## 许可证'] },
]

let errors = 0
let checks = 0

/** One requirement. */
function require_(condition, message) {
  checks += 1
  if (!condition) {
    errors += 1
    process.stdout.write(`  FAIL ${message}\n`)
  }
}

/** Read a file, reporting it as a failed requirement when absent. */
async function text(relativePath) {
  try {
    return await readFile(join(root, relativePath), 'utf8')
  } catch {
    return undefined
  }
}

process.stdout.write('dsh-myfonts publish check\n\n')

const manifest = JSON.parse(await text('package.json'))

// --- manifest -------------------------------------------------------------
require_(manifest.name === 'dsh-myfonts', 'package name is dsh-myfonts')
require_(/^\d+\.\d+\.\d+$/.test(manifest.version), `version is semver: ${manifest.version}`)
require_(manifest.description?.length > 40, 'description is a sentence')
require_(manifest.license === 'MIT', 'license is MIT')
require_((typeof manifest.author === 'string' ? manifest.author : manifest.author?.name) === 'maxisoft-git', 'author is maxisoft-git')
require_(manifest.repository?.url?.includes('github.com/maxisoft-git/dsh-myfonts'), 'repository URL')
require_(typeof manifest.homepage === 'string' && manifest.homepage.startsWith('https://'), 'homepage')
require_(Array.isArray(manifest.keywords) && manifest.keywords.includes('dsh-plugin'), 'keywords include dsh-plugin')
require_(manifest.engines?.node !== undefined, 'engines.node')
require_(manifest.engines?.dsh !== undefined, 'engines.dsh')
require_(manifest.publishConfig?.access === 'public', 'publishConfig.access public')
require_(Array.isArray(manifest.files) && manifest.files.length > 0, 'files list')
require_(Array.isArray(manifest.files) && !manifest.files.includes('test'), 'test not published')
require_(manifest.scripts?.test !== undefined && manifest.scripts?.verify !== undefined, 'test and verify scripts')

// --- the files the manifest promises --------------------------------------
for (const entry of manifest.files ?? []) {
  // `locale/*.json` and `docs` style entries name a pattern or a directory.
  const target = entry.includes('*') ? entry.slice(0, entry.indexOf('*')) : entry
  const info = await stat(join(root, target)).catch(() => undefined)
  require_(info !== undefined, `files entry exists: ${entry}`)
}

// --- locales --------------------------------------------------------------
const locales = {}
for (const language of ['en', 'ru', 'zh']) {
  const raw = await text(`locale/${language}.json`)
  require_(raw !== undefined, `locale/${language}.json exists`)
  if (raw === undefined) continue
  try {
    locales[language] = JSON.parse(raw)
  } catch (error) {
    require_(false, `locale/${language}.json parses: ${String(error.message)}`)
  }
}
const keysOf = value => {
  const output = []
  const walk = (node, prefix) => {
    for (const [key, child] of Object.entries(node)) {
      const path = prefix === '' ? key : `${prefix}.${key}`
      output.push(path)
      if (child !== null && typeof child === 'object' && !Array.isArray(child)) walk(child, path)
    }
  }
  walk(value, '')
  return output.sort()
}
if (locales.en !== undefined) {
  const reference = keysOf(locales.en)
  for (const language of ['ru', 'zh']) {
    if (locales[language] === undefined) continue
    const keys = keysOf(locales[language])
    const missing = reference.filter(key => !keys.includes(key))
    const extra = keys.filter(key => !reference.includes(key))
    require_(missing.length === 0, `locale/${language}.json has every key (missing: ${missing.join(', ') || 'none'})`)
    require_(extra.length === 0, `locale/${language}.json has no extra key (extra: ${extra.join(', ') || 'none'})`)
  }
  require_(locales.en.meta?.detail?.endsWith('DETAIL.md'), 'en meta.detail points at docs/DETAIL.md')
}

// --- documentation --------------------------------------------------------
for (const { file, headings } of README_LANGS) {
  const body = await text(file)
  require_(body !== undefined, `${file} exists`)
  if (body === undefined) continue
  require_(body.length > 1200, `${file} is not a stub (${body.length} chars)`)
  for (const heading of headings) {
    require_(body.includes(heading), `${file} has "${heading}"`)
  }
  require_(body.includes('myfonts_identify'), `${file} names the tool`)
  require_(body.includes('/font'), `${file} names the command`)
}
for (const file of ['docs/DETAIL.md', 'docs/DETAIL.ru.md', 'docs/DETAIL.zh.md']) {
  const body = await text(file)
  require_(body !== undefined && body.length > 800, `${file} exists and explains the scoring`)
}

const changelog = await text('CHANGELOG.md')
require_(changelog !== undefined && /^## \[0\.1\.0\]/m.test(changelog), 'CHANGELOG has the 0.1.0 entry')
const license = await text('LICENSE')
require_(license !== undefined && license.includes('MIT License') && license.includes('maxisoft-git'), 'LICENSE is MIT, 2026')
const security = await text('SECURITY.md')
require_(security !== undefined && security.length > 400, 'SECURITY.md explains the network and data')
const audit = await text('SECURITY-AUDIT.md')
require_(audit !== undefined && audit.length > 400, 'SECURITY-AUDIT.md records what was checked')

// --- repository plumbing --------------------------------------------------
const ignore = await text('.gitignore')
require_(ignore !== undefined && ignore.includes('node_modules'), '.gitignore ignores node_modules')
require_(ignore !== undefined && ignore.includes('.dsh/'), '.gitignore ignores the workspace store')
const workflow = await text('.github/workflows/verify.yml')
require_(workflow !== undefined && workflow.includes('npm test'), 'CI runs npm test')
const patch = await text('cordis.patch.yml')
require_(patch !== undefined && /id:\s*myfonts/.test(patch), 'cordis.patch.yml inserts the myfonts row')

// --- no placeholders left -------------------------------------------------
// `scripts/verify.mjs` names the markers it forbids, so it is not scanned.
const sources = ['index.js', 'client.js', 'lib/image.mjs', 'lib/store.mjs', 'lib/whatthefont.mjs', 'scripts/smoke.mjs', 'scripts/live.mjs']
for (const file of sources) {
  const body = await text(file)
  require_(body !== undefined, `${file} exists`)
  if (body === undefined) continue
  for (const marker of ['TODO', 'FIXME', 'XXX', 'CHANGEME']) {
    require_(!body.includes(marker), `${file} has no ${marker}`)
  }
}

// --- declared files match the tree ---------------------------------------
const entries = new Set(await readdir(root))
for (const file of ['index.js', 'client.js', 'package.json', 'cordis.patch.yml', 'icon.svg', 'lib', 'locale', 'docs', 'scripts']) {
  require_(entries.has(file), `repository has ${file}`)
}

process.stdout.write(`\n${checks - errors}/${checks} checks passed\n`)
if (errors > 0) {
  process.stdout.write(`${errors} requirement(s) failed\n`)
  process.exit(1)
}
process.stdout.write('publish check passed\n')
