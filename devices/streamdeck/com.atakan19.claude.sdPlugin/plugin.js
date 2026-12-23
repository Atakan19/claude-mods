// Started by the Stream Deck app with the port to call back on. No packages: Node's own WebSocket is enough.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp } from './lib/app.js'
import { cloudState, DIR, prepare, readChats, readConfig, send } from './lib/chats.js'
import { startHelper } from './lib/helper.js'

const args = Object.fromEntries(process.argv.slice(2).flatMap((a, i, all) => (a.startsWith('-') ? [[a.slice(1), all[i + 1]]] : [])))
const info = JSON.parse(args.info ?? '{}')
const here = path.dirname(fileURLToPath(import.meta.url))
const lang = String(info.application?.language ?? 'en').slice(0, 2)
prepare()

let config = readConfig(lang)
const socket = new WebSocket(`ws://127.0.0.1:${args.port}`)
const helper = startHelper(path.join(here, 'bin', 'claude-window.exe'), DIR)
const app = createApp({
  emit: message => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message)),
  uuid: args.pluginUUID,
  lang: config.language,
  look: () => readChats(),
  order: (chat, order) => send(chat, order),
  config: () => config,
  cloud: () => cloudState(),
  helper,
})

socket.addEventListener('open', () => {
  socket.send(JSON.stringify({ event: args.registerEvent, uuid: args.pluginUUID }))
  app.start(info)
  setInterval(() => app.tick(), 250)
  setInterval(() => (config = readConfig(lang)), 5_000)
})
socket.addEventListener('message', e => {
  try {
    app.onMessage(JSON.parse(e.data))
  } catch (error) {
    fs.appendFileSync(path.join(DIR, 'streamdeck.log'), `${new Date().toISOString()} ${error?.stack ?? error}\n`)
  }
})
const end = () => {
  helper.stop()
  process.exit(0)
}
socket.addEventListener('close', end)
socket.addEventListener('error', end)
