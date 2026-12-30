import { circledNumber, parseLyrics } from './lyrics.js'

const byId = id => document.getElementById(id)
const sheet = byId('sheet')
const canvas = document.querySelector('.canvas')
// Edge on Android can draw native scroll indicators even with scrollbar-width: none.
canvas.classList.toggle('hide-scrollbars', /\bEdgA\//.test(navigator.userAgent))
const controls = document.createElement('div')
controls.className = 'controls'
controls.innerHTML = `
  <button class="expand" id="expandReferences" aria-pressed="false" aria-label="展开所有编号段" title="展开所有编号段">①</button>
  <button class="expand" id="expandRepeats" aria-pressed="false" aria-label="展开所有重复段" title="展开所有重复段">x9</button>
  <button id="selectText" aria-label="选择文字" aria-pressed="false" title="选择文字"></button>
  <button id="fitPage" aria-label="适配整页" title="适配整页"></button>
  <button id="toggleNotes" aria-label="笔记" title="笔记" aria-controls="notes" aria-expanded="false" hidden></button>
  <button id="rotate" aria-label="横屏" aria-pressed="false" title="横屏"></button>
  <button id="fullscreen" aria-label="全屏" aria-pressed="false" title="全屏" hidden></button>
  <button id="theme" aria-label="黑夜模式" aria-pressed="false"></button>`
const floating = document.querySelector('.floating')
const notes = document.createElement('ul')
notes.id = 'notes'
notes.hidden = true
notes.setAttribute('aria-label', '笔记')
floating.append(controls, notes)
const toggleNotes = byId('toggleNotes')
const theme = byId('theme')

function setNotesOpen(open) {
  notes.hidden = !open
  toggleNotes.setAttribute('aria-expanded', String(open))
  if (open) notes.scrollTop = 0
}

toggleNotes.onclick = () => setNotesOpen(notes.hidden)
document.addEventListener('pointerdown', event => {
  if (!notes.hidden && !notes.contains(event.target) && event.target !== toggleNotes) setNotesOpen(false)
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !notes.hidden) setNotesOpen(false)
})

function setNightMode(night) {
  document.documentElement.classList.toggle('night', night)
  theme.setAttribute('aria-pressed', String(night))
  theme.title = night ? '切换到白天模式' : '切换到黑夜模式'
}

const systemTheme = matchMedia('(prefers-color-scheme: dark)')
let themeChoice
try {
  themeChoice = localStorage.getItem('kashi-theme')
} catch {
  // Follow the system when storage is unavailable.
}
function applyTheme() {
  setNightMode(themeChoice ? themeChoice === 'night' : systemTheme.matches)
}
applyTheme()
systemTheme.addEventListener('change', applyTheme)
theme.onclick = () => {
  themeChoice = document.documentElement.classList.contains('night') ? 'day' : 'night'
  applyTheme()
  try {
    localStorage.setItem('kashi-theme', themeChoice)
  } catch {
    // The switch also works when browser storage is disabled.
  }
}
const expandReferences = byId('expandReferences')
const expandRepeats = byId('expandRepeats')
const opened = new Set()
let song

export function lastSongPath() {
  try {
    return sessionStorage.getItem('kashi-song') || ''
  } catch {
    return ''
  }
}

export function rememberSong(path) {
  try {
    sessionStorage.setItem('kashi-song', path)
  } catch {
    // Browsers can disable storage in private browsing.
  }
}

export function showSong(title, text, resetView = true) {
  if (resetView) adjusted = false
  document.title = title || 'KashiLayout'
  song = parseLyrics(text)
  toggleNotes.hidden = !song.notes.length
  if (resetView || toggleNotes.hidden) setNotesOpen(false)
  notes.replaceChildren(...song.notes.map(text => {
    const item = document.createElement('li')
    item.textContent = text
    return item
  }))
  expandReferences.hidden = !song.rows.some(row =>
    row.some(cell => song.definitions.has(cell.ref)))
  expandRepeats.hidden = !song.rows.some(row =>
    row.some(cell => cell.repeat))
  opened.clear()
  render()
  return song.warnings
}

