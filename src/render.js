import { circledNumber, parseLyrics } from './lyrics.js'

const byId = id => document.getElementById(id)
const sheet = byId('sheet')
const canvas = document.querySelector('.canvas')
const controls = document.createElement('div')
controls.className = 'controls'
controls.innerHTML = `
  <label class="expand"><input type="checkbox" role="switch" id="expandReferences" aria-label="展开所有引用"><span>展开</span>引用</label>
  <label class="expand"><input type="checkbox" role="switch" id="expandRepeats" aria-label="展开所有重复"><span>展开</span>重复</label>
  <button id="rotate" aria-label="横屏" aria-pressed="false" title="横屏"></button>
  <button id="theme" aria-label="黑夜模式" aria-pressed="false">☾</button>`
document.querySelector('.floating').append(controls)
const theme = byId('theme')

function setNightMode(night) {
  document.documentElement.classList.toggle('night', night)
  theme.setAttribute('aria-pressed', String(night))
  theme.textContent = night ? '☀︎' : '☾'
  theme.title = night ? '切换到白天模式' : '切换到黑夜模式'
}

try {
  setNightMode(localStorage.getItem('kashi-theme') === 'night')
} catch {
  setNightMode(false)
}
theme.onclick = () => {
  const night = !document.documentElement.classList.contains('night')
  setNightMode(night)
  try {
    localStorage.setItem('kashi-theme', night ? 'night' : 'day')
  } catch {
    // The switch also works when browser storage is disabled.
  }
}
const expandReferences = byId('expandReferences')
const expandRepeats = byId('expandRepeats')
const opened = new Set()
let song

export function showSong(title, text) {
  document.title = title ? title + ' · Kashi' : 'Kashi'
  song = parseLyrics(text)
  expandReferences.parentElement.hidden = !song.rows.some(row =>
    row.some(cell => song.definitions.has(cell.ref)))
  expandRepeats.parentElement.hidden = !song.rows.some(row =>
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

function blockText(block, seen = new Set()) {
  seen.add(block)
  return block.lines.map(item => {
    const original = song.definitions.get(item.ref)
    const ref = original && expandReferences.checked && !seen.has(original)
      ? blockText(original, new Set(seen)) : item.ref ? circledNumber(item.ref) : ''
    return (item.prefix || '') + ref + item.text
  }).join('\n')
}

function showReference(cell, line, slot) {
  const definition = song.definitions.get(cell.ref)
  const full = expandReferences.checked && definition
  const number = marker(cell.ref, !!definition && !full)
  const prefix = document.createTextNode(cell.prefix)
  line.append(prefix, number, cell.text)
  if (!definition) return
  const quote = document.createElement('div')
  quote.className = 'quote'
  quote.textContent = blockText(definition) + cell.text
  slot.append(quote)
  function display(open) {
    quote.hidden = !open
    line.style.visibility = open ? 'hidden' : ''
    if (open) quote.prepend(prefix, number)
    else line.prepend(prefix, number)
  }
  if (full) display(true)
  else {
    number.setAttribute('aria-label', '引用 ' + cell.ref)
    toggle(number, cell, display)
  }
}

function showRepeat(block, column, button) {
  const copies = document.createElement('div')
  copies.className = 'copies'
  column.append(copies)
  const count = Number(block.id.slice(1))
  function display(open) {
    copies.replaceChildren()
    if (!open) return
    const text = blockText(block)
    for (let index = 1; index < count; index++) {
      const copy = document.createElement('div')
      copy.className = 'line'
      copy.textContent = text
      copies.append(copy)
    }
  }
  if (button) toggle(button, block, display)
  else display(true)
}

function render() {
  if (!song) return
  const { rows, columns } = song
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
      line.dataset.line = cell.number
      if (cell.label && !cell.repeat) line.append(marker(cell.label))
      if (cell.repeat && cell.label && !expandRepeats.checked) {
        const button = marker(cell.label, true)
        button.setAttribute('aria-label', '重复 ' + cell.label)
        repeatButtons.set(cell.repeat, button)
        line.append(button)
      }
      if (cell.ref) showReference(cell, line, slot)
      else line.append(cell.text)
      if (cell.repeat && rows[index + 1]?.[col]?.repeat !== cell.repeat) {
        showRepeat(cell.repeat, column, repeatButtons.get(cell.repeat))
      }
    }
  }
  sheet.replaceChildren(...layout)
}

