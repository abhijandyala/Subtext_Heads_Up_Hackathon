// npm run replay -- <scenario>        play into the running app's session now
// npm run replay -- --default <n|none> auto-play <n> whenever a session starts
// npm run replay -- --list
// npm run replay -- --status
// npm run replay -- --dev <start|end|mic_fault_on|mic_fault_off|mic_restart|stats>   (dev remote control)
const base = process.env.GATEWAY_HTTP ?? 'http://localhost:8786'
const args = process.argv.slice(2)

async function call(method: string, path: string) {
  const res = await fetch(`${base}${path}`, { method }).catch(() => null)
  if (!res) {
    console.error(`Fake gateway not reachable at ${base}. Start it with: npm run gateway`)
    process.exit(1)
  }
  const body = await res.text()
  console.log(body)
  if (!res.ok) process.exit(1)
}

if (args[0] === '--list') await call('GET', '/scenarios')
else if (args[0] === '--dev') await call('POST', `/dev?cmd=${encodeURIComponent(args[1] ?? '')}`)
else if (args[0] === '--status') await call('GET', '/status')
else if (args[0] === '--default') await call('POST', `/default?scenario=${encodeURIComponent(args[1] ?? 'none')}`)
else if (args[0]) await call('POST', `/play?scenario=${encodeURIComponent(args[0])}`)
else {
  console.error('usage: npm run replay -- <scenario> | --default <scenario|none> | --list | --status | --dev <cmd>')
  process.exit(1)
}
