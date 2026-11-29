// Rehearse mode's lens vs the simulator, pixel by pixel. The same page and text go to the simulator
// (probe.html) and to the in-browser renderer (headless Chrome); the two images are compared.
//   npx evenhub-simulator 'http://localhost:5173/probe.html?probe=ws://localhost:8811' --automation-port 9898
//   npm run lens:mirror-check
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { lensPage, SLOTS } from '../../src/lens/layout'
import { connectProbe } from './probe-server'
import { decodePng } from './png'

const OUT = fileURLToPath(new URL('../../../evidence/rehearse/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const CASES: Array<Record<'label' | 'cue' | 'mate' | 'status', string>> = [
  { label: 'ANSWER · SLIDE 3', cue: 'Paying customers · 30 customers', mate: 'Adhvik · Slow down and look at the judges', status: 'Listening' },
  { label: 'SKIPPED · SLIDE 3', cue: 'WHEN YOU LOSE YOUR PLACE · skipped point', mate: ' ', status: '20 s left · move to the ask' },
  { label: 'NEXT · DECK · SLIDE 4', cue: 'First customer · 48 hours, $30/month', mate: 'Teammate · Mention the pilot (Q3)', status: 'Mic disconnected' },
  { label: 'ANSWER · NOTES · PARA 6', cue: '“How much?” · €1,200 – 3×/week… 98%', mate: 'Sam · Don’t forget: Q&A + demo!', status: 'Time up · wrap up now' },
  { label: 'BACK TO · SLIDE 7', cue: 'Your Yearly AVATAR plan · Type/Wave tally', mate: 'Zoë · jump to “Join”, keep eye contact', status: '1 min 05 s left · move to The ask' },
]

const probe = await connectProbe({ port: 8811, simUrl: 'http://127.0.0.1:9898', timeoutMs: 60_000 })
await probe.page(lensPage().slots)
const sim: Uint8Array[] = []
for (const c of CASES) {
  await probe.set(c, { label: SLOTS.label.brightness, cue: SLOTS.cue.brightness, mate: SLOTS.mate.brightness, status: SLOTS.status.brightness })
  sim.push(await probe.screenshotPng(250))
}
await probe.close()

const PORT = 9335
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}../../glasses-app/tools/rehearse-run-out/mirror-profile`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
let target: any
for (let i = 0; i < 40 && !target; i++) (await sleep(250), (target = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()).then((l: any[]) => l.find(t => t.type === 'page')).catch(() => null)))
const ws = new WebSocket(target.webSocketDebuggerUrl)
let id = 0
const pending = new Map<number, (v: any) => void>()
ws.onmessage = e => { const m = JSON.parse(String(e.data)); pending.get(m.id)?.(m) }
await new Promise(r => (ws.onopen = r))
const cdp = (method: string, params: object = {}) => new Promise<any>(r => (pending.set(++id, r), ws.send(JSON.stringify({ id, method, params }))))
await cdp('Page.navigate', { url: 'http://localhost:5173/probe.html?probe=ws://localhost:1' })
await sleep(2500)

let worst = 0
const lines: string[] = ['# Rehearse lens vs the simulator', '', `Run: ${new Date().toISOString()}`, '', '| case | pixels that differ (alpha > 24) | max alpha difference |', '|---|---|---|']
for (const [n, c] of CASES.entries()) {
  const slots = lensPage().slots.map(s => ({ spec: s, text: c[s.name as keyof typeof c], brightness: SLOTS[s.name as keyof typeof SLOTS].brightness }))
  const res = await cdp('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const { g2Lens } = await import('/src/phone/g2-lens.ts')
      const slots = ${JSON.stringify(slots)}
      const el = g2Lens({ slots: () => slots, onChange: () => () => {}, input: () => {} })
      document.body.append(el)
      await new Promise(r => setTimeout(r, 600))
      const url = el.querySelector('canvas').toDataURL('image/png')
      el.remove()
      return url
    })()`,
  })
  const mine = Buffer.from(String(res.result.result.value).split(',')[1], 'base64')
  const a = decodePng(sim[n])
  const b = decodePng(new Uint8Array(mine))
  let diff = 0
  let max = 0
  for (let i = 3; i < a.data.length; i += 4) {
    const d = Math.abs(a.data[i] - b.data[i])
    if (d > 24) diff++
    max = Math.max(max, d)
  }
  worst = Math.max(worst, diff)
  writeFileSync(`${OUT}mirror-${n + 1}-simulator.png`, sim[n])
  writeFileSync(`${OUT}mirror-${n + 1}-rehearse.png`, mine)
  lines.push(`| ${n + 1}. ${c.cue} | ${diff} of ${576 * 288} | ${max} |`)
  console.log(`case ${n + 1}: ${diff} pixels differ, max alpha diff ${max}`)
}
writeFileSync(`${OUT}mirror-check.md`, lines.join('\n') + '\n')
chrome.kill()
console.log(worst === 0 ? 'IDENTICAL to the simulator' : `worst case: ${worst} pixels differ`)
process.exit(0)
