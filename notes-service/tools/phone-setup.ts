// Section 3 P0: the one-time link that connects a phone (or the simulator, or a
// browser) to this laptop's service. It carries the owner token, so it is
// printed only here and the page removes it from its address bar on open.
//   npm run phone-setup            → a link + QR for a phone on the same Wi-Fi
//   npm run phone-setup -- --local → a link for the simulator / a browser on this laptop
//   npm run phone-setup -- --vite http://192.168.1.20:5173 --no-qr
import { networkInterfaces } from 'node:os'
import { parseArgs } from 'node:util'
import QRCode from 'qrcode'
import { loadConfig, loadEnvFile } from '../src/config.ts'
import { Store } from '../src/store.ts'

const { values: a } = parseArgs({
  options: {
    local: { type: 'boolean', default: false },
    vite: { type: 'string' },
    'no-qr': { type: 'boolean', default: false },
  },
})

/** The laptop's address on the local network (private IPv4 only). */
function lanAddress(): string | null {
  for (const list of Object.values(networkInterfaces()))
    for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)) return i.address
  return null
}

loadEnvFile(process.env.NOTES_ENV_FILE ?? '.env')
const config = loadConfig()
const store = new Store(config.dbPath)
const token = config.ownerToken ?? store.getKv('owner_token')
store.close()
if (!token) {
  console.error('No phone token yet: run `npm run dev` once first.')
  process.exit(1)
}

const host = a.local ? 'localhost' : lanAddress()
if (!host) {
  console.error('No Wi-Fi/LAN address found. Connect to a network, or use --local for the simulator.')
  process.exit(1)
}
const vite = (a.vite ?? `http://${host}:5173`).replace(/\/+$/, '')
const service = `http://${host}:${config.port}`
const link = `${vite}/?${new URLSearchParams({ service, phone_token: token })}`

console.log(`\nOpen this on the ${a.local ? 'simulator or a browser on this laptop' : 'phone (same Wi-Fi as this laptop)'}:\n\n${link}\n`)
if (!a.local && !a['no-qr']) console.log(await QRCode.toString(link, { type: 'terminal', small: true }))
if (!a.local) {
  const vitePort = new URL(vite).port || '5173'
  console.log('For a phone, both servers must listen on the network, not just this laptop:')
  console.log(`  notes-service:  NOTES_HOST=0.0.0.0 NOTES_CORS_ORIGINS=${new URL(vite).origin} npm run dev`)
  console.log(`  glasses-app:    npm run dev -- --host 0.0.0.0 --port ${vitePort}`)
  console.log('The link holds the phone token: open it only on your own phone. The page removes it from the address bar.\n')
}
