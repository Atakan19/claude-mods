// The folder the chats and the Stream Deck share: `sessions/<chat>.json` is written by the mod in `mod/`, one per
// chat of this computer, `inbox/<chat>/` takes the answers. For chats in the cloud the Claude Deck app writes
// the same files and takes all their answers from `inbox/cloud/`.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DIR = path.join(os.homedir(), '.claude-deck')
// A chat says every 10 s that it is there; one silent for longer was closed or crashed.
const GONE_MS = 35_000

const isList = v => Array.isArray(v)
const isRow = v => v && v.v === 1 && typeof v.id === 'string' && /^[\w-]+$/.test(v.id) && isList(v.asks)

// A chat caught in the middle of a write stays as it was: gone for one look, it would take the person's choices along.
const lastRows = new Map()

export function readChats(dir = DIR, now = Date.now()) {
  let names = []
  try {
    names = fs.readdirSync(path.join(dir, 'sessions')).filter(n => n.endsWith('.json'))
  } catch {
    return []
  }
  return names.flatMap(name => {
    const file = path.join(dir, 'sessions', name)
    try {
      const row = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (!isRow(row)) return []
      lastRows.set(file, row)
      if (now - row.beat <= GONE_MS) return [row]
      // Left behind by a chat that ended without a word, days ago.
      if (now - row.beat > 24 * 3600_000) fs.rmSync(file, { force: true })
      return []
    } catch {
      const row = lastRows.get(file)
      return row && fs.existsSync(file) && now - row.beat <= GONE_MS ? [row] : []
    }
  })
}

let count = 0
export function send(chat, order, dir = DIR, now = Date.now()) {
  const isCloud = lastRows.get(path.join(dir, 'sessions', `${chat}.json`))?.cloud === true
  const inbox = path.join(dir, 'inbox', isCloud ? 'cloud' : chat)
  fs.mkdirSync(inbox, { recursive: true })
  count += 1
  const file = path.join(inbox, `${now}-${process.pid}-${count}`)
  // Whole or not at all: the chat reads only names that end in .json.
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ at: now, ...(isCloud ? { chat } : {}), ...order }))
  fs.renameSync(`${file}.tmp`, `${file}.json`)
}

// Whether the Claude Deck app carries the cloud's chats here: `on`, `off`, or null where it was never set up.
export function cloudState(dir = DIR, now = Date.now()) {
  try {
    return now - JSON.parse(fs.readFileSync(path.join(dir, 'cloud.json'), 'utf8')).at < 60_000 ? 'on' : 'off'
  } catch {
    return null
  }
}

const PROMPTS = {
  de: [
    { name: 'Weiter', text: 'Mach weiter.' },
    { name: 'Testen', text: 'Teste das Ergebnis und behebe, was nicht funktioniert.' },
    { name: 'Erklären', text: 'Erklär mir kurz und einfach, was du gerade gemacht hast und wo wir stehen.' },
    { name: 'Commit', text: 'Committe den aktuellen Stand mit einer passenden Nachricht.' },
  ],
  en: [
    { name: 'Go on', text: 'Go on.' },
    { name: 'Test', text: 'Test the result and fix what does not work.' },
    { name: 'Explain', text: 'Explain briefly and simply what you just did and where we stand.' },
    { name: 'Commit', text: 'Commit the current state with a fitting message.' },
  ],
}
// The person's own settings; written once, so there is something to change.
export function readConfig(lang, dir = DIR) {
  const base = { language: PROMPTS[lang] ? lang : 'en', autoSwitch: false, prompts: PROMPTS[lang] ?? PROMPTS.en }
  const file = path.join(dir, 'config.json')
  try {
    if (!fs.existsSync(file)) fs.writeFileSync(file, `${JSON.stringify(base, null, 2)}\n`)
    const own = JSON.parse(fs.readFileSync(file, 'utf8'))
    const prompts = isList(own.prompts) ? own.prompts.filter(p => p && typeof p.name === 'string' && typeof p.text === 'string' && p.text.trim()) : base.prompts
    return { language: PROMPTS[own.language] ? own.language : base.language, autoSwitch: own.autoSwitch === true, prompts: prompts.slice(0, 4) }
  } catch {
    return base
  }
}
export function prepare(dir = DIR) {
  fs.mkdirSync(path.join(dir, 'sessions'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'inbox'), { recursive: true })
}
