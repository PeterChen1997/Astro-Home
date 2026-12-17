// 发布计划：和 bucket 里上次发布的文件清单比对，只列出内容变了的文件。
// 读不到上次的清单（首次、或 DEPLOY_FULL=1）时退回全量：列出全部文件，由 qupload2 逐个比对。
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [qshell, listDir] = process.argv.slice(2)
if (!qshell || !listDir) throw new Error('Usage: deploy-plan.mjs <qshell> <list-dir>')

const bucket = 'peter-blog'
const domain = 'https://blog.peterchen97.cn'
const manifestKey = '_deploy/manifest.json'

// qshell dircache 的输出：每行「key \t size \t mtime」
const entries = (await readFile(join(listDir, 'all'), 'utf8'))
  .split('\n')
  .filter(Boolean)
  .map((line) => ({ line, key: line.split('\t').at(0) ?? '' }))

const files = {}
for (const { key } of entries) {
  files[key] = createHash('sha1').update(await readFile(join('dist', key))).digest('hex')
}

const isFileMap = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value) &&
  Object.values(value).every((hash) => typeof hash === 'string')

async function remoteFiles() {
  if (process.env.DEPLOY_FULL === '1') return null
  const out = join(listDir, 'remote-manifest.json')
  try {
    execFileSync(qshell, ['get', bucket, manifestKey, '-o', out], { stdio: 'ignore', timeout: 30000 })
    const parsed = JSON.parse(await readFile(out, 'utf8'))
    return typeof parsed === 'object' && parsed !== null && 'files' in parsed && isFileMap(parsed.files)
      ? parsed.files
      : null
  } catch {
    return null
  }
}

const remote = await remoteFiles()
const changed = entries.filter(({ key }) => remote === null || remote[key] !== files[key])
const html = changed.filter(({ key }) => key.endsWith('.html'))
const assets = changed.filter(({ key }) => !key.endsWith('.html'))

const refresh = []
for (const { key } of html) {
  const encodedPath = key.split('/').map(encodeURIComponent).join('/')
  refresh.push(`${domain}/${encodedPath}`)
  if (key === 'index.html' || key.endsWith('/index.html')) {
    refresh.push(`${domain}/${encodedPath.slice(0, -'index.html'.length)}`)
  }
}

const lines = (list) => list.map((item) => `${item}\n`).join('')
await writeFile(join(listDir, 'assets'), lines(assets.map(({ line }) => line)))
await writeFile(join(listDir, 'html'), lines(html.map(({ line }) => line)))
await writeFile(join(listDir, 'asset-keys'), lines(assets.map(({ key }) => key)))
await writeFile(join(listDir, 'html-keys'), lines(html.map(({ key }) => key)))
await writeFile(join(listDir, 'refresh'), lines(refresh))
await writeFile(join(listDir, 'manifest.json'), JSON.stringify({ files }))

console.log(
  remote === null
    ? `未读到上次发布清单，按全量比对：共 ${entries.length} 个文件`
    : `增量发布：共 ${entries.length} 个文件，变化 ${changed.length} 个（资源 ${assets.length}，HTML ${html.length}）`
)
