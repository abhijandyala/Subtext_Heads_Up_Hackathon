// Section 3: a throwaway backend for trying the phone screens without touching
// your real bot's database. Its own notes-service (fake Telegram, temp
// database, port 8796) relays prep to ws://localhost:8787/prep: the real
// speech service (`npm start` in speech-service/). For the simulated stand-in
// instead: SANDBOX_PREP_URL=ws://localhost:8786/prep with `npm run gateway`.
// The sample deck and script are already added to the demo talk.
//   npm run phone-sandbox     → prints a setup link for this laptop's browser or simulator
// Ctrl+C deletes the sandbox. Open `npm run phone-setup -- --local` (notes-service) afterwards to go back.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pasteToUnits, pdfToUnits, type PdfLib } from '../src/phone/extract'

const PORT = Number(process.env.SANDBOX_PORT ?? 8796)
const fixtures = fileURLToPath(new URL('../public/fixtures/', import.meta.url))
const { startService } = await import('../../notes-service/src/service.ts')
const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
const tg = await new FakeTelegram('123456:fake-test-token').start()
const dir = mkdtempSync(join(tmpdir(), 'phone-sandbox-'))
const svc = await startService(
  { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dir, 'n.db'), port: PORT, pollTimeoutS: 1, prepUrl: process.env.SANDBOX_PREP_URL ?? 'ws://localhost:8787/prep' },
  { log: l => (l.includes('[prep]') || l.includes('[api]') ? console.log(l) : undefined) },
)
const post = (path: string, body: unknown) =>
  fetch(`http://127.0.0.1:${PORT}${path}`, { method: 'POST', headers: { authorization: `Bearer ${svc.ownerToken}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfLib
await post('/talks/talk-demo/sources', { name: 'Sample pitch deck', format: 'pdf', units: await pdfToUnits(new Uint8Array(readFileSync(`${fixtures}pitch-deck.pdf`)), lib) })
await post('/talks/talk-demo/sources', { name: 'Sample script', format: 'text', units: pasteToUnits(readFileSync(`${fixtures}script.txt`, 'utf8')) })

const link = `http://localhost:5173/?${new URLSearchParams({ autostart: '0', service: `http://localhost:${PORT}`, phone_token: svc.ownerToken })}#/talk/talk-demo/outline`
console.log(`\nSandbox ready (assistant: ${svc.health().assistant}). Open:\n\n${link}\n\nCtrl+C to stop and delete it.`)
const stop = async () => {
  await svc.stop()
  await tg.stop()
  rmSync(dir, { recursive: true, force: true })
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())
