// What a key looks like: SVG of 144 × 144, drawn by the Stream Deck app at 72 or 144 pixels.
export const C = {
  bg: '#1b1a18', card: '#2a2825', text: '#f4f1ea', dim: '#a39e93', line: '#46423b',
  coral: '#d97757', allow: '#2f7d4f', deny: '#a3392f', wait: '#e0a030', work: '#5b8def', done: '#4fa873', failed: '#d2493c',
}
const SIZE = 144
const PAD = 8
const SANS = 'Segoe UI, Helvetica, Arial, sans-serif'
const MONO = 'Consolas, Menlo, monospace'

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
// Characters that hide or reorder text do not reach a key; line breaks and tabs do, as spaces where they do not count.
export const clean = s => String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '')

// About how wide a text runs, in ems; a little too wide rather than cut off.
const wide = c => (/[MW@%mw—]/.test(c) ? 0.88 : /[ilI.,:;'|!j]/.test(c) ? 0.28 : /[ftr()\[\]\- /]/.test(c) ? 0.38 : /[A-ZÄÖÜ0-9]/.test(c) ? 0.63 : c.codePointAt(0) > 0x2e80 ? 1 : 0.55)
export const width = (s, size, isMono = false) => (isMono ? [...s].length * 0.6 : [...s].reduce((n, c) => n + wide(c), 0)) * size

function chop(word, fits) {
  const parts = []
  let rest = word
  while (rest !== '' && !fits(rest)) {
    let n = rest.length - 1
    while (n > 1 && !fits(rest.slice(0, n))) n -= 1
    parts.push(rest.slice(0, n))
    rest = rest.slice(n)
  }
  return [...parts, rest]
}
export function wrap(text, size, max = SIZE - 2 * PAD, isMono = false) {
  const fits = s => width(s, size, isMono) <= max
  const lines = []
  for (const row of clean(text).split('\n')) {
    let line = ''
    for (const word of row.split(/\s+/).filter(Boolean)) {
      if (line && fits(`${line} ${word}`)) line += ` ${word}`
      else {
        if (line) lines.push(line)
        const parts = chop(word, fits)
        lines.push(...parts.slice(0, -1))
        line = parts.at(-1)
      }
    }
    if (line) lines.push(line)
  }
  return lines
}

const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${body}</svg>`
export const toImage = source => `data:image/svg+xml;charset=utf8,${encodeURIComponent(source)}`
const line = (s, x, y, size, color, { anchor = 'start', font = SANS, weight = 400 } = {}) =>
  `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${esc(s)}</text>`

export const ICONS = {
  check: 'M34 74 L62 102 L112 44', cross: 'M44 44 L100 100 M100 44 L44 100', stop: 'M48 48 H96 V96 H48 Z',
  up: 'M44 84 L72 56 L100 84', down: 'M44 60 L72 88 L100 60', left: 'M84 44 L56 72 L84 100', right: 'M60 44 L88 72 L60 100',
  mic: 'M72 34 a14 14 0 0 1 14 14 v20 a14 14 0 0 1 -28 0 v-20 a14 14 0 0 1 14 -14 M46 66 a26 26 0 0 0 52 0 M72 92 V108',
  send: 'M42 72 H100 M78 48 L102 72 L78 96', home: 'M40 72 L72 44 L104 72 M50 66 V100 H94 V66', window: 'M40 48 H104 V96 H40 Z M40 62 H104',
}

// A key with one label, as large as it fits; an icon above it when there is one.
export function key(label, { icon, bg = C.card, color = C.text, note, isOn = false, dot, isDim = false } = {}) {
  const ink = isDim ? C.dim : color
  let body = `<rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>`
  if (isOn) body += `<rect x="4" y="4" width="136" height="136" rx="14" fill="none" stroke="${C.coral}" stroke-width="6"/>`
  if (icon) {
    body += `<g transform="translate(14.4 -4) scale(0.8)"><path d="${ICONS[icon]}" fill="${icon === 'stop' ? ink : 'none'}" stroke="${ink}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></g>`
    const size = [24, 21, 18].find(s => wrap(label, s).length === 1) ?? 16
    return svg(body + line(wrap(label, size)[0] ?? '', 72, 124, size, ink, { anchor: 'middle', weight: 600 }))
  }
  const top = dot ? 34 : 6
  const bottom = note ? 112 : 138
  if (dot) body += `<circle cx="22" cy="22" r="10" fill="${dot}"/>`
  let size = 17
  let lines = []
  for (const s of [30, 27, 24, 21, 19, 17]) {
    size = s
    lines = wrap(label, s)
    // A word cut in two is a reason for smaller letters, too many lines one more.
    const isWhole = clean(label).split(/\s+/).every(w => width(w, s) <= SIZE - 2 * PAD)
    if (lines.length * s * 1.18 <= bottom - top && (isWhole || s === 17)) break
  }
  const room = Math.max(1, Math.floor((bottom - top) / (size * 1.18)))
  if (lines.length > room) lines = [...lines.slice(0, room - 1), `${lines[room - 1].slice(0, -1)}…`]
  const first = top + (bottom - top - lines.length * size * 1.18) / 2 + size * 0.92
  body += lines.map((l, i) => line(l, 72, first + i * size * 1.18, size, ink, { anchor: 'middle', weight: 600 })).join('')
  if (note) body += line(wrap(note, 18)[0] ?? '', 72, 132, 18, C.dim, { anchor: 'middle' })
  return svg(body)
}
export const blank = () => svg(`<rect width="${SIZE}" height="${SIZE}" fill="${C.bg}"/>`)

