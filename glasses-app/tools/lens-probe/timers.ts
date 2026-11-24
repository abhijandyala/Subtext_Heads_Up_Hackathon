// Measures real timer and write durations inside the simulator WebView.
import { connectProbe } from './probe-server'
const probe = await connectProbe({ timeoutMs: 20000 })
await probe.eval('lens', 'page')
console.log(JSON.stringify((await probe.eval('probe', 'timers')).ok, null, 1))
await probe.close()
process.exit(0)
