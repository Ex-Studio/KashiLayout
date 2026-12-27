import { lastSongPath, rememberSong, showSong } from './render.js'
import { basename, drawTree } from './tree.js'

const byId = id => document.getElementById(id)
const tree = byId('tree')
const dialog = byId('rename')
const browse = byId('browse')
let paths = []
let locks = new Set()
const source = byId('source')
const unlockedOnly = byId('unlockedOnly')
const songLock = byId('songLock')
const status = byId('status')
const warning = byId('warning')
const workspace = document.querySelector('main')
const sidebar = byId('sidebar')
const preview = byId('preview')
const sheet = byId('sheet')
const mirror = byId('sourceMirror')
const highlight = CSS.highlights && new Highlight()
if (highlight) CSS.highlights.set('kashi-selection', highlight)
let current = ''
let original = ''
let revision
let busy = false
let saving
let composing = false
let checking = false

function updateStatus(message) {
  const dirty = source.value !== original
  const locked = locks.has(current)
  const hasSong = current && !current.endsWith('/')
  source.readOnly = busy || !hasSong || locked
  songLock.hidden = !hasSong
  songLock.disabled = busy || composing
  songLock.setAttribute('aria-pressed', String(locked))
  songLock.textContent = locked ? '解锁' : '锁定'
  songLock.title = locked ? '解锁当前歌曲以继续编辑' : '标记为已完成并锁定当前歌曲'
  tree.inert = busy
  unlockedOnly.disabled = busy
  const pending = locked ? '已锁定，解锁后保存' : '待保存'
  status.textContent = message || (saving ? '正在保存' : dirty ? pending : locked ? '已完成' : '')
  status.classList.toggle('dirty', dirty)
}

async function request(path, options) {
  const response = await fetch(path, options)
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data), { status: response.status })
  return data
}

function fileURL(name) {
  return '/files?file=' + encodeURIComponent(name)
}

async function loadFile(name) {
  if (name && !name.endsWith('/')) {
    const data = await request(fileURL(name))
    if (data.locked) locks.add(name)
    else locks.delete(name)
    revision = data.revision
    source.value = data.text
  } else {
    revision = null
    source.value = ''
  }
  current = name
  highlight?.clear()
  rememberSong(current)
  original = source.value
  toggleSidebar(false)
  refreshTree()
  document.querySelector('.canvas').scrollTop = 0
  document.querySelector('.canvas').scrollLeft = 0
  source.scrollTop = 0
  source.scrollLeft = 0
  render(true)
}

async function syncDisk() {
  if (checking || busy || saving || composing || document.hidden) return
  checking = true
  const path = current
  const version = revision
  const list = paths
  try {
    const { paths: latest, locked } = await request('/files?state=1')
    if (busy || saving || paths !== list || current !== path) return
    const locksChanged = locked.length !== locks.size || locked.some(name => !locks.has(name))
    if (locksChanged || latest.length !== list.length || latest.some((name, i) => name !== list[i])) {
      paths = latest
      locks = new Set(locked)
      refreshTree()
      if (locksChanged) updateStatus()
    }
    if (!latest.includes(path)) {
      if (source.value !== original) {
        updateStatus('文件已移走，请先复制当前内容')
      } else {
        const next = latest.find(name => !name.endsWith('/')) || ''
        if (path || next) await openFile(next)
      }
      return
    }
    if (path.endsWith('/')) return
    const data = await request(fileURL(path))
    if (busy || saving || composing || path !== current || revision !== version) return
    if (version === data.revision) return
    if (source.value !== original) {
      updateStatus('文件已在别处修改，请先复制当前内容')
      return
    }
    const { selectionStart, selectionEnd, scrollTop, scrollLeft } = source
    source.value = data.text
    original = source.value
    revision = data.revision
    source.setSelectionRange(selectionStart, selectionEnd)
    source.scrollTop = scrollTop
    source.scrollLeft = scrollLeft
    render()
    updateStatus(locks.has(path) ? '' : '已同步本地修改')
  } catch (error) {
    if (!busy && !saving) updateStatus(error.message)
  } finally {
    checking = false
  }
}

