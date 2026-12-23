// The way into the Claude window, on Windows: `claude-window.exe` beside this plugin brings it to the front;
// dictation and moving between chats are taken by the person's own claude-ui helper over its pipe, where it runs.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

// Where Windows keeps the shortcut of the Claude Deck app once it is installed.
const SHORTCUTS = path.join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Claude Apps')
const PIPE = '\\\\.\\pipe\\claude-ui'

// Run from a copy outside the plugin: the app deletes the plugin's folder the moment it ended it for an update, and
// fails on a program that still runs in there.
export function startHelper(exe, dir) {
  let child = null
  let hasPipe = false
  let isOver = false
  const isWindows = process.platform === 'win32'

  function open() {
    if (isOver || !isWindows || !fs.existsSync(exe)) return
    const copy = path.join(dir, path.basename(exe))
    try {
      fs.copyFileSync(exe, copy)
    } catch {
      // The one of the plugin before is still ending.
      setTimeout(open, 1_000).unref()
      return
    }
    child = spawn(copy, [], { cwd: os.homedir(), stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    child.stdin.on('error', () => {})
    child.on('error', () => {})
    child.on('exit', () => {
      child = null
      setTimeout(open, 10_000).unref()
    })
  }
  open()

  // A chat in the cloud has an address the Claude app opens; for one of the computer its window comes up.
  const show = chat => {
    if (isWindows && /^session_\w+$/.test(chat ?? '')) return void spawn('explorer.exe', [`claude://claude.ai/code/${chat}`], { stdio: 'ignore' }).on('error', () => {})
    if (!child) throw new Error('no helper')
    child.stdin.write('show\n')
  }
  function checkPipe() {
    if (isWindows) hasPipe = fs.existsSync(PIPE)
  }
  checkPipe()
  const timer = setInterval(checkPipe, 5_000)
  timer.unref()

  return {
    hasWindow: () => hasPipe,
    show,
    openCloud: () => {
      const name = fs.readdirSync(SHORTCUTS).find(n => /^Claude Deck\b.*\.lnk$/.test(n))
      if (!name) throw new Error('Claude Deck is not installed')
      spawn('explorer.exe', [path.join(SHORTCUTS, name)], { stdio: 'ignore' }).on('error', () => {})
    },
    window: command => {
      if (child) show()
      const pipe = net.connect(PIPE, () => pipe.end(`${command}\n`))
      pipe.on('error', () => {})
      pipe.resume()
    },
    stop: () => {
      isOver = true
      child?.kill()
    },
  }
}
