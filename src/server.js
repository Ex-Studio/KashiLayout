import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import {
  library, renameEntry, reorder, replaceFile, root, createEntry, deleteEntry, readLocks, setLock
} from './library.js'

const preview = process.argv.includes('--preview')
const assetRoot = new URL(preview ? '../dist/' : './', import.meta.url)
const port = Number(process.env.PORT || (preview ? 4174 : 4173))
// Only the read-only preview can listen on a Wi-Fi address.
const host = preview && process.argv.find(arg => arg.startsWith('--host='))?.slice(7) || '127.0.0.1'
const origin = `http://${host}:${port}`
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/lyrics.js', ['lyrics.js', 'text/javascript']],
  ['/render.js', ['render.js', 'text/javascript']],
  ['/assets/kashi.png', ['assets/kashi.png', 'image/png']],
  ['/assets/UDDigiKyokashoN-B.woff2', ['assets/UDDigiKyokashoN-B.woff2', 'font/woff2']]
])
if (preview) {
  assets.set('/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json'])
  assets.set('/assets/kashi-512.png', ['assets/kashi-512.png', 'image/png'])
  assets.set('/reader.js', ['reader.js', 'text/javascript'])
  assets.set('/songs.json', ['songs.json', 'application/json'])
} else {
  assets.set('/editor.js', ['editor.js', 'text/javascript'])
  assets.set('/tree.js', ['tree.js', 'text/javascript'])
}

async function load(path) {
  const text = await readFile(path, 'utf8')
  const revision = createHash('sha256').update(text).digest('hex')
  return { text, revision }
}

async function readBody(request) {
  let body = ''
  request.setEncoding('utf8')
  for await (const chunk of request) {
    body += chunk
    if (body.length > 2_000_000) throw new Error('文件过大')
  }
  return JSON.parse(body)
}

// Queue reads and mutations together so a rename cannot interrupt a save.
let pending = Promise.resolve()
async function handle(method, query, body, respond) {
  const paths = await library()
  const file = query.get('file')
  if (method === 'GET' && !file && !query.has('state')) return respond(200, paths)
  const locks = await readLocks(paths)
  if (method === 'GET' && !file) return respond(200, { paths, locked: [...locks] })
  if (method === 'POST') {
    const { action, from, before, name } = body
    if (action === 'lock') {
      if (!paths.includes(from) || from.endsWith('/')) return respond(404, '未找到歌词文件')
      if (typeof body.locked !== 'boolean') return respond(400, '锁定状态错误')
      if (body.locked && (await load(join(root, from))).revision !== body.revision) {
        return respond(409, '文件已在别处修改，请重新载入后再锁定')
      }
      await setLock(locks, from, body.locked)
      return respond(200, { paths, locked: [...locks] })
    }
    if (action === 'rename' || action === 'delete') {
      if (locks.has(from)) return respond(423, '歌曲已锁定，请先解锁')
      if (from?.endsWith('/') && [...locks].some(path => path.startsWith(from))) {
        return respond(423, '文件夹中有已锁定的歌曲，请先解锁')
      }
    }
    if (action === 'rename') return respond(200, await renameEntry(paths, from, name))
    if (action === 'reorder') return respond(200, { paths: await reorder(paths, from, before) })
    if (action === 'mkdir' || action === 'create') {
      return respond(200, await createEntry(paths, from, name, action === 'mkdir'))
    }
    if (action === 'delete') {
      if (!paths.includes(from)) return respond(404, '未找到文件或文件夹')
      if (body.revision && (await load(join(root, from))).revision !== body.revision) {
        return respond(409, '文件已在别处修改，请重新载入')
      }
      return respond(200, await deleteEntry(paths, from))
    }
    return respond(400, '未知操作')
  }
  if (!paths.includes(file) || file.endsWith('/')) return respond(404, '未找到歌词文件')
  const path = join(root, file)
  if (method === 'GET') return respond(200, { ...await load(path), locked: locks.has(file) })
  if (method !== 'PUT') return respond(405, '请求方式无效')
  if (locks.has(file)) return respond(423, '歌曲已锁定，请先解锁')
  if (typeof body.text !== 'string') return respond(400, '歌词格式错误')
  if ((await load(path)).revision !== body.revision) {
    return respond(409, '文件已在别处修改。请先复制当前内容，再重新载入。')
  }
  await replaceFile(path, body.text)
  respond(200, await load(path))
}

createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  const respond = (status, data) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(data))
  }
  try {
    if (request.headers.host !== `${host}:${port}`) return respond(403, '请使用本机地址')
    const url = new URL(request.url, origin)
    if (request.method === 'GET' && assets.has(url.pathname)) {
      const [name, type] = assets.get(url.pathname)
      const data = await readFile(new URL(name, assetRoot))
      response.writeHead(200, { 'Content-Type': type })
      return response.end(data)
    }
    if (preview || url.pathname !== '/files') return respond(404, '未找到')
    let body
    if (request.method !== 'GET') {
      if (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json') {
        return respond(403, '请求来源无效')
      }
      body = await readBody(request)
    }
    const task = pending.then(() => handle(request.method, url.searchParams, body, respond))
    pending = task.catch(() => {})
    await task
  } catch (error) {
    respond(400, error.message)
  }
}).listen(port, host, () => console.log('KASHI  ' + origin))
