import { showSong } from './render.js'

const select = document.getElementById('songs')
const songName = document.getElementById('songName')
const openSongs = document.getElementById('openSongs')
const songList = document.getElementById('songList')
const songs = new Map()

// Follow the flex layout without moving focused buttons when rows change.
const controls = document.querySelector('.controls')
const buttons = controls.querySelectorAll('button')
const frames = new ResizeObserver(() => {
  const rows = new Map()
  const style = getComputedStyle(controls)
  const padding = parseFloat(style.paddingRight)
  for (const button of buttons) {
    if (!button.offsetWidth) continue
    const top = button.offsetTop
    if (!rows.has(top)) rows.set(top, controls.clientWidth - button.offsetLeft + padding)
  }
  controls.querySelectorAll('.control-frame').forEach(frame => frame.remove())
  for (const [top, width] of rows) {
    const frame = document.createElement('span')
    frame.className = 'control-frame'
    frame.style.top = top - parseFloat(style.paddingTop) + 'px'
    frame.style.width = width + 'px'
    controls.append(frame)
  }
})
frames.observe(controls)
for (const button of buttons) frames.observe(button)

// Keep the last lyric above the toolbar when its buttons wrap.
new ResizeObserver(([entry]) => {
  document.body.style.setProperty('--toolbar-height', entry.contentRect.height + 'px')
}).observe(document.querySelector('.floating'))

// Use the in-page list on Android and Apple devices, including iPads in desktop mode.
document.body.classList.toggle('custom-picker', /Android|iPhone|iPad|iPod|Macintosh/i.test(navigator.userAgent))

function closeList() {
  songList.hidden = true
  openSongs.setAttribute('aria-expanded', 'false')
}

openSongs.onclick = () => {
  if (!songList.hidden) return closeList()
  songList.replaceChildren()
  for (const group of select.children) {
    const heading = document.createElement('div')
    heading.textContent = group.label
    songList.append(heading)
    for (const option of group.children) {
      const button = document.createElement('button')
      button.textContent = option.text
      if (option.selected) button.setAttribute('aria-current', 'true')
      button.onclick = () => {
        closeList()
        location.hash = option.value
      }
      songList.append(button)
    }
  }
  songList.hidden = false
  openSongs.setAttribute('aria-expanded', 'true')
  const current = songList.querySelector('[aria-current]')
  if (current) songList.scrollTop = current.offsetTop - songList.clientHeight / 2 + current.offsetHeight / 2
}

document.addEventListener('pointerdown', event => {
  if (!songList.contains(event.target) && event.target !== openSongs) closeList()
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeList()
})
matchMedia('(orientation: portrait)').addEventListener('change', closeList)

function display() {
  closeList()
  const song = songs.get(location.hash.slice(1)) || songs.values().next().value
  select.value = encodeURIComponent(song.path)
  songName.textContent = song.title
  showSong(song.title, song.text)
  document.querySelector('.canvas').scrollTop = 0
  document.querySelector('.canvas').scrollLeft = 0
}

try {
  const response = await fetch('./songs.json')
  if (!response.ok) throw new Error()
  let group
  for (const song of await response.json()) {
    const key = encodeURIComponent(song.path)
    songs.set(key, song)
    if (!group || group.label !== song.folder) {
      group = document.createElement('optgroup')
      group.label = song.folder
      select.append(group)
    }
    group.append(new Option(song.title, key))
  }
  if (songs.size) {
    select.onchange = () => { location.hash = select.value }
    window.addEventListener('hashchange', display)
    display()
  } else document.getElementById('message').textContent = '暂无歌曲'
} catch {
  document.getElementById('message').textContent = '歌曲加载失败，请刷新重试'
}