async function withSavedFile(message, operation, unlocking = false) {
  if (busy) return
  busy = true
  updateStatus(message)
  let error
  try {
    if (!unlocking) await flush()
    await operation()
  } catch (err) {
    if (dialog.open) byId('renameError').textContent = err.message
    error = err.message
  } finally {
    busy = false
    updateStatus(error)
  }
}

function openFile(name) {
  if (name === current) return toggleSidebar(false)
  return withSavedFile('正在读取', () => loadFile(name))
}

async function flush() {
  while (saving) await saving
  if (!current || current.endsWith('/') || source.value === original) return
  if (locks.has(current)) throw new Error('歌曲已锁定，请先解锁以保存修改')
  const text = source.value
  const body = JSON.stringify({ text, revision })
  saving = request(fileURL(current), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: new Blob([body]).size < 65536
  }).then(result => {
    original = text
    revision = result.revision
  })
  updateStatus()
  try {
    await saving
  } catch (error) {
    if (error.status === 423) {
      locks.add(current)
      refreshTree()
    }
    throw error
  } finally {
    saving = null
  }
}

async function saveFile() {
  if (busy || composing || saving) return
  try {
    await flush()
    updateStatus()
  } catch (err) {
    updateStatus(err.message)
  }
}

function songPaths() {
  return paths.filter(path => !path.endsWith('/'))
}

function refreshTree() {
  const filtered = unlockedOnly.getAttribute('aria-pressed') === 'true'
  const songs = songPaths().filter(path => !filtered || !locks.has(path))
  const visible = filtered
    ? paths.filter(path => path.endsWith('/') ? songs.some(song => song.startsWith(path)) : !locks.has(path))
    : paths
  byId('songCount').textContent = '共 ' + songs.length + ' 首'
  drawTree(visible, current, locks, openFile, nameDialog, changeLibrary, removeEntry)
}

function toggleSidebar(open) {
  sidebar.classList.toggle('visible', open)
  browse.setAttribute('aria-expanded', String(open))
}

function setupSplitters() {
  const handles = workspace.querySelectorAll('.splitter')
  const desktop = matchMedia('(min-width: 1101px)')
  const minimum = { files: 150, editor: 240, preview: 300 }
  let proportions = {}
  try {
    proportions = JSON.parse(localStorage.getItem('kashi-layout')) || {}
  } catch {
    // Widths can still be adjusted with browser storage disabled.
  }

  function applyWidths() {
    const width = workspace.clientWidth
    if (width <= 800) return
    const mode = desktop.matches ? 'preview' : 'compact-preview'
    const maxFiles = width - minimum.editor - minimum.preview
    if (desktop.matches && Number.isFinite(proportions.files)) {
      const files = Math.max(minimum.files, Math.min(maxFiles, width * proportions.files))
      workspace.style.setProperty('--files-width', files + 'px')
    }
    const files = desktop.matches ? sidebar.getBoundingClientRect().width : 0
    const maxPreview = width - files - minimum.editor
    if (Number.isFinite(proportions[mode])) {
      const value = Math.max(minimum.preview, Math.min(maxPreview, width * proportions[mode]))
      workspace.style.setProperty('--' + mode + '-width', value + 'px')
    }
    handles[0].setAttribute('aria-valuemax', Math.round(maxFiles))
    handles[0].setAttribute('aria-valuenow', Math.round(files))
    handles[1].setAttribute('aria-valuemax', Math.round(maxPreview))
    handles[1].setAttribute('aria-valuenow', Math.round(preview.getBoundingClientRect().width))
  }

  function persist() {
    try {
      localStorage.setItem('kashi-layout', JSON.stringify(proportions))
    } catch {
      // The layout remains active for this session.
    }
  }

  for (const [index, handle] of handles.entries()) {
    const pane = index === 0 ? sidebar : preview
    const direction = index === 0 ? 1 : -1
    handle.setAttribute('aria-valuemin', index === 0 ? minimum.files : minimum.preview)
    let drag
    function resize(pixels) {
      const key = index === 0 ? 'files' : desktop.matches ? 'preview' : 'compact-preview'
      const min = Number(handle.getAttribute('aria-valuemin'))
      const max = Number(handle.getAttribute('aria-valuemax'))
      proportions[key] = Math.max(min, Math.min(max, pixels)) / workspace.clientWidth
      applyWidths()
    }
    handle.onpointerdown = event => {
      if (event.button !== 0) return
      event.preventDefault()
      drag = { x: event.clientX, width: pane.getBoundingClientRect().width }
      handle.setPointerCapture(event.pointerId)
      handle.classList.add('dragging')
      workspace.classList.add('resizing')
    }
    handle.onpointermove = event => {
      if (drag) resize(drag.width + direction * (event.clientX - drag.x))
    }
    handle.onlostpointercapture = () => {
      drag = null
      handle.classList.remove('dragging')
      workspace.classList.remove('resizing')
      persist()
    }
    handle.onkeydown = event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      const step = event.key === 'ArrowRight' ? 10 : -10
      resize(pane.getBoundingClientRect().width + direction * step)
      persist()
    }
  }
  window.addEventListener('resize', applyWidths)
  new ResizeObserver(applyWidths).observe(sidebar)
  applyWidths()
}

