// Developer controls on the phone screen. Temporary: the real phone UI is
// section 3. Plain DOM, no framework.
import type { MicSource } from '../bridge/types'

export interface DevPanelHandlers {
  onStart(source: MicSource): void
  onEnd(): void
  onMicFault(active: boolean): void
}

export interface DevPanel {
  setStatus(text: string): void
  setLevel(dbfs: number): void
  setStats(text: string): void
  setRunning(running: boolean): void
  setFault(active: boolean): void
  /** Appends a line to the event feed (newest at the top, last 40 kept). */
  log(line: string): void
}

export function mountDevPanel(root: HTMLElement, h: DevPanelHandlers): DevPanel {
  root.innerHTML = `
    <div class="dev">
      <div class="row"><strong>Speaking Cues · dev</strong><span id="dev-status">idle</span></div>
      <div class="row">
        <select id="dev-source" aria-label="Mic source">
          <option value="glasses">Glasses mic</option>
          <option value="phone">Phone mic</option>
        </select>
        <button id="dev-start">Start</button>
        <button id="dev-end" disabled>End</button>
      </div>
      <div class="row">
        <label><input type="checkbox" id="dev-fault" /> Simulate mic loss</label>
      </div>
      <div class="meter" aria-label="Mic level"><div id="dev-level"></div></div>
      <pre id="dev-stats">no audio yet</pre>
      <div class="feed-title">Events</div>
      <ol id="dev-feed"></ol>
    </div>`
  const style = document.createElement('style')
  style.textContent = `
    .dev { width: 100%; max-width: 420px; text-align: left; display: grid; gap: 10px; }
    .dev .row { display: flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
    .dev button, .dev select { font: inherit; padding: 8px 12px; border-radius: 8px; border: 1px solid #555; background: #333; color: #e5e5e5; }
    .dev button:disabled { opacity: .4; }
    .dev .meter { height: 10px; background: #333; border-radius: 5px; overflow: hidden; }
    .dev .meter div { height: 100%; width: 0; background: #4ade80; transition: width 80ms linear; }
    .dev pre { white-space: pre-wrap; font-size: 11px; margin: 0; color: #aaa; }
    .dev .feed-title { font-size: 11px; color: #888; text-transform: uppercase; letter-spacing: .05em; }
    .dev ol { list-style: none; margin: 0; padding: 0; font: 11px/1.5 ui-monospace, monospace; color: #ccc; max-height: 40vh; overflow: auto; }`
  document.head.append(style)

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!
  const source = $<HTMLSelectElement>('dev-source')
  const start = $<HTMLButtonElement>('dev-start')
  const end = $<HTMLButtonElement>('dev-end')
  const fault = $<HTMLInputElement>('dev-fault')

  start.onclick = () => h.onStart(source.value as MicSource)
  end.onclick = () => h.onEnd()
  fault.onchange = () => h.onMicFault(fault.checked)

  return {
    setStatus: text => void ($('dev-status').textContent = text),
    setLevel: dbfs => {
      // −60 dBFS → empty, 0 dBFS → full
      const pct = Math.max(0, Math.min(100, ((dbfs + 60) / 60) * 100))
      $('dev-level').style.width = `${pct}%`
    },
    setStats: text => void ($('dev-stats').textContent = text),
    setRunning: running => {
      start.disabled = running
      end.disabled = !running
      source.disabled = running
    },
    setFault: active => void (fault.checked = active),
    log: line => {
      const feed = $('dev-feed')
      const li = document.createElement('li')
      li.textContent = line
      feed.prepend(li)
      while (feed.children.length > 40) feed.lastElementChild?.remove()
    },
  }
}
