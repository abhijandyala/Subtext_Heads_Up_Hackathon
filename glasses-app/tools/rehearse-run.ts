// Rehearse mode, end to end, with real audio: a spoken talk (macOS `say`) is headless Chrome's microphone.
// Chrome opens the phone screen in a plain tab (no Even app, no simulator), so the app is in rehearse mode.
// It presses the big Rehearse button on the Start tab and watches the Live lens for cues, then Ends.
// Needs the main stack (npm run demo:up) and Google Chrome.  Usage: npx tsx tools/rehearse-run.ts <phone link> <talk id>
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [link, talk] = process.argv.slice(2)
if (!link || !talk) throw new Error('usage: rehearse-run.ts <phone link> <talk id>')
const OUT = join(import.meta.dirname, 'rehearse-run-out')
mkdirSync(OUT, { recursive: true })
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PORT = 9333

// The talk, with real pauses where the speaker loses their place ([[slnc ms]] is silence).
const SPEECH = [
  'Hi everyone. This is Subtext. [[slnc 900]]',
  'Subtext is a presentation companion that gives Rokid Glasses users the right cue at the right moment. [[slnc 1500]]',
  'Even when speakers know their material, losing their place makes them look down and break eye contact. [[slnc 1500]]',
  'So when you lose your place, um, [[slnc 6000]]',
  'right. Subtext checks the outline for a skipped point, and shows one cue in the lens. The cue disappears once you keep going. [[slnc 1500]]',
  'During a team pitch, a partner can send a short reminder straight to your glasses. [[slnc 6000]]',
  'After the talk, the phone shows a summary, and compares what you said with the outline. Thank you. [[slnc 8000]]',
].join(' ')
const raw = join(OUT, 'say.wav')
execFileSync('say', ['-v', 'Samantha', '-r', '175', '-o', raw, '--data-format=LEI16@48000', SPEECH])
// `say` puts a JUNK chunk before "fmt "; Chrome's fake mic reads only a plain header. Rewrite it: 48 kHz mono s16le.
const src = readFileSync(raw)
let at = 12
while (src.toString('ascii', at, at + 4) !== 'data') at += 8 + src.readUInt32LE(at + 4)
const pcm = src.subarray(at + 8, at + 8 + src.readUInt32LE(at + 4))
const head = Buffer.alloc(44)
head.write('RIFF', 0), head.writeUInt32LE(36 + pcm.length, 4), head.write('WAVEfmt ', 8), head.writeUInt32LE(16, 16), head.writeUInt16LE(1, 20), head.writeUInt16LE(1, 22)
head.writeUInt32LE(48000, 24), head.writeUInt32LE(96000, 28), head.writeUInt16LE(2, 32), head.writeUInt16LE(16, 34), head.write('data', 36), head.writeUInt32LE(pcm.length, 40)
const wav = join(OUT, 'talk.wav')
writeFileSync(wav, Buffer.concat([head, pcm]))

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(OUT, 'profile')}`, '--window-size=393,852',
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`,
  '--disable-features=AudioServiceSandbox', // the sandboxed audio service can't open the file
  '--autoplay-policy=no-user-gesture-required', 'about:blank',
], { stdio: 'ignore' })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

let ws: WebSocket
let seq = 0
const pending = new Map<number, (v: any) => void>()
const cdp = (method: string, params: object = {}) => new Promise<any>(r => (pending.set(++seq, r), ws.send(JSON.stringify({ id: seq, method, params }))))
const evaluate = async (expr: string) => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value
const shot = async (name: string) => writeFileSync(join(OUT, name), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const log: string[] = []
const say = (s: string) => (console.log(s), log.push(s))

try {
  let target: any
  for (let i = 0; i < 40 && !target; i++) {
    await sleep(250)
    target = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()).then((l: any[]) => l.find(t => t.type === 'page')).catch(() => null)
  }
  ws = new WebSocket(target.webSocketDebuggerUrl)
  ws.onmessage = e => { const m = JSON.parse(String(e.data)); pending.get(m.id)?.(m); pending.delete(m.id) }
  await new Promise(r => (ws.onopen = r))
  await cdp('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 2, mobile: true })
  await cdp('Page.navigate', { url: `${link.split('#')[0]}#/talk/${talk}/start` })
  await sleep(3500)
  const text = () => evaluate(`document.querySelector('.ph-main')?.innerText ?? ''`)
  if (/Use this talk/.test(await text())) (await evaluate(`document.querySelector('.ph-orb').click()`), await sleep(1500))
  await shot('1-start.png')
  say(`Start tab: ${(await text()).replace(/\s+/g, ' ').slice(0, 160)}`)
  await evaluate(`document.querySelector('.ph-orb').click()`)
  const cues = new Set<string>()
  let tapped = false
  let micOk = false
  for (let t = 0; t < 75; t++) {
    await sleep(1000)
    // The lens as the glasses got it: the G2 canvas lists what's drawn (label. cue. mate. status).
    const s = await evaluate(`({ hash: location.hash, lens: document.querySelector('.g2-canvas')?.getAttribute('aria-label') ?? '', mic: document.querySelector('.ph-dl')?.innerText ?? '', level: document.querySelector('.ph-meter > div')?.style.width ?? '' })`)
    s.cue = String(s.lens).replace(/^On the glasses: /, '').split('. ').slice(0, 2).join(' / ')
    // Temple controls: a tap hides the cue, a double tap brings it back (as on the glasses).
    if (cues.size === 2 && !tapped) {
      tapped = true
      const before = s.lens
      await evaluate(`[...document.querySelectorAll('.g2-ctl')].find(b => b.textContent === 'Tap').click()`)
      await sleep(700)
      const hidden = await evaluate(`document.querySelector('.g2-canvas').getAttribute('aria-label')`)
      await shot('2b-after-tap.png')
      await evaluate(`[...document.querySelectorAll('.g2-ctl')].find(b => b.textContent === 'Double tap').click()`)
      await sleep(700)
      const back = await evaluate(`document.querySelector('.g2-canvas').getAttribute('aria-label')`)
      say(`Tap: ${before !== hidden ? 'hid the cue' : 'NO CHANGE'} (${hidden}) · Double tap: ${back !== hidden ? 'brought it back' : 'NO CHANGE'} (${back})`)
    }
    if (/listening/.test(s.mic)) micOk = true
    if (s.cue && !cues.has(s.cue)) (cues.add(s.cue), say(`${t}s cue on the lens: ${s.cue}`), await sleep(900), await shot(`2-cue-${cues.size}.png`))
    if (t % 10 === 0) say(`${t}s ${s.hash} mic: ${s.mic.replace(/\s+/g, ' ').trim()} · level ${s.level}`)
  }
  await shot('3-live.png')
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'End')?.click()`)
  await sleep(300)
  await evaluate(`[...document.querySelectorAll('button')].find(b => /Tap again/.test(b.textContent))?.click()`)
  await sleep(6000)
  await shot('4-review.png')
  const review = String(await text())
  say(`Review: ${review.replace(/\s+/g, ' ').slice(0, 900)}`)
  say(`RESULT mic heard: ${micOk ? 'yes' : 'no'} · cues: ${cues.size} · transcript: ${/Subtext/i.test(review) ? 'yes' : 'no'}`)
} finally {
  writeFileSync(join(OUT, 'run.log'), log.join('\n') + '\n')
  chrome.kill()
}
