// What a key looks like: SVG of 144 × 144, drawn by the Stream Deck app at 72 or 144 pixels. A key is 14 mm wide:
// letters below 24 are hard to read there.
export const C = {
  bg: '#1b1a18', card: '#2a2825', text: '#f4f1ea', dim: '#b5b0a5', soft: '#d6d1c5', line: '#46423b',
  coral: '#d97757', allow: '#2f7d4f', deny: '#a3392f', wait: '#e0a030', work: '#5b8def', done: '#4fa873', failed: '#d2493c',
}
const SIZE = 144
const PAD = 6
const SANS = 'Segoe UI, Helvetica, Arial, sans-serif'
const MONO = 'Consolas, Menlo, monospace'

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
// Characters that hide or reorder text do not reach a key; line breaks and tabs do, as spaces where they do not count.
export const clean = s => String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '')

// About how wide a text runs, in ems; a little too wide rather than cut off.
const wide = c => (/[MW@%mw—]/.test(c) ? 0.88 : /[ilI.,:;'|!j]/.test(c) ? 0.28 : /[ftr()\[\]\- /]/.test(c) ? 0.38 : /[A-ZÄÖÜ0-9]/.test(c) ? 0.63 : c.codePointAt(0) > 0x2e80 ? 1 : 0.55)
export const width = (s, size, isMono = false) => (isMono ? [...s].length * 0.6 : [...s].reduce((n, c) => n + wide(c), 0)) * size

// Between two syllables, as far as that shows in the letters: before a consonant that a vowel follows.
const isSyllable = (word, n) => n > 2 && word.length - n > 2 && /[bcdfghj-np-tv-zß]/i.test(word[n]) && /[aeiouyäöü]/i.test(word[n + 1])
function chop(word, fits, isWord) {
  const parts = []
  let rest = word
  while (rest !== '' && !fits(rest)) {
    let n = rest.length - 1
    while (n > 1 && !fits(rest.slice(0, n))) n -= 1
    let hyphen = ''
    if (isWord && /^\p{L}{6,}\p{P}*$/u.test(rest)) {
      for (let at = n; at > 2 && !hyphen; at -= 1) if (isSyllable(rest, at) && fits(`${rest.slice(0, at)}-`)) [n, hyphen] = [at, '-']
    }
    parts.push(rest.slice(0, n) + hyphen)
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
      // "Claude-Profil" may break behind its own hyphen; a command shows only what is in it.
      for (const [i, piece] of (isMono ? [word] : word.split(/(?<=\p{L}-)(?=\p{L})/u)).entries()) {
        const joined = `${line}${line && i === 0 ? ' ' : ''}${piece}`
        if (line && fits(joined)) line = joined
        else {
          if (line) lines.push(line)
          const parts = chop(piece, fits, !isMono)
          lines.push(...parts.slice(0, -1))
          line = parts.at(-1)
        }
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
  handoff: 'M46 40 H84 L98 54 V104 H46 Z M60 74 H84 M74 62 L86 74 L74 86',
  send: 'M42 72 H100 M78 48 L102 72 L78 96', home: 'M40 72 L72 44 L104 72 M50 66 V100 H94 V66', window: 'M40 48 H104 V96 H40 Z M40 62 H104',
}

const small = text => [28, 25, 22].find(s => width(text, s) <= SIZE - 2 * PAD) ?? 20
// Whether every word stands whole on a line of its own.
const isWhole = (text, size, isMono) => clean(text).split(/\s+|(?<=\p{L}-)(?=\p{L})/u).every(word => width(word, size, isMono) <= SIZE - 2 * PAD)

// A key with one label, as large as it fits; an icon above it when there is one. `dot` colors a bar at the top,
// or the mark before the `note`. A `isTitle` is known by its first words: large ones, then "…".
export function key(label, { icon, bg = C.card, color = C.text, note, isOn = false, dot, isDim = false, isTitle = false } = {}) {
  const ink = isDim ? C.dim : color
  let body = `<rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>`
  if (isOn) body += `<rect x="3" y="3" width="138" height="138" rx="14" fill="none" stroke="${C.coral}" stroke-width="6"/>`
  if (icon) {
    body += `<g transform="translate(14.4 -8) scale(0.8)"><path d="${ICONS[icon]}" fill="${icon === 'stop' ? ink : 'none'}" stroke="${ink}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></g>`
    const size = small(label)
    return svg(body + line(wrap(label, size)[0] ?? '', 72, 126, size, ink, { anchor: 'middle', weight: 700 }))
  }
  const top = dot && !note ? 16 : 6
  const bottom = note ? 106 : 138
  if (dot && !note) body += `<rect x="12" y="6" width="120" height="8" rx="4" fill="${dot}"/>`
  const sizes = isTitle ? [30, 27] : [38, 34, 30, 27, 24, 21]
  const fits = s => wrap(label, s).length * s * 1.14 <= bottom - top
  // Whole words count more than large letters, down to where they get hard to read.
  const size = sizes.find(s => fits(s) && (isWhole(label, s) || s <= 24)) ?? sizes.find(fits) ?? sizes.at(-1)
  let lines = wrap(label, size)
  const room = Math.max(1, Math.floor((bottom - top) / (size * 1.14)))
  if (lines.length > room) {
    let last = lines[room - 1].replace(/-$/, '')
    while (width(`${last}…`, size) > SIZE - 2 * PAD) last = last.slice(0, -1)
    lines = [...lines.slice(0, room - 1), `${last}…`]
  }
  const first = top + (bottom - top - lines.length * size * 1.14) / 2 + size * 0.9
  body += lines.map((l, i) => line(l, 72, first + i * size * 1.14, size, ink, { anchor: 'middle', weight: 700 })).join('')
  if (note) {
    const s = [25, 22].find(s => width(note, s) <= (dot ? 100 : 130)) ?? 20
    if (dot) body += `<circle cx="${(72 - width(note, s) / 2 - 6).toFixed(1)}" cy="121" r="8" fill="${dot}"/>`
    body += line(note, dot ? 82 : 72, 130, s, C.soft, { anchor: 'middle', weight: 600 })
  }
  return svg(body)
}
// Claude's key: a burst of rays, how many chats are at it in the corner, a word below.
const RAYS = [40, 31, 37, 29, 40, 33, 36, 30, 39, 32, 38, 30]
export function claude({ count = 0, note = '', isAlert = false } = {}) {
  const ink = isAlert ? C.bg : C.coral
  const rays = RAYS.map((r, i) => {
    const a = (i / RAYS.length) * 2 * Math.PI - 1.4
    return `M66 62 L${(66 + r * Math.cos(a)).toFixed(1)} ${(62 + r * Math.sin(a)).toFixed(1)}`
  }).join(' ')
  let body = `<rect width="${SIZE}" height="${SIZE}" fill="${isAlert ? C.wait : C.card}"/><path d="${rays}" stroke="${ink}" stroke-width="8" stroke-linecap="round"/>`
  if (count > 0) body += `<circle cx="115" cy="29" r="25" fill="${isAlert ? C.bg : C.work}"/>${line(count, 115, 41, 34, '#fff', { anchor: 'middle', weight: 700 })}`
  if (note) body += line(note, 72, 132, small(note), isAlert ? C.bg : C.text, { anchor: 'middle', weight: 700 })
  return svg(body)
}
export const blank = () => svg(`<rect width="${SIZE}" height="${SIZE}" fill="${C.bg}"/>`)

// Bars for what is used up: { name, percent }.
export function gauge(rows) {
  const color = p => (p >= 90 ? C.failed : p >= 70 ? C.wait : C.done)
  const bar = (y, p) => `<rect x="8" y="${y}" width="128" height="12" rx="6" fill="${C.line}"/><rect x="8" y="${y}" width="${(1.28 * p).toFixed(1)}" height="12" rx="6" fill="${color(p)}"/>`
  const bars = rows.map(({ name, percent }, i) => {
    const p = Math.max(0, Math.min(100, Math.round(percent)))
    if (rows.length === 1) return `${line(name, 72, 34, small(name), C.soft, { anchor: 'middle', weight: 600 })}${line(`${p}%`, 72, 94, 52, C.text, { anchor: 'middle', weight: 700 })}${bar(114, p)}`
    const y = 6 + i * 68
    const size = [30, 27, 24, 21].find(s => width(`${name} ${p}%`, s) <= 128) ?? 19
    return `${line(name, 8, y + 32, size, C.soft, { weight: 600 })}${line(`${p}%`, 136, y + 32, size, C.text, { anchor: 'end', weight: 700 })}${bar(y + 43, p)}`
  })
  return svg(`<rect width="${SIZE}" height="${SIZE}" fill="${C.bg}"/>${bars.join('')}`)
}

// A text over a row of keys, each read from top to bottom like the panels of a comic; what does not fit goes
// over several pages. As large as fits on one page, or as leaves words whole.
export function strip(text, columns, { isMono = false, page = 0, bg = C.bg, color = C.text } = {}) {
  const layOut = size => {
    const pitch = Math.round(size * 1.17)
    const perKey = Math.floor(141 / pitch)
    const lines = wrap(text, size, SIZE - 2 * PAD, isMono)
    const room = perKey * columns
    // With several pages the last line of the last key is their number's.
    return { size, pitch, perKey, lines, room: lines.length <= room ? room : room - 1 }
  }
  const all = (isMono ? [34, 30, 26] : [40, 36, 33, 30]).map(layOut)
  const onePage = all.filter(l => l.lines.length <= l.room)
  const { size, pitch, perKey, lines, room } = onePage.find(l => isMono || isWhole(text, l.size)) ?? onePage.at(-1) ?? all.at(-1)
  const pages = Math.max(1, Math.ceil(lines.length / room))
  const from = (page % pages) * room
  const top = (SIZE - perKey * pitch) / 2 + size * 0.9
  const keys = Array.from({ length: columns }, (_, c) => {
    const own = lines.slice(from + c * perKey, Math.min(from + (c + 1) * perKey, from + room))
    let body = `<rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>${own.map((l, i) => line(l, PAD, top + i * pitch, size, color, { font: isMono ? MONO : SANS, weight: 600 })).join('')}`
    if (pages > 1 && c === columns - 1) body += `<rect x="70" y="108" width="74" height="36" rx="8" fill="${C.coral}"/>${line(`${(page % pages) + 1}/${pages}`, 107, 135, 27, '#fff', { anchor: 'middle', weight: 700 })}`
    return svg(body)
  })
  return { keys, pages }
}