// Bars for what is used up: { name, percent }.
export function gauge(rows) {
  const color = p => (p >= 90 ? C.failed : p >= 70 ? C.wait : C.done)
  const step = 136 / Math.max(1, rows.length)
  const bars = rows.map(({ name, percent }, i) => {
    const y = 8 + i * step
    const p = Math.max(0, Math.min(100, Math.round(percent)))
    return `${line(name, 10, y + 20, 20, C.dim)}${line(`${p}%`, 134, y + 20, 20, C.text, { anchor: 'end', weight: 600 })}<rect x="10" y="${y + 27}" width="124" height="8" rx="4" fill="${C.line}"/><rect x="10" y="${y + 27}" width="${1.24 * p}" height="8" rx="4" fill="${color(p)}"/>`
  })
  return svg(`<rect width="${SIZE}" height="${SIZE}" fill="${C.bg}"/>${bars.join('')}`)
}

// A text over a whole row of keys. A word stays on one key, since the gap between two would cut it; a line
// goes on from key to key, then the next one begins at the left again.
export function strip(text, columns, look = {}) {
  // As large as leaves every word whole and all on one page; the smallest cuts words and goes over several.
  const sizes = look.isMono ? [24, 20] : [30, 26, 23]
  for (const size of sizes) {
    const isWhole = clean(text).split(/\s+/).every(word => width(word, size, look.isMono) <= SIZE - 2 * PAD)
    if (size !== sizes.at(-1) && !isWhole) continue
    const drawn = stripAt(text, columns, size, look)
    if (drawn.pages === 1 || size === sizes.at(-1)) return drawn
  }
}
function stripAt(text, columns, size, { isMono = false, page = 0, bg = C.bg, color = C.text }) {
  const PITCH = Math.round(size * 1.38)
  const ROWS = Math.floor(136 / PITCH)
  const max = SIZE - 2 * PAD
  const fits = s => width(s, size, isMono) <= max
  const lines = []
  for (const row of clean(text).replace(/\t/g, '  ').split('\n')) {
    let cells = ['']
    const next = () => {
      if (cells.length === columns) {
        lines.push(cells)
        cells = ['']
      } else cells.push('')
    }
    for (const word of row.split(/\s+/).filter(Boolean)) {
      const last = cells.at(-1)
      if (last === '') cells[cells.length - 1] = ''
      if (last !== '' && fits(`${last} ${word}`)) {
        cells[cells.length - 1] = `${last} ${word}`
        continue
      }
      if (last !== '') next()
      for (const [i, part] of chop(word, fits).entries()) {
        if (i > 0) next()
        cells[cells.length - 1] = part
      }
    }
    if (cells[0] !== '') lines.push(cells)
  }
  const pages = Math.max(1, Math.ceil(lines.length / ROWS))
  const at = page % pages
  const shown = lines.slice(at * ROWS, (at + 1) * ROWS)
  const top = (SIZE - shown.length * PITCH) / 2 + size
  const keys = Array.from({ length: columns }, (_, c) => {
    let body = `<rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>${shown.map((cells, i) => (cells[c] ? line(cells[c], PAD, top + i * PITCH, size, color, { font: isMono ? MONO : SANS }) : '')).join('')}`
    if (pages > 1 && c === columns - 1) body += `<rect x="86" y="112" width="58" height="32" rx="8" fill="${C.coral}"/>${line(`${at + 1}/${pages}`, 115, 135, 21, '#fff', { anchor: 'middle', weight: 700 })}`
    return svg(body)
  })
  return { keys, pages }
}
