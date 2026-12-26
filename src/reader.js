import { showSong } from './render.js'

const select = document.getElementById('songs')
const songs = new Map()
function display() {
  const song = songs.get(location.hash.slice(1)) || songs.values().next().value
  select.value = encodeURIComponent(song.path)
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
