const circled = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'

export function circledNumber(value) {
  const id = Number(value)
  if (id === 0) return '⓪'
  if (id <= 20) return circled[id - 1]
  if (id <= 35) return String.fromCodePoint(0x3251 + id - 21)
  if (id <= 50) return String.fromCodePoint(0x32b1 + id - 36)
  return value
}

export function parseLyrics(source) {
  const columns = [{ sections: [[]] }]
  const definitions = new Map()
  const references = []
  const warnings = []
  const lines = source.split('\n')
  let notes = []
  let section = columns[0].sections[0]
  let block = null
  let oldRepeat = null
  let offset = 0

  function closeBlock() {
    if (block?.explicit && !block.closed) warnings.push('第 ' + block.number + ' 行缺少 ]')
    block = null
  }

  for (const [index, raw] of lines.entries()) {
    const number = index + 1
    let text = raw.trimEnd()
    let start = offset
    offset += raw.length + 1
    if (text.trim() === '===') {
      notes = lines.slice(index + 1).map(line => line.trim()).filter(Boolean)
      break
    }
    if (text.trim() === '---') {
      closeBlock()
      oldRepeat = null
      section = []
      columns.push({ sections: [section] })
      continue
    }
    if (text.startsWith('[-]')) {
      section = []
      columns.at(-1).sections.push(section)
      const rest = text.slice(3).trimStart()
      start += text.length - rest.length
      text = rest
      if (!text) continue
    }
    if (text === ']') {
      if (!block?.explicit) warnings.push('第 ' + number + ' 行多余的 ]')
      block = null
      continue
    }
    const opening = text.match(/^\[(\d+|x[1-9]\d*)(?:\s+|$)/)
    const legacy = text.match(/^([①-⑳]):\s*/)
    if (opening || legacy) {
      closeBlock()
      const id = opening ? opening[1] : String(circled.indexOf(legacy[1]) + 1)
      block = { id, number, explicit: !!opening, lines: [] }
      block.repeat = id.startsWith('x')
      if (!block.repeat) {
        if (definitions.has(id)) warnings.push('第 ' + number + ' 行重复定义 [' + id + ']')
        else definitions.set(id, block)
      }
      const length = (opening || legacy)[0].length
      start += length
      text = text.slice(length)
      if (!text) continue
    }
    if (block?.explicit && text.endsWith(']') && !/\[\d+\]$/.test(text)) {
      text = text.slice(0, -1).trimEnd()
      block.closed = true
    }
    if (!text && !block?.explicit) block = null
    const repeat = text.match(/^x(\d+)(?:\/(\d+))?:\s*/)
    if (repeat) {
      start += repeat[0].length
      text = text.slice(repeat[0].length)
      oldRepeat = { id: 'x' + repeat[1], remaining: Number(repeat[2] || 1), lines: [] }
    }
    const ref = text.match(/\[(\d+)\]|^([①-⑳])/)
    const cell = { text, number, start, label: repeat?.[0].split(':')[0] }
    if (ref) {
      cell.ref = ref[1] || String(circled.indexOf(ref[2]) + 1)
      cell.prefix = text.slice(0, ref.index)
      cell.prefixStart = start
      cell.start += ref.index + ref[0].length
      cell.text = text.slice(ref.index + ref[0].length)
      references.push(cell)
    }
    const fragment = { text: cell.text, start: cell.start, prefix: cell.prefix, prefixStart: cell.prefixStart, ref: cell.ref }
    if (block) {
      if (text && !block.started) {
        cell.label = block.id
        block.started = true
      }
      if (block.repeat) cell.repeat = block
      block.lines.push(fragment)
      if (block.closed) block = null
    }
    if (oldRepeat) {
      cell.repeat = oldRepeat
      oldRepeat.lines.push(fragment)
      if (--oldRepeat.remaining <= 0) oldRepeat = null
    }
    section.push(cell)
  }
  closeBlock()
  for (const cell of references) {
    if (!definitions.has(cell.ref)) warnings.push('第 ' + cell.number + ' 行找不到 [' + cell.ref + ']')
  }

  // The text before the first shared anchor runs upward from it.
  // Later sections start at their anchor and run downward.
  const rows = []
  const count = Math.max(...columns.map(column => column.sections.length))
  for (let index = 0; index < count; index++) {
    const start = rows.length
    const sections = columns.map(column => {
      const cells = column.sections[index] || []
      if (index === 0) {
        while (cells.length && !cells[0].text && !cells[0].ref) cells.shift()
      }
      if (index === column.sections.length - 1) {
        while (cells.length && !cells.at(-1).text && !cells.at(-1).ref) cells.pop()
      }
      return cells
    })
    const height = Math.max(...sections.map(cells => cells.length))
    const alignEnd = index === 0 && columns.every(column => column.sections.length > 1)
    for (const [col, cells] of sections.entries()) {
      let row = start + (alignEnd ? height - cells.length : 0)
      for (const cell of cells) {
        while (rows.length <= row) rows.push([])
        rows[row][col] = cell
        row++
      }
    }
  }
  return { rows, definitions, warnings, columns: columns.length, notes }
}
