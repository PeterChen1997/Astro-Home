import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'

// 用法：qiniu-cache.mjs <qshell> assets|html <key-list>，只处理清单里的 key（deploy-plan.mjs 生成）
const [qshell, mode, keyFile] = process.argv.slice(2)
const bucket = 'peter-blog'
const contentType = 'application/x-www-form-urlencoded'

const encode = (value) => Buffer.from(value).toString('base64').replaceAll('+', '-').replaceAll('/', '_')

async function setCacheControl(key, cacheControl) {
  const url = `https://rs.qiniuapi.com/chgm/${encode(`${bucket}:${key}`)}/cacheControl/${encode(cacheControl)}`
  let authorization
  try {
    authorization = execFileSync(
      qshell, ['token', 'qiniu', url, '-m', 'POST', '-t', contentType, '-b', ''],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 }
    ).trim()
  } catch {
    throw new Error(`Could not sign cache update for ${key}`)
  }
  if (!/^Qiniu [\w-]+:[\w=-]+$/.test(authorization)) {
    throw new Error(`Invalid Qiniu authorization for ${key}`)
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: authorization, 'Content-Type': contentType },
    redirect: 'error',
    signal: AbortSignal.timeout(15000)
  })
  if (!response.ok) {
    throw new Error(`Cache update for ${key} failed (HTTP ${response.status})`)
  }
}

// 一次并发 8 个，避免逐个串行调接口
async function setAll(keys, cacheControl) {
  for (let i = 0; i < keys.length; i += 8) {
    await Promise.all(keys.slice(i, i + 8).map((key) => setCacheControl(key, cacheControl)))
  }
}

if (!keyFile || !['assets', 'html'].includes(mode)) {
  throw new Error('Use assets or html with a key-list path')
}
const keys = (await readFile(keyFile, 'utf8')).split('\n').filter(Boolean)

if (mode === 'assets') {
  const hashed = keys.filter((key) => /^_astro\/.+\.[a-f0-9]{8}\.(js|css)$/.test(key))
  await setAll(hashed, 'public, max-age=31536000, immutable')
} else {
  await setAll(keys, 'no-cache')
}
