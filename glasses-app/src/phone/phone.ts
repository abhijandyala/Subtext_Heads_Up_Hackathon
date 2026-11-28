// Section 3: the phone screens. P0 is the shell: setup, the talk list, a talk
// with its tabs (Material · What AI knows · Conflicts · Team), Live and
// Review placeholders, and the WebView probe. Later cards fill the tabs in.
// Routing is the URL hash, so Back works and nothing reloads the glasses page.
import { ApiError, PhoneApi, type PrepView, type Talk } from './api'
import { acceptableService, acceptableToken, fromSetupLink, loadConnection, saveConnection, type Connection, type KeyValue } from './connection'
import { h, render } from './dom'
import { addSample, materialTab, pasteScreen, SAMPLES, sourceScreen, type MaterialContext, type SampleKind } from './material'
import { beforeStartScreen, liveScreen, startTalk, type LiveContext, type SessionControl } from './live'
import { conflictsTab, outlineTab, waiting, type GlassesControl, type PrepContext } from './prep-screens'
import { reviewScreen } from './review'
import { teamTab } from './team'
import { setupSteps } from './setup-steps'
import { newTalkScreen } from './new-talk'

export type { LiveStatus } from './live'
import { automaticChecks, environment, type Check } from './probe'

export interface PhoneOptions {
  /** The host's persistent storage (bridge). */
  host: KeyValue | null
  /** The talk the glasses are set up for (URL `talk=` / VITE_TALK_ID). */
  glassesTalkId: string
  /** Start / End the glasses session and its live state (main.ts). */
  session?: SessionControl
  /** Show developer links (`?dev=1`). Off for a clean screen on camera. */
  dev?: boolean
  /** A plain browser tab (main.ts): no glasses or microphone, so Start explains instead. */
  noGlasses?: boolean
  /** Put another talk on the glasses (a new one, or one from the list); false while a talk is running. */
  useTalk?: (talkId: string, wearer: string | null) => boolean
}

const TABS = [
  ['material', 'Material'],
  ['outline', 'What AI knows'], // short enough that all four tabs fit a phone
  ['conflicts', 'Conflicts'],
  ['team', 'Team'],
] as const
type Tab = (typeof TABS)[number][0]