function marker(value, clickable = false) {
  const element = document.createElement(clickable ? 'button' : 'span')
  element.className = value.startsWith('x') ? 'repeat' : 'badge'
  element.textContent = value.startsWith('x') ? value : circledNumber(value)
  return element
}

function toggle(button, key, update) {
  const initial = opened.has(key)
  button.setAttribute('aria-expanded', String(initial))
  update(initial)
  button.onclick = () => {
    const open = button.getAttribute('aria-expanded') !== 'true'
    if (open) opened.add(key)
    else opened.delete(key)
    button.setAttribute('aria-expanded', String(open))
    update(open)
    button.focus({ preventScroll: true })
  }
}

function lyricText(start, text) {
  const span = document.createElement('span')
  span.dataset.start = start
  span.textContent = text
  return span
}

function appendBlock(parent, block, seen = new Set()) {
  seen.add(block)
  for (const [index, item] of block.lines.entries()) {
    if (index) parent.append('\n')
    const original = song.definitions.get(item.ref)
    if (item.prefix) parent.append(lyricText(item.prefixStart, item.prefix))
    if (original && isExpanded(expandReferences) && !seen.has(original)) {
      appendBlock(parent, original, new Set(seen))
    } else if (item.ref) parent.append(circledNumber(item.ref))
    if (item.text) parent.append(lyricText(item.start, item.text))
  }
}

function showReference(cell, line, slot) {
  const definition = song.definitions.get(cell.ref)
  if (definition && isExpanded(expandReferences)) {
    if (cell.prefix) line.append(lyricText(cell.prefixStart, cell.prefix))
    appendBlock(line, definition)
    if (cell.text) line.append(lyricText(cell.start, cell.text))
    return
  }
  const number = marker(cell.ref, !!definition)
  const prefix = lyricText(cell.prefixStart, cell.prefix)
  line.append(prefix, number, lyricText(cell.start, cell.text))
  if (!definition) return
  const quote = document.createElement('div')
  quote.className = 'quote'
  appendBlock(quote, definition)
  if (cell.text) quote.append(lyricText(cell.start, cell.text))
  slot.append(quote)
  function display(open) {
    quote.hidden = !open
    line.style.visibility = open ? 'hidden' : ''
    number.setAttribute('aria-label', (open ? '收起引用 ' : '展开引用 ') + cell.ref)
    if (open) quote.prepend(prefix, number)
    else line.prepend(prefix, number)
  }
  toggle(number, cell, display)
}

function showRepeat(block, column, button) {
  const copies = document.createElement('div')
  copies.className = 'copies'
  column.append(copies)
  const count = Number(block.id.slice(1))
  function display(open) {
    copies.replaceChildren()
    if (!open) return
    const copy = document.createElement('div')
    copy.className = 'line'
    appendBlock(copy, block)
    for (let index = 1; index < count; index++) {
      copies.append(copy.cloneNode(true))
    }
  }
  if (button) toggle(button, block, display)
  else display(true)
}

function render() {
  if (!song) return
  stopInertia()
  const { rows, columns } = song
  if (!rows.length) {
    sheet.replaceChildren()
    return
  }
  sheet.style.setProperty('--columns', columns)
  const layout = Array.from({ length: columns }, () => document.createElement('div'))
  const repeatButtons = new Map()
  for (const [index, row] of rows.entries()) {
    for (const [col, column] of layout.entries()) {
      const cell = row[col]
      const slot = document.createElement('div')
      const line = document.createElement('div')
      slot.className = 'slot'
      line.className = 'line'
      slot.append(line)
      column.append(slot)
      if (!cell) continue
      if (cell.label && !cell.repeat && !isExpanded(expandReferences)) line.append(marker(cell.label))
      if (cell.repeat && cell.label && !isExpanded(expandRepeats)) {
        const button = marker(cell.label, true)
        button.setAttribute('aria-label', '重复 ' + cell.label)
        repeatButtons.set(cell.repeat, button)
        line.append(button)
      }
      if (cell.ref) showReference(cell, line, slot)
      else if (cell.text) line.append(lyricText(cell.start, cell.text))
      if (cell.repeat && rows[index + 1]?.[col]?.repeat !== cell.repeat) {
        showRepeat(cell.repeat, column, repeatButtons.get(cell.repeat))
      }
    }
  }
  sheet.replaceChildren(...layout)
  fitSize()
}

