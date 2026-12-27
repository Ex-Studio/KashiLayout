import { readdir, readFile, writeFile, rename, unlink, lstat, mkdir, mkdtemp } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join } from 'node:path'

export const root = fileURLToPath(new URL('../kashi/', import.meta.url))
const orderFile = join(root, '.order.json')
const lockFile = join(root, '.locks.json')

export async function replaceFile(path, content) {
  const temp = path + '.' + randomUUID() + '.tmp'
  await writeFile(temp, content, { flag: 'wx' })
  try {
    await rename(temp, path)
  } finally {
    await unlink(temp).catch(() => {})
  }
}

export async function library() {
  let order = []
  try {
    order = JSON.parse(await readFile(orderFile, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const rank = new Map(order.map((path, index) => [path, index]))
  const paths = []
  async function visit(parent) {
    const entries = await readdir(join(root, parent), { withFileTypes: true })
    const names = entries.filter(entry => !entry.name.startsWith('.') &&
      (entry.isDirectory() || (entry.isFile() && entry.name.endsWith('.txt'))))
      .map(entry => parent + entry.name + (entry.isDirectory() ? '/' : ''))
    names.sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity)
      || a.localeCompare(b, 'ja', { numeric: true }))
    for (const path of names) {
      paths.push(path)
      if (path.endsWith('/')) await visit(path)
    }
  }
  await visit('')
  return paths
}

export async function readLocks(paths) {
  let saved
  try {
    saved = JSON.parse(await readFile(lockFile, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return new Set()
    throw error
  }
  if (!Array.isArray(saved) || saved.some(path => typeof path !== 'string')) {
    throw new Error('锁定记录格式错误')
  }
  return new Set(saved.filter(path => paths.includes(path) && !path.endsWith('/')))
}

export async function setLock(locks, path, locked) {
  if (locked === locks.has(path)) return
  if (locked) locks.add(path)
  else locks.delete(path)
  await replaceFile(lockFile, JSON.stringify([...locks], null, 2) + '\n')
}

async function writeOrder(paths) {
  await replaceFile(orderFile, JSON.stringify(paths, null, 2) + '\n')
}

export async function reorder(paths, from, before) {
  if (!paths.includes(from) || (before !== null && (!paths.includes(before) || dirname(from) !== dirname(before)))) {
    throw new Error('只能在同一目录内排序')
  }
  if (from === before) return paths
  const siblings = paths.filter(path => dirname(path) === dirname(from) && path !== from)
  siblings.splice(before === null ? siblings.length : siblings.indexOf(before), 0, from)
  const reordered = paths.map(path => dirname(path) === dirname(from) ? siblings.shift() : path)
  await writeOrder(reordered)
  return library()
}

function validateName(name) {
  const next = name.trim()
  if (!next || next.startsWith('.') || /[\\/\x00-\x1f]/.test(next)) {
    throw new Error('名称不能为空、以点开头或包含路径分隔符')
  }
  return next
}

export async function createEntry(paths, parent, name, folder) {
  if (parent !== '' && (!paths.includes(parent) || !parent.endsWith('/'))) {
    throw new Error('找不到上级文件夹')
  }
  const base = validateName(name)
  const to = parent + (folder ? base + '/' : base.endsWith('.txt') ? base : base + '.txt')
  const path = join(root, to)
  try {
    if (folder) await mkdir(path)
    else await writeFile(path, '', { flag: 'wx' })
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('同名文件或文件夹已存在')
    throw error
  }
  return { paths: await library(), to }
}

export async function deleteEntry(paths, from) {
  if (!paths.includes(from)) throw new Error('找不到文件或文件夹')
  const trash = join(root, '.trash')
  await mkdir(trash, { recursive: true })
  const target = join(await mkdtemp(join(trash, 'song-')), basename(from))
  const original = join(root, from)
  const updated = paths.filter(path => path !== from && !(from.endsWith('/') && path.startsWith(from)))
  await moveEntry(original, target, updated)
  return { paths: updated }
}

async function moveEntry(original, target, updated) {
  await rename(original, target)
  try {
    await writeOrder(updated)
  } catch (error) {
    await rename(target, original)
    throw error
  }
}

export async function renameEntry(paths, from, name) {
  if (!paths.includes(from)) throw new Error('文件或文件夹已移动，请刷新')
  const folder = from.endsWith('/')
  const next = validateName(name)
  if (!folder && !next.endsWith('.txt')) throw new Error('请保留 .txt 扩展名')
  const to = from.slice(0, from.length - basename(from).length - Number(folder)) + next + (folder ? '/' : '')
  if (from === to) return { paths, to }
  const target = join(root, to)
  const existing = await lstat(target).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (existing) throw new Error('同名文件或文件夹已存在')
  const original = join(root, from)
  const updated = paths.map(path => path === from || (folder && path.startsWith(from))
    ? to + path.slice(from.length) : path)
  await moveEntry(original, target, updated)
  return { paths: updated, to }
}