export async function mountPhone(root: HTMLElement, opts: PhoneOptions) {
  injectStyles()
  let conn: Connection | null = null
  let notice: string | null = null
  const link = fromSetupLink(location.href)
  if (link.cleaned !== null) history.replaceState(null, '', link.cleaned) // never leave the token in the address bar
  if (link.connection) {
    conn = link.connection
    await saveConnection(opts.host, conn)
    notice = 'This phone is now set up.'
  } else {
    if (link.error) notice = link.error
    conn = await loadConnection(opts.host)
  }
  let api = conn ? new PhoneApi(conn) : null

  const header = h('header', { class: 'ph-head' })
  const main = h('div', { class: 'ph-main' })
  render(root, header, main)

  async function drawHeader() {
    const health = api ? await api.health() : null
    const pill = (text: string, kind: 'ok' | 'warn' | 'off') => h('span', { class: `ph-pill ${kind}` }, text)
    render(
      header,
      h('a', { class: 'ph-brand', href: '#/' }, 'Speaking Cues'),
      h(
        'div',
        { class: 'ph-pills' },
        !api ? pill('Not set up', 'off') : !health ? pill('Laptop offline', 'warn') : pill('Laptop ✓', 'ok'),
        health && (health.assistant === 'connected' ? (health.assistant_simulated ? pill('AI (simulated)', 'warn') : pill('AI ✓', 'ok')) : health.assistant === 'offline' ? pill('AI offline', 'warn') : pill('No AI', 'off')),
      ),
    )
  }

  /** Go to a screen (re-render if it's the one already showing). */
  const go = (hash: string) => (location.hash === hash ? void route() : void (location.hash = hash))
  const ctx = (talkId: string): MaterialContext => ({ api: api!, talkId, go })

  async function route() {
    const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?')
    const parts = path.split('/').map(decodeURIComponent)
    const q = new URLSearchParams(query)
    void drawHeader()
    if (parts[0] === 'probe') return probeScreen()
    if (parts[0] === 'setup' || !api) return setupScreen()
    try {
      if (parts[0] === 'talk' && parts[1]) {
        const c = ctx(parts[1])
        if (parts[2] === 'paste') return await pasteScreen(main, c, parts[3] === 'note' ? 'note' : parts[3] === 'replace' && parts[4] ? { replace: parts[4] } : 'text')
        if (parts[2] === 'source' && parts[3]) return await sourceScreen(main, c, parts[3], q.get('read'), q.get('at'))
        if (parts[2] === 'add' && SAMPLES.includes(parts[3] as SampleKind)) return await addSample(main, c, parts[3] as SampleKind, parts[4] ?? null)
        if (parts[2] === 'before-start') return beforeStartScreen(main, live(), await api!.talk(parts[1]))
        return await talkScreen(parts[1], (TABS.find(t => t[0] === parts[2])?.[0] ?? 'material') as Tab, q.get('flash'))
      }
      if (parts[0] === 'new') return newTalkScreen(main, { api: api!, go, useTalk: opts.useTalk ?? null, running: () => opts.session?.running() ?? false })
      if (parts[0] === 'live') return await liveScreen(main, live())
      if (parts[0] === 'review' && parts[1]) return await reviewScreen(main, { api: api!, go }, parts[1], q.has('at') ? Number(q.get('at')) : null)
      return await talksScreen()
    } catch (err) {
      render(main, errorCard(err))
    }
  }

  /** A setup notice belongs to the screen the link opened, and nowhere else. */
  let noticeHash = location.hash
  function noticeCard() {
    return notice && location.hash === noticeHash ? h('div', { class: 'ph-card ph-notice' }, notice) : null
  }

  function errorCard(err: unknown) {
    const msg = err instanceof ApiError ? err.message : 'Something went wrong loading this screen.'
    return h('div', { class: 'ph-card ph-error' }, h('p', null, msg), h('button', { onclick: () => void route() }, 'Try again'), ' ', h('a', { href: '#/setup' }, 'Setup'))
  }

  // ── setup ────────────────────────────────────────────────────────────────
  function setupScreen() {
    const service = h('input', { type: 'url', placeholder: 'http://192.168.1.20:8790', value: conn?.service ?? '', autocomplete: 'off' })
    const token = h('input', { type: 'password', placeholder: 'phone token', autocomplete: 'off' })
    const msg = h('p', { class: 'ph-muted' })
    render(
      main,
      noticeCard(),
      h(
        'section',
        { class: 'ph-card' },
        h('h2', null, 'Connect this phone to your laptop'),
        h('p', null, 'On the laptop, in ', h('code', null, 'notes-service'), ', run ', h('code', null, 'npm run phone-setup'), ' and open the link it prints (or scan its QR code) on this phone.'),
        h('p', { class: 'ph-muted' }, 'Or paste the two values here:'),
        h('label', null, 'Laptop service address', service),
        h('label', null, 'Phone token', token),
        h(
          'div',
          { class: 'ph-row' },
          h(
            'button',
            {
              class: 'primary',
              onclick: async () => {
                const s = service.value.trim().replace(/\/+$/, '')
                const t = token.value.trim() || conn?.token || ''
                if (!acceptableService(`${s}/`)) return void (msg.textContent = 'That address isn’t this laptop (or https).')
                if (!acceptableToken(t)) return void (msg.textContent = 'That token looks wrong.')
                conn = { service: s, token: t }
                api = new PhoneApi(conn)
                await saveConnection(opts.host, conn)
                location.hash = '#/'
                void route()
              },
            },
            'Connect',
          ),
          conn && h('button', { onclick: async () => (await saveConnection(opts.host, null), (conn = null), (api = null), void route()) }, 'Forget this laptop'),
        ),
        msg,
      ),
      h('p', { class: 'ph-muted' }, h('a', { href: '#/probe' }, 'Check what this phone can do')),
    )
  }

  // ── talks ──────────────────────────────────────────────────────────────────
  async function talksScreen() {
    const all = await api!.talks()
    // The glasses remember a talk this laptop no longer has (a fresh database): use the default one, or the newest.
    if (all.length && !all.some(t => t.talk_id === opts.glassesTalkId) && !opts.session?.running()) {
      const t = all.find(x => x.talk_id === 'talk-demo') ?? all[all.length - 1]
      opts.useTalk?.(t.talk_id, t.wearer_presenter_id)
    }
    // The glasses' talk first, then the newest.
    const talks = all.sort((a, b) => Number(b.talk_id === opts.glassesTalkId) - Number(a.talk_id === opts.glassesTalkId) || b.created_at.localeCompare(a.created_at))
    const preps = await Promise.all(talks.map(t => api!.prep(t.talk_id).catch(() => null)))
    render(
      main,
      noticeCard(),
      h('div', { class: 'ph-row' }, h('h1', null, talks.length ? 'Your talks' : 'Welcome'), talks.length > 0 && h('button', { onclick: () => go('#/new') }, '+ New talk')),
      opts.session?.running() && h('a', { class: 'ph-card ph-row ph-link', href: '#/live' }, h('strong', null, 'A talk is running.'), h('span', null, 'Live ›')),
      talks.length
        ? h('ul', { class: 'ph-list' }, talks.map((t, i) => h('li', null, talkCard(t, preps[i]))))
        : h(
            'section',
            { class: 'ph-card ph-talk' },
            h('p', { class: 'ph-flat' }, 'When you pause mid-talk, your glasses show a few words from your own slides and script, to get you going again.'),
            h(
              'ol',
              { class: 'ph-steps' },
              [
                ['Make a talk', 'Its name, and who wears the glasses'],
                ['Add your slides and script', 'A deck, Word file or text, from this phone'],
                ['Check what AI knows', 'Every point links back to its slide or paragraph'],
                ['Start, and speak', 'Pause about a second and a cue appears'],
              ].map(([label, detail], i) => h('li', { class: `ph-step${i === 0 ? ' next' : ''}` }, h('span', { class: 'ph-step-n', 'aria-hidden': 'true' }, String(i + 1)), h('div', { class: 'ph-step-text' }, h('span', null, label), h('span', { class: 'ph-muted' }, detail)))),
            ),
            h('button', { class: 'primary ph-wide', onclick: () => go('#/new') }, 'Create your first talk'),
          ),
      opts.dev ? h('p', { class: 'ph-muted' }, h('a', { href: '#/live' }, 'Live'), ' · ', h('a', { href: '#/probe' }, 'Phone check'), ' · ', h('a', { href: '#/setup' }, 'Setup')) : talks.length > 0 && h('p', { class: 'ph-muted' }, h('a', { href: '#/live' }, 'Past talks')),
    )
  }

  /** A talk on the home screen: its setup steps, each a link, and one button for the next one. */
  function talkCard(t: Talk, p: PrepView | null) {
    const path = `#/talk/${encodeURIComponent(t.talk_id)}`
    const steps = setupSteps(t, p, t.talk_id === opts.glassesTalkId)
    const next = steps.find(s => s.state !== 'done' && s.state !== 'optional')
    return h(
      'section',
      { class: 'ph-card ph-talk' },
      h('a', { class: 'ph-row ph-link ph-talk-head', href: `${path}/material` }, h('strong', null, t.title), t.talk_id === opts.glassesTalkId && h('span', { class: 'ph-pill ok' }, 'on the glasses')),
      h(
        'ol',
        { class: 'ph-steps' },
        steps.map((s, i) =>
          h(
            'li',
            { class: `ph-step ${s.state}${s === next ? ' next' : ''}` },
            h('span', { class: 'ph-step-n', 'aria-hidden': 'true' }, s.state === 'done' ? '✓' : String(i + 1)),
            h('a', { href: s.href }, h('span', null, s.label), h('span', { class: 'ph-muted' }, s.detail)),
          ),
        ),
      ),
      next && h('button', { class: 'primary ph-wide', onclick: () => go(next.href) }, next.cta),
      t.talk_id !== opts.glassesTalkId && opts.useTalk && h('button', { class: 'ph-wide', onclick: () => useOnGlasses(t) }, 'Use this talk on the glasses'),
    )
  }

  /** The end of the Team tab: delete the talk and everything kept for it. Two taps, like End. */
  function deleteCard(t: Talk) {
    const msg = h('p', { class: 'ph-warn-text', role: 'status' })
    const btn = h('button', { class: 'danger ph-wide' }, 'Delete this talk')
    let armed = false
    btn.addEventListener('click', async () => {
      if (!armed) {
        armed = true
        btn.textContent = `Tap again to delete “${t.title}”`
        setTimeout(() => ((armed = false), (btn.textContent = 'Delete this talk')), 5000)
        return
      }
      if (opts.session?.running() && t.talk_id === opts.glassesTalkId) return void (msg.textContent = 'This talk is running. End it first.')
      btn.disabled = true
      btn.textContent = 'Deleting…'
      try {
        await api!.deleteTalk(t.talk_id)
        notice = `Deleted “${t.title}”.`
        noticeHash = '#/'
        go('#/')
      } catch (err) {
        btn.disabled = false
        btn.textContent = 'Delete this talk'
        msg.textContent = `Couldn’t delete it: ${err instanceof Error ? err.message : String(err)}`
      }
    })
    return h(
      'section',
      { class: 'ph-card' },
      h('h2', null, 'Delete this talk'),
      h('p', { class: 'ph-muted' }, 'Removes its material, outline, decisions, past sessions with their transcripts and reviews, and teammates’ Telegram links. It can’t be undone.'),
      btn,
      msg,
    )
  }

  /** Switch the glasses to this talk, unless one is running. */
  function useOnGlasses(t: Talk): string | null {
    if (opts.session?.running()) return 'A talk is running. End it first, then switch.'
    if (!opts.useTalk?.(t.talk_id, t.wearer_presenter_id)) return 'Couldn’t switch: a talk is running.'
    notice = `The glasses now run “${t.title}”.`
    noticeHash = location.hash
    void route()
    return null
  }

  // ── a talk ─────────────────────────────────────────────────────────────────
  /** Notes on a conflict that survive the redraw after a refused (stale) decision. */
  const conflictNotices = new Map<string, string>()
  let refreshTimer: ReturnType<typeof setTimeout> | null = null
  const live = (): LiveContext => ({ api: api!, go, glassesTalkId: opts.glassesTalkId, session: opts.session ?? null, noGlasses: opts.noGlasses })
  const glasses: GlassesControl = {
    get talkId() {
      return opts.glassesTalkId
    },
    useHere: opts.useTalk ? (t: Talk) => useOnGlasses(t) : undefined,
    running: () => opts.session?.running() ?? false,
    start: () => startTalk(live(), opts.glassesTalkId),
  }

  async function talkScreen(talkId: string, tab: Tab, flash: string | null = null) {
    if (refreshTimer) clearTimeout(refreshTimer)
    const [talk, prep, sources] = await Promise.all([api!.talk(talkId), api!.prep(talkId), api!.sources(talkId)])
    const tabs = h(
      'nav',
      { class: 'ph-tabs' },
      TABS.map(([id, label]) =>
        h('a', { href: `#/talk/${encodeURIComponent(talkId)}/${id}`, class: id === tab ? 'on' : '' }, label, id === 'conflicts' && prep.unresolved ? h('span', { class: 'ph-badge' }, String(prep.unresolved)) : null),
      ),
    )
    const body = h('div', { class: 'ph-tabbody' })
    render(main, h('a', { href: '#/', class: 'ph-back' }, '‹ Talks'), h('h1', null, talk.title), tabs, prep.simulated && h('div', { class: 'ph-sim' }, 'SIMULATED · the assistant’s side is a stand-in until Adhvik’s service is connected'), body)
    const here = location.hash
    const pc: PrepContext = { api: api!, talk, prep, sources, go, glasses, refresh: () => void (location.hash === here && route()) }
    if (tab === 'material') await materialTab(body, ctx(talk.talk_id), flash)
    else if (tab === 'outline') outlineTab(body, pc)
    else if (tab === 'conflicts') conflictsTab(body, pc, conflictNotices)
    else {
      await teamTab(body, pc)
      body.appendChild(deleteCard(talk))
    }
    // While the assistant is working on something, look again shortly, unless the speaker is mid-edit.
    if ((tab === 'outline' || tab === 'conflicts') && waiting(prep))
      refreshTimer = setTimeout(() => {
        if (location.hash === here && !main.querySelector('.ph-editing')) void route()
        else if (location.hash === here) refreshTimer = setTimeout(() => pc.refresh(), 1500)
      }, 1500)
  }

  // ── WebView probe (P0) ─────────────────────────────────────────────────────
  async function probeScreen() {
    const rows = h('tbody')
    const manual: Check[] = []
    const status = h('p', { class: 'ph-muted' }, 'Checking…')
    const fileIn = h('input', { type: 'file', accept: '.pdf,application/pdf,.txt,text/plain', class: 'ph-hidden' })
    const paste = h('textarea', { rows: 2, placeholder: 'Paste any text here' })
    let auto: Check[] = []
    const draw = () =>
      render(
        rows,
        [...auto, ...manual].map(c => h('tr', null, h('td', null, c.name), h('td', { class: `ph-res ${c.result}` }, c.result), h('td', { class: 'ph-muted' }, c.detail))),
      )
    const report = async () => {
      const body = { env: environment(), checks: [...auto, ...manual] }
      if (!api) return void (status.textContent = 'Not set up, so the report stays on this phone.')
      try {
        await api.sendProbe(body)
        status.textContent = 'Report sent to the laptop (GET /probe).'
      } catch (e) {
        status.textContent = e instanceof ApiError ? e.message : 'Couldn’t send the report.'
      }
    }
    const setManual = (c: Check) => {
      const i = manual.findIndex(m => m.name === c.name)
      if (i >= 0) manual[i] = c
      else manual.push(c)
      draw()
      void report()
    }
    fileIn.addEventListener('change', () => {
      const f = fileIn.files?.[0]
      setManual({ name: 'File picker opened and returned a file', result: f ? 'yes' : 'no', detail: f ? `${f.name} · ${f.type || 'no type'} · ${f.size} bytes` : 'nothing chosen' })
    })
    fileIn.addEventListener('cancel', () => setManual({ name: 'File picker opened and returned a file', result: 'no', detail: 'picker opened, then cancelled' }))
    paste.addEventListener('paste', e => {
      const text = e.clipboardData?.getData('text/plain') ?? ''
      setManual({ name: 'Paste into a text box', result: text ? 'yes' : 'no', detail: `${text.length} characters` })
    })
    render(
      main,
      h('a', { href: '#/', class: 'ph-back' }, '‹ Back'),
      h('h1', null, 'Phone check'),
      h('p', { class: 'ph-muted' }, 'What this screen can do. The report goes to the laptop so the upload design can rely on it.'),
      h('table', { class: 'ph-table' }, rows),
      h('div', { class: 'ph-row' }, h('button', { class: 'primary', onclick: () => fileIn.click() }, 'Try picking a PDF'), fileIn),
      paste,
      status,
    )
    auto = await automaticChecks(opts.host, conn?.service ?? null)
    draw()
    await report()
  }

  addEventListener('hashchange', () => void route())
  await route()
  return { refresh: () => route() }
}

