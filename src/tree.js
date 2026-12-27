const tree = document.getElementById('tree')
let dragging

export function basename(path) {
  const name = path.replace(/\/$/, '').split('/').at(-1)
  return path.endsWith('/') ? name : name.replace(/\.txt$/, '')
}

function parent(path) {
  return path.slice(0, path.replace(/\/$/, '').lastIndexOf('/') + 1)
}

const insertion = document.createElement('div')
insertion.id = 'insertion'
insertion.hidden = true

function clearMarker() {
  insertion.hidden = true
}

function insertionPoint(event) {
  if (!dragging) return
  const group = dragging.parentElement
  const target = event.target.closest('.entry')
  if (target && target.parentElement !== group) return
  if (!target && !group.contains(event.target)) return
  const siblings = Array.from(group.children).filter(row => row.matches('.entry') && row !== dragging)
  if (!siblings.length) return
  const next = siblings.find(row => {
    const box = row.getBoundingClientRect()
    return event.clientY < box.top + box.height / 2
  })
  return { before: next?.dataset.path ?? null, marker: next || siblings.at(-1) }
}

tree.ondragover = event => {
  clearMarker()
  const point = insertionPoint(event)
  if (!point) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  const box = point.marker.getBoundingClientRect()
  const bounds = tree.getBoundingClientRect()
  let y = box.top - 1
  if (!point.before) {
    const children = point.marker.nextElementSibling
    y = children?.classList.contains('children')
      ? children.getBoundingClientRect().bottom : box.bottom + 1
  }
  insertion.style.top = y - bounds.top + tree.scrollTop - 1 + 'px'
  insertion.style.left = box.left - bounds.left + 'px'
  insertion.style.width = box.width + 'px'
  insertion.hidden = false
}
tree.ondragleave = event => {
  if (!tree.contains(event.relatedTarget)) clearMarker()
}
tree.ondrop = event => {
  event.preventDefault()
  const point = insertionPoint(event)
  clearMarker()
  if (point) move({ action: 'reorder', from: dragging.dataset.path, before: point.before })
}

let move
function addDrag(row) {
  row.draggable = true
  row.ondragstart = event => {
    dragging = row
    event.dataTransfer.setData('text/plain', row.dataset.path)
    event.dataTransfer.effectAllowed = 'move'
    row.classList.add('dragging')
  }
  row.ondragend = () => {
    dragging = null
    row.classList.remove('dragging')
    clearMarker()
  }
}

const menu = document.getElementById('menu')
document.addEventListener('pointerdown', event => {
  if (!menu.contains(event.target)) menu.hidden = true
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') menu.hidden = true
})
tree.addEventListener('scroll', () => { menu.hidden = true })

function isProtected(path, locks) {
  return locks.has(path) || (path.endsWith('/') && [...locks].some(song => song.startsWith(path)))
}

function contextMenu(event, path, locks, nameDialog, remove) {
  event.preventDefault()
  menu.replaceChildren()
  function addAction(label, icon, callback, disabled = false) {
    const button = document.createElement('button')
    button.className = icon
    button.textContent = label
    button.disabled = disabled
    button.onclick = () => {
      menu.hidden = true
      callback()
    }
    menu.append(button)
  }
  const folder = path.endsWith('/')
  if (path) {
    addAction('新建文件', 'new-file', () => nameDialog(folder ? path : parent(path), 'create'))
  }
  if (folder || !path) {
    addAction(folder ? '新建子文件夹' : '新建文件夹', 'new-folder', () => nameDialog(path, 'mkdir'))
  }
  if (path) {
    const locked = locks.has(path)
    const protectedEntry = isProtected(path, locks)
    if (!folder) {
      addAction(locked ? '解锁' : '锁定', locked ? 'unlock' : 'lock',
        () => move({ action: 'lock', from: path, locked: !locked }))
    }
    addAction('重命名', 'rename', () => nameDialog(path), protectedEntry)
    addAction(folder ? '删除文件夹' : '删除文件', 'delete', () => remove(path), protectedEntry)
  }
  menu.hidden = false
  menu.style.left = Math.min(event.clientX, window.innerWidth - menu.offsetWidth) + 'px'
  menu.style.top = Math.min(event.clientY, window.innerHeight - menu.offsetHeight) + 'px'
}

export function drawTree(paths, current, locks, open, nameDialog, change, remove) {
  move = change
  tree.oncontextmenu = event => {
    const path = event.target.closest('.entry')?.dataset.path || ''
    contextMenu(event, path, locks, nameDialog, remove)
  }
  const containers = new Map([['', tree]])
  const scroll = tree.scrollTop
  tree.replaceChildren(insertion)
  for (const path of paths) {
    const folder = path.endsWith('/')
    const locked = locks.has(path)
    const protectedEntry = isProtected(path, locks)
    const name = basename(path)
    const group = containers.get(parent(path))
    const row = document.createElement('div')
    row.className = folder ? 'folder entry' : 'file entry'
    row.dataset.path = path
    const song = folder ? paths.find(item => item.startsWith(path) && !item.endsWith('/')) : path
    const select = document.createElement('button')
    select.className = 'entry-name'
    select.textContent = name
    select.title = name
    select.onclick = () => open(song || path)
    if (path === current) select.setAttribute('aria-current', 'true')
    const edit = document.createElement('button')
    edit.className = locked ? 'lock' : 'rename'
    edit.title = (locked ? '解锁 ' : '重命名 ') + name
    edit.setAttribute('aria-label', edit.title)
    edit.disabled = protectedEntry && !locked
    edit.onclick = () => locked ? change({ action: 'lock', from: path, locked: false }) : nameDialog(path)
    row.onkeydown = event => {
      if (event.key === 'F2' && !protectedEntry) nameDialog(path)
    }
    addDrag(row)
    row.append(select, edit)
    group.append(row)
    if (folder) {
      const create = document.createElement('button')
      create.className = 'new-file'
      create.title = '在 ' + name + ' 中新建文件'
      create.setAttribute('aria-label', create.title)
      create.onclick = () => nameDialog(path, 'create')
      row.append(create)
      const children = document.createElement('div')
      children.className = 'children'
      containers.set(path, children)
      group.append(children)
    }
  }
  tree.scrollTop = scroll
}