setupSplitters()

function nameDialog(path, action = 'rename') {
  const name = byId('name')
  const creating = action !== 'rename'
  const folder = action === 'mkdir' || (action === 'rename' && path.endsWith('/'))
  name.value = creating ? '' : basename(path)
  name.placeholder = folder ? '文件夹名称' : '歌曲名'
  byId('renameTitle').textContent = (creating ? '新建' : '重命名') + (folder ? '文件夹' : '文件')
  byId('renameError').textContent = ''
  dialog.showModal()
  name.focus()
  name.select()
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault()
    const value = name.value.trim()
    const next = creating || folder || value.endsWith('.txt') ? value : value + '.txt'
    changeLibrary({ action, from: path, name: next })
  }
}

function removeEntry(path) {
  const subject = path.endsWith('/') ? '文件夹「' + basename(path) + '」及其全部内容' : '文件「' + basename(path) + '」'
  if (confirm('删除' + subject + '？将移至 kashi/.trash。')) {
    changeLibrary({ action: 'delete', from: path })
  }
}

async function changeLibrary(action) {
  if (busy) return
  const unlocking = action.action === 'lock' && !action.locked && action.from === current
  const submit = dialog.querySelector('[type=submit]')
  submit.disabled = true
  await withSavedFile('正在更新', async () => {
    if (action.action === 'lock' && action.locked) {
      action.revision = action.from === current ? revision : (await request(fileURL(action.from))).revision
    }
    if (action.action === 'delete' && action.from === current) action.revision = revision
    const data = await request('/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action)
    })
    paths = data.paths
    if (data.locked) locks = new Set(data.locked)
    if (action.action === 'delete' && !paths.includes(current)) {
      await loadFile('')
      const next = paths.find(path => !path.endsWith('/'))
      if (next) await loadFile(next)
      return
    }
    if (action.action === 'create') {
      dialog.close()
      await loadFile(data.to)
      return
    }
    if (action.action === 'mkdir') dialog.close()
    if (action.action === 'rename') {
      const { from } = action
      if (current === from || (from.endsWith('/') && current.startsWith(from))) {
        current = data.to + current.slice(from.length)
        rememberSong(current)
        render()
      }
      dialog.close()
    }
    refreshTree()
  }, unlocking)
  submit.disabled = false
  if (action.action === 'create' && !dialog.open && !source.readOnly) source.focus()
}

function syncScroll() {
  mirror.scrollTop = source.scrollTop
  mirror.scrollLeft = source.scrollLeft
}

function textRange(node, start, end) {
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, end)
  return range
}

function mirrorText() {
  if (mirror.textContent !== source.value) mirror.textContent = source.value
  syncScroll()
  return mirror.firstChild
}

function reveal(range, pane) {
  const bounds = pane.getBoundingClientRect()
  const rect = range.getBoundingClientRect()
  const bottom = bounds.bottom - (pane === source ? 0 : 76)
  if (rect.top < bounds.top || rect.bottom > bottom) {
    pane.scrollTop += rect.top - bounds.top - (bottom - bounds.top - rect.height) / 2
  }
  if (rect.left < bounds.left || rect.right > bounds.right) {
    pane.scrollLeft += rect.left - bounds.left - 20
  }
}

