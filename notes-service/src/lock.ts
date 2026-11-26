// T0: exactly one process may poll a bot token. A second poller makes
// Telegram return 409 and updates get lost, so refuse to start instead.
import { closeSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs'

export class LockHeld extends Error {}
const held = new Set<string>() // locks this process holds (a second copy in-process is refused too)

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Take `<path>` (pid inside). A lock left by a dead process is taken over. */
export function takeLock(path: string): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, 'wx')
      writeSync(fd, String(process.pid))
      closeSync(fd)
      held.add(path)
      let released = false
      return () => {
        if (released) return
        released = true
        held.delete(path)
        rmSync(path, { force: true })
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      const pid = Number(readFileSync(path, 'utf8').trim())
      if (held.has(path) || (pid && pid !== process.pid && alive(pid))) {
        throw new LockHeld(`another notes-service (pid ${pid}) already owns this bot's database (${path}). Stop it first: two pollers lose notes.`)
      }
      rmSync(path, { force: true }) // stale
    }
  }
  throw new LockHeld(`could not take ${path}`)
}
