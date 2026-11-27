// npm run join -- <out.wav> <file[@from-to seconds]> [file…]
// Joins clips into one 16 kHz mono WAV, e.g. a shared opening plus an alternate ending.
import { writeFileSync } from 'node:fs'
import { SAMPLE_RATE } from '../src/contract'
import { readWav, toWav } from '../src/replay/wav'

const [out, ...parts] = process.argv.slice(2)
if (!out || !parts.length) {
  console.error('usage: npm run join -- <out.wav> <file[@from-to]> [file…]')
  process.exit(1)
}
const chunks = parts.map(p => {
  const [file, range] = p.split('@')
  const pcm = readWav(toWav(file)).pcm16k
  if (!range) return pcm
  const [from, to] = range.split('-').map(Number)
  return pcm.subarray(Math.round(from * SAMPLE_RATE), to ? Math.round(to * SAMPLE_RATE) : pcm.length)
})
const total = chunks.reduce((n, c) => n + c.length, 0)
const data = Buffer.alloc(total * 2)
let o = 0
for (const c of chunks) for (const v of c) data.writeInt16LE(v, (o++) * 2)
const head = Buffer.alloc(44)
head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8)
head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22)
head.writeUInt32LE(SAMPLE_RATE, 24); head.writeUInt32LE(SAMPLE_RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34)
head.write('data', 36); head.writeUInt32LE(data.length, 40)
writeFileSync(out, Buffer.concat([head, data]))
console.log(`wrote ${out} (${(total / SAMPLE_RATE).toFixed(1)} s)`)