expandReferences.onchange = render
expandRepeats.onchange = render

const view = canvas.closest('.preview') || document.body
const rotate = byId('rotate')
const portrait = matchMedia('(orientation: portrait)')
const article = sheet.parentElement
let size = 17
let adjusted = false

function fitSize() {
  if (adjusted) return
  const width = canvas.clientWidth
  size = width < 480 ? 14 : Math.max(12, Math.min(17, Math.floor(width / 40)))
  article.style.fontSize = size + 'px'
}

window.addEventListener('resize', fitSize)
fitSize()

function setLandscape(active) {
  view.classList.toggle('landscape', active)
  rotate.setAttribute('aria-pressed', String(active))
  rotate.title = active ? '退出横屏' : '横屏'
  rotate.setAttribute('aria-label', rotate.title)
  fitSize()
}

let locked = false
rotate.onclick = async () => {
  if (view.classList.contains('landscape')) {
    setLandscape(false)
    if (locked && document.fullscreenElement === document.documentElement) {
      screen.orientation.unlock()
      await document.exitFullscreen()
    }
    return
  }
  setLandscape(true)
  if (!document.fullscreenEnabled || !screen.orientation?.lock) return
  try {
    await document.documentElement.requestFullscreen()
    await screen.orientation.lock('landscape')
    locked = true
  } catch {
    // Keep the rotated layout when the device blocks orientation locking.
    if (document.fullscreenElement === document.documentElement) await document.exitFullscreen()
  }
}
document.addEventListener('fullscreenchange', () => {
  if (locked && !document.fullscreenElement) {
    locked = false
    setLandscape(false)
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
  const target = Math.max(8, Math.min(48, next))
  if (target === size) return
  const factor = target / size
  const left = canvas.scrollLeft
  const top = canvas.scrollTop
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
canvas.addEventListener('touchstart', event => {
  if (event.touches.length !== 2 || !Array.from(event.touches).every(t => canvas.contains(t.target))) return
  event.preventDefault()
  pinch = { size, distance: pinchDistance(event.touches) }
}, { passive: false })
canvas.addEventListener('touchmove', event => {
  if (!pinch || event.touches.length !== 2) return
  if (event.cancelable) event.preventDefault()
  zoom(pinch.size * pinchDistance(event.touches) / pinch.distance)
}, { passive: false })
function endPinch() {
  pinch = null
}
canvas.addEventListener('touchend', endPinch)
canvas.addEventListener('touchcancel', endPinch)

canvas.addEventListener('wheel', event => {
  if (!event.ctrlKey && !event.metaKey) return
  event.preventDefault()
  const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
  zoom(size * Math.exp(-delta * 0.01))
}, { passive: false })

// Safari reports a trackpad pinch as a gesture rather than a wheel event.
let gestureSize
canvas.addEventListener('gesturestart', event => {
  event.preventDefault()
  gestureSize = size
})
canvas.addEventListener('gesturechange', event => {
  event.preventDefault()
  if (!pinch && gestureSize) zoom(gestureSize * event.scale)
})
canvas.addEventListener('gestureend', () => { gestureSize = null })

let drag
canvas.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'mouse' || event.button !== 0) return
  drag = {
    ...point(event),
    left: canvas.scrollLeft, top: canvas.scrollTop
  }
})
canvas.addEventListener('pointermove', event => {
  if (!drag || event.pointerType !== 'mouse' || !event.buttons) return
  const position = point(event)
  const dx = position.x - drag.x
  const dy = position.y - drag.y
  if (!canvas.hasPointerCapture(event.pointerId)) {
    if (Math.hypot(dx, dy) < 4) return
    canvas.setPointerCapture(event.pointerId)
    canvas.classList.add('dragging')
  }
  canvas.scrollLeft = drag.left - dx
  canvas.scrollTop = drag.top - dy
})
function endDrag() {
  drag = null
  canvas.classList.remove('dragging')
}
window.addEventListener('pointerup', endDrag)
window.addEventListener('pointercancel', endDrag)
canvas.addEventListener('lostpointercapture', endDrag)