function injectStyles() {
  if (document.getElementById('ph-style')) return
  const style = h('style', { id: 'ph-style' })
  style.textContent = `
    .ph-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 4px 0 12px; }
    .ph-brand { font-weight: 600; color: #e5e5e5; text-decoration: none; }
    .ph-pills { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
    .ph-pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #3a3a3a; color: #bbb; white-space: nowrap; justify-self: start; }
    .ph-pill.ok { background: #16351f; color: #86efac; }
    .ph-pill.warn { background: #3b2f12; color: #fcd34d; }
    .ph-main { display: grid; gap: 12px; }
    .ph-main h1 { font-size: 22px; margin: 4px 0; }
    .ph-main h2 { font-size: 17px; margin: 0 0 8px; }
    .ph-card { display: grid; gap: 6px; background: #2d2d2d; border: 1px solid #3a3a3a; border-radius: 12px; padding: 12px 14px; color: #e5e5e5; }
    .ph-card > p { margin: 0; }
    .ph-link { text-decoration: none; }
    .ph-notice { border-color: #2f6b3f; }
    .ph-error { border-color: #7f3b3b; }
    .ph-sim { font-size: 11px; letter-spacing: .04em; color: #fcd34d; background: #3b2f12; border-radius: 8px; padding: 6px 10px; }
    .ph-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .ph-row { display: flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
    .ph-muted { color: #9a9a9a; font-size: 13px; margin: 0; }
    .ph-preview { margin: 0; font-size: 13px; color: #cfcfcf; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .ph-back { color: #9a9a9a; text-decoration: none; font-size: 14px; }
    .ph-tabs { display: flex; gap: 2px; overflow-x: auto; border-bottom: 1px solid #3a3a3a; }
    .ph-tabs a { flex: 1 0 auto; text-align: center; padding: 8px 6px; color: #9a9a9a; text-decoration: none; white-space: nowrap; border-bottom: 2px solid transparent; font-size: 14px; }
    .ph-tabs a.on { color: #e5e5e5; border-color: #4ade80; }
    .ph-badge { margin-left: 6px; background: #b45309; color: #fff; border-radius: 999px; padding: 0 6px; font-size: 11px; }
    .ph-main a { color: #86efac; }
    .ph-main button, .ph-main input, .ph-main textarea { font: inherit; border-radius: 8px; border: 1px solid #555; background: #333; color: #e5e5e5; padding: 8px 12px; }
    .ph-main button.primary { background: #4ade80; color: #10240f; border-color: #4ade80; font-weight: 600; }
    .ph-main label { display: grid; gap: 4px; font-size: 13px; color: #bbb; }
    .ph-main textarea { width: 100%; box-sizing: border-box; }
    .ph-hidden { display: none; }
    .ph-start { justify-content: flex-start; }
    .ph-ok { margin: 0; font-size: 13px; color: #86efac; }
    .ph-ok:empty { display: none; }
    .ph-warn-text { margin: 0; font-size: 13px; color: #fcd34d; }
    .ph-warn-text:empty { display: none; }
    .ph-grid { display: grid; gap: 8px; }
    .ph-points { list-style: none; margin: 4px 0 0; padding: 0; display: grid; gap: 10px; }
    .ph-point { display: grid; gap: 4px; border-top: 1px solid #3a3a3a; padding-top: 8px; }
    .ph-chips { display: flex; gap: 6px; flex-wrap: wrap; }
    .ph-chip { font-size: 12px; background: #1f2b22; color: #bbf7d0; border-radius: 6px; padding: 1px 6px; }
    .ph-main a.ph-source { font-size: 12px; color: #9ad9b0; text-decoration: none; }
    .ph-readback { display: grid; gap: 6px; background: #262f29; border: 1px solid #2f6b3f; border-radius: 10px; padding: 10px; }
    .ph-option { display: grid; gap: 4px; border: 1px solid #3a3a3a; border-radius: 10px; padding: 8px 10px; }
    .ph-value { font-size: 22px; font-weight: 600; }
    .ph-main button.ph-big { font-size: 17px; padding: 10px 22px; }
    .ph-actions { gap: 16px; }
    .ph-center { text-align: center; justify-items: center; }
    .ph-flat { margin: 0; }
    .ph-clock { font-size: 44px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .ph-dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0; font-size: 14px; }
    .ph-dl dt { color: #9a9a9a; } .ph-dl dd { margin: 0; } .ph-dl dd.ok { color: #86efac; } .ph-dl dd.warn { color: #fcd34d; }
    .ph-meter { height: 8px; background: #333; border-radius: 4px; overflow: hidden; }
    .ph-meter div { height: 100%; width: 0; background: #4ade80; transition: width 120ms linear; }
    .ph-lensbox { display: grid; gap: 2px; background: #0b130e; border: 1px solid #1f3a28; border-radius: 12px; padding: 10px 14px; color: #86efac; font-size: 14px; }
    .ph-lens-cue { font-size: 17px; } .ph-lens-cue.empty { font-size: 14px; color: #9a9a9a; } .ph-lens-mate { color: #bbf7d0; }
    .ph-main button.ph-wide { width: 100%; }
    .ph-items { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 14px; }
    .ph-main a.ph-time, .ph-time { font-variant-numeric: tabular-nums; font-size: 12px; color: #86efac; background: #1f2b22; border-radius: 6px; padding: 1px 6px; text-decoration: none; margin-right: 4px; }
    .ph-transcript { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; font-size: 14px; }
    .ph-line { display: grid; grid-template-columns: auto auto 1fr; gap: 6px; align-items: baseline; padding: 4px; border-radius: 8px; }
    .ph-line.gap { background: #3b2f12; }
    .ph-line.ph-here { outline: 1px solid #4ade80; }
    .ph-unit.ph-here { border: 1px solid #4ade80; }
    .ph-who { color: #9a9a9a; font-size: 12px; }
    .ph-main button.ph-linkish { background: none; border: none; color: #86efac; padding: 0; justify-self: start; text-align: left; }
    .ph-main button.danger { border-color: #7f3b3b; color: #fca5a5; }
    .ph-unit-text { margin: 0; white-space: pre-wrap; font-size: 14px; color: #d6d6d6; }
    .ph-unit.image_only { border-color: #5a4a1f; }
    .ph-unit.empty { opacity: .75; }
    .ph-main details summary { cursor: pointer; }
    .ph-more summary { color: #86efac; font-size: 13px; padding: 4px 0; } .ph-more p { color: #bdbdbd; font-size: 13px; }
    .ph-main .ph-row input { flex: 1; min-width: 0; }
    .ph-main select { font: inherit; border-radius: 8px; border: 1px solid #555; background: #333; color: #e5e5e5; padding: 8px 10px; }
    .ph-main label.ph-inline { display: flex; align-items: center; gap: 6px; color: #d6d6d6; font-size: 14px; }
    .ph-main .ph-row input[type=radio], .ph-main .ph-row input[type=checkbox] { flex: none; }
    .ph-main .ph-row input.ph-secs { flex: none; width: 5.5em; }
    .ph-sec-title { flex: 1 1 40%; min-width: 0; font-size: 14px; }
    .ph-qr { width: 200px; height: 200px; background: #fff; border-radius: 8px; padding: 8px; }
    .ph-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .ph-table td { border-top: 1px solid #3a3a3a; padding: 6px 4px; vertical-align: top; }
    .ph-tabbody { display: grid; gap: 12px; }
    .ph-talk { gap: 10px; }
    .ph-talk-head strong { font-size: 17px; color: #86efac; }
    .ph-steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
    .ph-step { display: grid; grid-template-columns: 26px 1fr; gap: 10px; align-items: start; padding: 6px 0; }
    .ph-step a { display: grid; gap: 1px; text-decoration: none; color: #e5e5e5 !important; font-size: 15px; }
    .ph-step .ph-muted { font-size: 12px; }
    .ph-step-text { display: grid; gap: 1px; font-size: 15px; color: #e5e5e5; }
    .ph-step-n { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 600; background: #3a3a3a; color: #bbb; }
    .ph-step.done .ph-step-n { background: #16351f; color: #86efac; }
    .ph-step.done a > span:first-child { color: #bdbdbd; }
    .ph-step.waiting .ph-step-n { background: #3b2f12; color: #fcd34d; }
    .ph-step.next .ph-step-n { background: #4ade80; color: #10240f; }
    .ph-step.next a > span:first-child { font-weight: 600; }
    .ph-res.yes { color: #86efac; } .ph-res.no { color: #fca5a5; } .ph-res.unknown { color: #9a9a9a; }
    code { background: #333; border-radius: 4px; padding: 0 4px; }
  `
  document.head.appendChild(style)
}
