import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { library, replaceFile, root } from './library.js'

const output = new URL('../dist/', import.meta.url)
const songs = []
for (const path of await library()) {
  if (path.endsWith('/')) continue
  songs.push({
    path,
    folder: dirname(path) === '.' ? '歌曲' : dirname(path),
    title: basename(path, '.txt'),
    text: await readFile(join(root, path), 'utf8')
  })
}
await mkdir(new URL('assets/', output), { recursive: true })
for (const file of [
  'style.css', 'reader.js', 'lyrics.js', 'render.js', 'manifest.webmanifest',
  'assets/kashi.png', 'assets/kashi-512.png', 'assets/UDDigiKyokashoN-B.woff2'
]) {
  await copyFile(new URL(file, import.meta.url), new URL(file, output))
}
await replaceFile(fileURLToPath(new URL('songs.json', output)), JSON.stringify(songs))
await copyFile(new URL('reader.html', import.meta.url), new URL('index.html', output))
console.log('dist/ · ' + songs.length + ' 首歌曲')
