// T0 done-when, as a real process: `npm run dev`'s entry point against the fake
// Bot API. Reply to /start, stop with SIGTERM, start again: nothing re-handled.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { copy } from '../src/copy.ts'
import { FakeTelegram } from '../tools/fake-telegram/server.ts'

const TOKEN = '123456:fake-test-token'
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const cleanups: Array<() => unknown> = []
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c()
})

function run(env: Record<string, string>) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'src/main.ts'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, NOTES_ENV_FILE: '/nonexistent', ...env },
  })
  let out = ''
  child.stdout.on('data', d => (out += d))
  child.stderr.on('data', d => (out += d))
  cleanups.push(() => child.exitCode === null && child.kill('SIGKILL'))
  return { child, output: () => out }
}
async function until(what: string, check: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (check()) return
    await sleep(25)
  }
  throw new Error(`timed out: ${what}`)
}
const exited = (c: ChildProcess) => new Promise<number | null>(r => (c.exitCode !== null ? r(c.exitCode) : c.once('exit', code => r(code))))

it('replies to /start, shuts down cleanly and does not re-handle after a restart', async () => {
  const tg = await new FakeTelegram(TOKEN).start()
  const dir = mkdtempSync(join(tmpdir(), 'notes-main-'))
  cleanups.push(() => tg.stop(), () => rmSync(dir, { recursive: true, force: true }))
  const env = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_API_ROOT: tg.url, NOTES_DB: join(dir, 'notes.db'), NOTES_PORT: '0', NOTES_POLL_TIMEOUT_S: '1' }

  const a = run(env)
  await until('polling', () => a.output().includes('polling'))
  tg.text({ id: 501, first_name: 'Adhvik' }, '/start')
  await until('reply', () => tg.sent.length === 1)
  expect(tg.sent[0].text).toBe(copy.welcome)
  a.child.kill('SIGTERM')
  expect(await exited(a.child)).toBe(0)
  expect(existsSync(join(dir, 'notes.db.lock'))).toBe(false)

  const b = run(env)
  await until('polling again', () => b.output().includes('polling'))
  tg.text({ id: 501, first_name: 'Adhvik' }, '/help')
  await until('second reply', () => tg.sent.length === 2)
  await sleep(300)
  expect(tg.sent.map(s => s.text)).toEqual([copy.welcome, copy.help])
  b.child.kill('SIGTERM')
  await exited(b.child)
  const logs = a.output() + b.output()
  expect(logs).not.toContain(TOKEN)
  expect(logs).not.toContain('ExperimentalWarning')
})

it('exits with a clear message when the token is missing', async () => {
  const p = run({ TELEGRAM_BOT_TOKEN: '' })
  expect(await exited(p.child)).toBe(1)
  expect(p.output()).toContain('TELEGRAM_BOT_TOKEN is not set')
})
