// The way into the Claude window, on Windows: `claude-window.exe` beside this plugin sees and presses the buttons
// of a permission dialog, which reaches cloud chats too; dictation and moving between chats are taken by the
// person's own claude-ui helper over its pipe, where it runs.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'

const PIPE = '\\\\.\\pipe\\claude-ui'

export function startHelper(exe, onButtons) {
  let child = null
  let hasPipe = false
  let isOver = false
  const isWindows = process.platform === 'win32'

  function open() {
    if (isOver || !isWindows || !fs.existsSync(exe)) return
    child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    let rest = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', text => {
      const lines = (rest + text).split('\n')
      rest = lines.pop()
      for (const line of lines) {
        try {
          const list = JSON.parse(line)
          if (Array.isArray(list)) onButtons(list.filter(b => typeof b === 'string').slice(0, 9))
        } catch {}
      }
    })
    child.stdin.on('error', () => {})
    child.on('error', () => {})
    child.on('exit', () => {
      child = null
      onButtons([])
      setTimeout(open, 10_000).unref()
    })
  }
  open()

  const say = line => {
    if (!child) throw new Error('no helper')
    child.stdin.write(`${line.replace(/[\r\n]/g, ' ')}\n`)
  }
  function checkPipe() {
    if (isWindows) hasPipe = fs.existsSync(PIPE)
  }
  checkPipe()
  const timer = setInterval(checkPipe, 5_000)
  timer.unref()

  return {
    hasWindow: () => hasPipe,
    show: () => say('show'),
    click: label => say(`click ${label}`),
    window: command => {
      if (child) say('show')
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