function syncPreview() {
  if (!highlight || document.activeElement !== source) return
  highlight.clear()
  const { selectionStart, selectionEnd } = source
  if (selectionStart === selectionEnd) return
  reveal(textRange(mirrorText(), selectionStart, selectionStart + 1), source)
  syncScroll()
  let first
  for (const span of sheet.querySelectorAll('[data-start]')) {
    const offset = Number(span.dataset.start)
    const start = Math.max(0, selectionStart - offset)
    const end = Math.min(span.textContent.length, selectionEnd - offset)
    if (start >= end || !span.getClientRects().length || getComputedStyle(span).visibility === 'hidden') continue
    const range = textRange(span.firstChild, start, end)
    highlight.add(range)
    first ??= range
  }
  if (first) reveal(first, sheet.closest('.canvas'))
}

function syncSource() {
  if (!highlight || document.activeElement === source) return
  highlight.clear()
  const selection = window.getSelection()
  if (selection.isCollapsed || !selection.containsNode(sheet, true)) return
  const selected = selection.getRangeAt(0)
  const offsets = []
  for (const span of sheet.querySelectorAll('[data-start]')) {
    const node = span.firstChild
    if (!node || !selected.intersectsNode(node) || !span.getClientRects().length ||
        getComputedStyle(span).visibility === 'hidden') continue
    const start = selected.startContainer === node ? selected.startOffset : 0
    const end = selected.endContainer === node ? selected.endOffset : node.length
    if (start < end) offsets.push(Number(span.dataset.start) + start, Number(span.dataset.start) + end)
  }
  if (!offsets.length) return
  const text = mirrorText()
  let first
  for (let index = 0; index < offsets.length; index += 2) {
    const range = textRange(text, offsets[index], offsets[index + 1])
    highlight.add(range)
    first ??= range
  }
  reveal(first, source)
  syncScroll()
}

source.addEventListener('scroll', syncScroll)
source.addEventListener('selectionchange', syncPreview)
source.addEventListener('select', syncPreview)
source.addEventListener('focus', syncPreview)
document.addEventListener('selectionchange', syncSource)
new MutationObserver(syncPreview).observe(sheet, { childList: true, subtree: true })

function render(resetView = false) {
  const emptyFolder = current.endsWith('/')
  preview.querySelector('.floating').hidden = emptyFolder
  const warnings = showSong(emptyFolder ? '' : basename(current), source.value, resetView)
  warning.hidden = !warnings.length
  warning.textContent = warnings.join(' · ')
  syncPreview()
}

browse.onclick = () => toggleSidebar(browse.getAttribute('aria-expanded') !== 'true')
unlockedOnly.onclick = () => {
  unlockedOnly.setAttribute('aria-pressed', String(unlockedOnly.getAttribute('aria-pressed') !== 'true'))
  refreshTree()
}
songLock.onclick = () => changeLibrary({ action: 'lock', from: current, locked: !locks.has(current) })
byId('newFolder').onclick = () => nameDialog('', 'mkdir')
byId('cancel').onclick = () => dialog.close()
source.addEventListener('compositionstart', () => {
  composing = true
  updateStatus()
})
source.addEventListener('compositionend', () => {
  composing = false
  updateStatus()
})
source.addEventListener('input', () => {
  render()
  updateStatus()
})
byId('help').onclick = () => byId('guide').showModal()
window.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    saveFile()
  }
})
window.addEventListener('beforeunload', event => {
  if (source.value !== original || saving) {
    saveFile()
    event.preventDefault()
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveFile()
  else syncDisk()
})

try {
  const state = await request('/files?state=1')
  paths = state.paths
  locks = new Set(state.locked)
  const names = songPaths()
  if (names.length) {
    const saved = lastSongPath()
    const fallback = names.find(name => name.endsWith('/Wet-.txt')) || names[0]
    await openFile(names.includes(saved) ? saved : fallback)
  } else {
    refreshTree()
    status.textContent = 'kashi 目录中没有 .txt 文件'
  }
} catch (error) {
  status.textContent = error.message
}
setInterval(() => {
  if (source.value !== original && !locks.has(current)) saveFile()
  else syncDisk()
}, 1000)