function isExpanded(button) {
  return button.getAttribute('aria-pressed') === 'true'
}

for (const button of [expandReferences, expandRepeats]) {
  button.onclick = () => {
    button.setAttribute('aria-pressed', String(!isExpanded(button)))
    render()
  }
}

const view = canvas.closest('.preview') || document.body
const rotate = byId('rotate')
const fullscreen = byId('fullscreen')
const selectText = byId('selectText')
const portrait = matchMedia('(orientation: portrait)')
const article = sheet.parentElement
const finePointer = matchMedia('(pointer: fine)')
let size = 17
let adjusted = false

function fitSize() {
  if (!song || !canvas.clientWidth || !canvas.clientHeight) return
  const toolbarSpace = floating.offsetHeight + parseFloat(getComputedStyle(floating).bottom)
  notes.style.maxHeight = canvas.clientHeight - toolbarSpace - 20 + 'px'
  const bottom = Math.max(84, toolbarSpace + 12)
  article.style.paddingBottom = bottom + 'px'
  if (adjusted || !song.rows.length) return
  stopInertia()
  // Measure the lyrics separately from the fixed space below them for the toolbar.
  const limit = finePointer.matches ? 96 : 48
  article.style.fontSize = limit + 'px'
  const padding = getComputedStyle(article)
  const width = sheet.offsetWidth + parseFloat(padding.paddingLeft) + parseFloat(padding.paddingRight)
  const height = sheet.offsetHeight + parseFloat(padding.paddingTop)
  const widthScale = (canvas.clientWidth - 1) / width
  const heightScale = Math.max(1, canvas.clientHeight - bottom - 1) / height
  size = limit * Math.min(1, widthScale, heightScale)
  article.style.fontSize = size + 'px'
}

const layoutObserver = new ResizeObserver(fitSize)
layoutObserver.observe(canvas)
layoutObserver.observe(floating)
document.fonts.addEventListener('loadingdone', fitSize)

byId('fitPage').onclick = () => {
  adjusted = false
  fitSize()
  canvas.scrollLeft = 0
  canvas.scrollTop = 0
}

function setLandscape(active) {
  stopInertia()
  view.classList.toggle('landscape', active)
  rotate.setAttribute('aria-pressed', String(active))
  rotate.title = active ? '退出横屏' : '横屏'
  rotate.setAttribute('aria-label', rotate.title)
}

function setTextSelection(selecting) {
  canvas.classList.toggle('selecting', selecting)
  selectText.setAttribute('aria-pressed', String(selecting))
  selectText.title = selecting ? '恢复拖动' : '选择文字'
  selectText.setAttribute('aria-label', selectText.title)
  if (!selecting) {
    const selection = window.getSelection()
    if (sheet.contains(selection.anchorNode)) selection.removeAllRanges()
  }
}

selectText.onclick = () => setTextSelection(!canvas.classList.contains('selecting'))
if (view !== document.body) setTextSelection(true)

const root = document.documentElement
const inWeChat = /MicroMessenger/i.test(navigator.userAgent)
rotate.hidden = inWeChat
let fullscreenForRotation = false
let locked = false
fullscreen.hidden = inWeChat || !document.fullscreenEnabled || view !== document.body ||
  matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
fullscreen.onclick = async () => {
  if (fullscreen.hidden) return
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await root.requestFullscreen()
  } catch {
    fullscreen.title = '浏览器无法进入全屏'
  }
}

