// P0: what this WebView can do, measured where it runs (simulator, phone
// browser, Even app). P2's upload design depends on the answers: does a file
// picker open, does paste work, can pdf.js run (workers + modern JS)?
// The report goes to the laptop (POST /probe) so it can be read there.
import { soon, type KeyValue } from './connection'

export type Check = { name: string; result: 'yes' | 'no' | 'unknown'; detail: string }

export async function automaticChecks(host: KeyValue | null, service: string | null): Promise<Check[]> {
  const out: Check[] = []
  const add = (name: string, ok: boolean | null, detail = '') => out.push({ name, result: ok === null ? 'unknown' : ok ? 'yes' : 'no', detail })
  const w = window as unknown as Record<string, unknown>
  add('Inside the Even app', !!w.flutter_inappwebview, w.flutter_inappwebview ? 'flutter_inappwebview bridge present' : 'no host bridge (browser or simulator)')
  add('File input element', 'files' in HTMLInputElement.prototype, `showPicker: ${'showPicker' in HTMLInputElement.prototype ? 'yes' : 'no'}`)
  add('Clipboard API', typeof navigator.clipboard?.readText === 'function', 'paste into a text box works regardless; this is the API')
  // pdf.js 6 needs a worker and recent JS.
  const features: Record<string, boolean> = {
    'Promise.withResolvers': typeof (Promise as unknown as Record<string, unknown>).withResolvers === 'function',
    'Array.prototype.at': typeof [].at === 'function',
    structuredClone: typeof structuredClone === 'function',
    ReadableStream: typeof ReadableStream === 'function',
    'Map.groupBy': typeof (Map as unknown as Record<string, unknown>).groupBy === 'function',
    OffscreenCanvas: typeof OffscreenCanvas === 'function',
  }
  const missing = Object.entries(features).filter(([, v]) => !v).map(([k]) => k)
  add('JS features pdf.js 6 uses', missing.length === 0, missing.length ? `missing: ${missing.join(', ')} (use pdf.js legacy build)` : 'all present')
  add('Web Worker', await workerRoundTrip(false), 'classic worker from a blob URL')
  add('Module worker', await workerRoundTrip(true), 'module worker from a blob URL')
  let ls: boolean | null = null
  try {
    localStorage.setItem('probe', '1')
    ls = localStorage.getItem('probe') === '1'
    localStorage.removeItem('probe')
  } catch {
    ls = false
  }
  add('Browser localStorage', ls)
  if (host) {
    const v = `p-${Math.random().toString(36).slice(2)}`
    const ok = await soon(
      host.setItem('probe', v).then(() => host.getItem('probe')).then(got => got === v),
      false,
    )
    const inEven = !!(window as unknown as Record<string, unknown>).flutter_inappwebview
    add('Host storage (bridge)', ok, ok ? 'bridge.setLocalStorage works' : inEven ? 'the Even host refused or didn’t answer' : 'no Even host here, so browser storage is used instead')
  } else add('Host storage (bridge)', null, 'no bridge')
  if (service) {
    const t0 = performance.now()
    const ok = await fetch(`${service}/health`)
      .then(r => r.ok)
      .catch(() => false)
    add('Reach the laptop service', ok, `${service} in ${Math.round(performance.now() - t0)} ms`)
  } else add('Reach the laptop service', null, 'not set up')
  return out
}

async function workerRoundTrip(module: boolean): Promise<boolean> {
  try {
    const src = 'self.onmessage = e => self.postMessage(e.data * 2)'
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))
    const worker = new Worker(url, module ? { type: 'module' } : undefined)
    const ok = await new Promise<boolean>(resolve => {
      const t = setTimeout(() => resolve(false), 1500)
      worker.onmessage = e => (clearTimeout(t), resolve(e.data === 42))
      worker.onerror = () => (clearTimeout(t), resolve(false))
      worker.postMessage(21)
    })
    worker.terminate()
    URL.revokeObjectURL(url)
    return ok
  } catch {
    return false
  }
}

export function environment() {
  return {
    user_agent: navigator.userAgent,
    origin: location.origin,
    viewport: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`,
    at: new Date().toISOString(),
  }
}