rotate.onclick = async () => {
  if (rotate.hidden) return
  if (view.classList.contains('landscape')) {
    setLandscape(false)
    if (locked) screen.orientation.unlock()
    locked = false
    if (fullscreenForRotation && document.fullscreenElement) await document.exitFullscreen()
    return
  }
  setLandscape(true)
  if (!document.fullscreenEnabled || !screen.orientation?.lock) return
  try {
    if (!document.fullscreenElement) {
      await root.requestFullscreen()
      fullscreenForRotation = true
    }
    await screen.orientation.lock('landscape')
    locked = true
  } catch {
    // Keep the rotated layout when the device blocks orientation locking.
    if (fullscreenForRotation && document.fullscreenElement) await document.exitFullscreen()
  }
}
document.addEventListener('fullscreenchange', () => {
  const active = !!document.fullscreenElement
  fullscreen.setAttribute('aria-pressed', String(active))
  fullscreen.title = active ? '退出全屏' : '全屏'
  fullscreen.setAttribute('aria-label', fullscreen.title)
  if (!active) {
    fullscreenForRotation = false
    if (locked) setLandscape(false)
    locked = false
  }
})

// Map viewport points to the local axes even when the page is rotated in CSS.
function point(event) {
  const rect = canvas.getBoundingClientRect()
  if (view.classList.contains('landscape') && portrait.matches) {
    return { x: event.clientY - rect.top, y: rect.right - event.clientX }
  }
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function zoom(next) {
  stopInertia()
  const initial = pinch?.size ?? size
  const maxSize = finePointer.matches ? 96 : 48
  const target = Math.max(Math.min(8, initial), Math.min(maxSize, next))
  if (target === size) return
  const factor = target / initial
  const left = pinch?.left ?? canvas.scrollLeft
  const top = pinch?.top ?? canvas.scrollTop
  size = target
  adjusted = true
  article.style.fontSize = size + 'px'
  // Scale from the outer corner, including the margin for the first column's labels.
  canvas.scrollLeft = left * factor
  canvas.scrollTop = top * factor
}

function pinchDistance(touches) {
  const [a, b] = touches
  return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
}

let pinch
let hold
let drag
let inertiaFrame

function stopInertia() {
  cancelAnimationFrame(inertiaFrame)
}

function continueScroll() {
  const now = performance.now()
  // A pause before lifting the finger means the user has stopped scrolling.
  if (now - drag.lastMove > 80) return
  const speed = Math.hypot(drag.vx, drag.vy)
  if (speed < 0.08) return
  const decay = 200
  const distance = Math.min(speed, 2.5) * decay
  const left = canvas.scrollLeft
  const top = canvas.scrollTop
  const maxLeft = canvas.scrollWidth - canvas.clientWidth
  const maxTop = canvas.scrollHeight - canvas.clientHeight
  const targetLeft = Math.max(0, Math.min(maxLeft, left + distance * drag.vx / speed))
  const targetTop = Math.max(0, Math.min(maxTop, top + distance * drag.vy / speed))
  if (targetLeft === left && targetTop === top) return
  function step(time) {
    const elapsed = Math.max(0, time - now)
    const progress = 1 - Math.exp(-elapsed / decay)
    canvas.scrollLeft = left + (targetLeft - left) * progress
    canvas.scrollTop = top + (targetTop - top) * progress
    if (elapsed < decay * 4) inertiaFrame = requestAnimationFrame(step)
  }
  inertiaFrame = requestAnimationFrame(step)
}

// A pinch can start on the song picker or controls as well as on the lyrics.
view.addEventListener('touchstart', event => {
  stopInertia()
  clearTimeout(hold)
  if (event.touches.length === 1 && canvas.contains(event.target) && !canvas.classList.contains('selecting')) {
    startDrag(event.touches[0])
    return
  }
  const line = event.target.closest('[data-start], .line, .quote')
  if (canvas.classList.contains('selecting') && event.touches.length === 1 && line && !event.target.closest('button')) {
    // Preserve native selection when available, otherwise select the touched lyric.
    hold = setTimeout(() => {
      const selection = window.getSelection()
      if (selection.isCollapsed) {
        endDrag()
        selection.selectAllChildren(line)
      }
    }, 550)
  }
  if (event.touches.length !== 2 || !Array.from(event.touches).every(t => view.contains(t.target))) return
  event.preventDefault()
  endDrag()
  pinch = { size, distance: pinchDistance(event.touches), left: canvas.scrollLeft, top: canvas.scrollTop }
}, { passive: false })
view.addEventListener('touchmove', event => {
  clearTimeout(hold)
  if (!pinch && !drag) return
  if (event.cancelable) event.preventDefault()
  if (pinch && event.touches.length === 2) {
    zoom(pinch.size * pinchDistance(event.touches) / pinch.distance)
  } else if (drag && event.touches.length === 1) {
    moveDrag(event.touches[0])
  }
}, { passive: false })
function endTouch(event) {
  clearTimeout(hold)
  if ((pinch || canvas.classList.contains('dragging')) && event.cancelable) event.preventDefault()
  if (event.type === 'touchend' && !event.touches.length && drag && canvas.classList.contains('dragging')) {
    continueScroll()
  }
  endDrag()
  if (event.touches.length < 2 || event.type === 'touchcancel') pinch = null
}
view.addEventListener('touchend', endTouch, { passive: false })
view.addEventListener('touchcancel', endTouch)

view.addEventListener('wheel', event => {
  stopInertia()
  if (!event.ctrlKey && !event.metaKey) return
  event.preventDefault()
  const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
  zoom(size * Math.exp(-delta * 0.01))
}, { passive: false })

// Safari reports a trackpad pinch as a gesture rather than a wheel event.
let gestureSize
view.addEventListener('gesturestart', event => {
  event.preventDefault()
  gestureSize = size
})
view.addEventListener('gesturechange', event => {
  event.preventDefault()
  if (!pinch && gestureSize) zoom(gestureSize * event.scale)
})
view.addEventListener('gestureend', () => { gestureSize = null })

function startDrag(event) {
  const left = canvas.scrollLeft
  const top = canvas.scrollTop
  drag = {
    id: event.pointerId,
    ...point(event),
    left, top, lastLeft: left, lastTop: top,
    lastMove: performance.now(), vx: 0, vy: 0
  }
}
function moveDrag(event) {
  const position = point(event)
  const dx = position.x - drag.x
  const dy = position.y - drag.y
  if (!canvas.classList.contains('dragging')) {
    if (Math.hypot(dx, dy) < 4) return
    if (event.pointerId != null) canvas.setPointerCapture(event.pointerId)
    canvas.classList.add('dragging')
  }
  canvas.scrollLeft = drag.left - dx
  canvas.scrollTop = drag.top - dy
  if (event.pointerId == null) {
    const now = performance.now()
    const elapsed = Math.max(1, now - drag.lastMove)
    const weight = 1 - Math.exp(-elapsed / 40)
    drag.vx += weight * ((canvas.scrollLeft - drag.lastLeft) / elapsed - drag.vx)
    drag.vy += weight * ((canvas.scrollTop - drag.lastTop) / elapsed - drag.vy)
    drag.lastLeft = canvas.scrollLeft
    drag.lastTop = canvas.scrollTop
    drag.lastMove = now
  }
}
function endDrag() {
  drag = null
  canvas.classList.remove('dragging')
}
canvas.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'mouse' || event.button !== 0 || canvas.classList.contains('selecting')) return
  stopInertia()
  startDrag(event)
})
canvas.addEventListener('pointermove', event => {
  if (drag?.id === event.pointerId && event.buttons) moveDrag(event)
})
function endPointer(event) {
  if (drag?.id === event.pointerId) endDrag()
}
window.addEventListener('pointerup', endPointer)
window.addEventListener('pointercancel', endPointer)
canvas.addEventListener('lostpointercapture', endPointer)
