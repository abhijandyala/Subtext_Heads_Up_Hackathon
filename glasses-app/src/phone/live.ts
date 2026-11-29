// Section 3 P7: before Start, the live screen, and End.
// The glasses session itself is main.ts's (section 1); this screen starts and
// ends it and shows its state twice a second. Nothing here touches the lens.
import type { PhoneApi, SessionSummary, Talk } from './api'
import { h, render } from './dom'
import { lensPreview, typeIn } from './look'
import { g2Lens, type LensMirror } from './g2-lens'

export interface LiveStatus {
  running: boolean
  sessionId: string | null
  elapsedMs: number
  micSource: 'glasses' | 'phone'
  levelDbfs: number
  /** 'listening', 'mic_disconnected', or 'off' when nothing runs. */
  mic: string
  /** Link to the assistant's service. */
  gateway: string
  /** Telegram notes relay. */
  notes: string
  lastNote: string
  cue: string | null
  mate: string | null
  /** What the lens's status line says about a problem ("Mic disconnected", "Reconnecting"). */
  problem: string | null
}

export interface SessionControl {
  running(): boolean
  start(): Promise<void>
  end(): Promise<string | null>
  status(): LiveStatus
  reconnectMic(): Promise<boolean>
}

export interface LiveContext {
  api: PhoneApi
  go(hash: string): void
  glassesTalkId: string
  session: SessionControl | null
  /** Rehearse mode: a plain browser tab, so this device's microphone, and the cues on the Live screen. */
  rehearse?: boolean
  /** Rehearse mode: the real lens contents, drawn as the simulator draws them. */
  lensMirror?: LensMirror
}

const SEEN = (talkId: string) => `phone.before-start.${talkId}`
export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
function seenNotice(talkId: string): boolean {
  try {
    return localStorage.getItem(SEEN(talkId)) === '1'
  } catch {
    return false
  }
}
function markSeen(talkId: string) {
  try {
    localStorage.setItem(SEEN(talkId), '1')
  } catch {
    /* fine: the notice shows again next time */
  }
}

/** Start from the outline: the first time for a talk, the notice comes first (PRD p.19, p.23). */
export async function startTalk(c: LiveContext, talkId: string, noticeShown = false): Promise<string | null> {
  if (noticeShown) markSeen(talkId)
  if (!seenNotice(talkId)) {
    c.go(`#/talk/${encodeURIComponent(talkId)}/before-start`)
    return null
  }
  await c.session?.start()
  if (c.session?.running()) {
    c.go('#/live')
    return null
  }
  if (c.rehearse && !c.session) return 'Couldn’t start here.'
  return 'Couldn’t start: the assistant link isn’t connected yet. Try again in a moment.'
}

/** What is recorded and where it goes: shown before the first Start of each talk. */
export function beforeStartScreen(main: HTMLElement, c: LiveContext, talk: Talk) {
  const msg = h('p', { class: 'ph-warn-text', role: 'status' })
  const start = h('button', { class: 'primary ph-big ph-wide' }, 'Start now')
  start.addEventListener('click', async () => {
    start.disabled = true
    // Starting waits for the glasses' microphone, which can take several seconds: say so.
    start.textContent = 'Starting…'
    msg.className = 'ph-muted'
    msg.textContent = c.rehearse ? 'Turning on this device’s microphone. Allow it if the browser asks.' : 'Turning on the glasses’ microphone. This can take a few seconds.'
    markSeen(talk.talk_id)
    const err = await startTalk(c, talk.talk_id)
    if (err) {
      start.disabled = false
      start.textContent = 'Start now'
      msg.className = 'ph-warn-text'
      msg.textContent = err
    }
  })
  render(
    main,
    h('a', { href: `#/talk/${encodeURIComponent(talk.talk_id)}/start`, class: 'ph-back' }, '‹ Back'),
    h('h1', null, 'Before you start'),
    lensPreview({ label: talk.title, cue: 'Ready when you are', status: 'Listening starts when you press Start' }, { size: 'compact', type: true }),
    h(
      'section',
      { class: 'ph-card' },
      h('p', null, h('strong', null, c.rehearse ? 'This device listens.' : 'The glasses listen.'), ' Deepgram turns the audio into text. Nobody saves the audio.'),
      h('p', null, h('strong', null, 'The AI follows along.'), ' The text goes to OpenAI to match your talk to your material. It isn’t used for training.'),
      h('p', null, h('strong', null, 'A transcript is made.'), ' Your laptop keeps it. After End, review, copy or delete it.'),
      h('p', { class: 'ph-muted' }, 'Tell the people you’re speaking with that a transcript is being made.'),
      h(
        'details',
        { class: 'ph-more' },
        h('summary', null, 'More about privacy'),
        h('p', null, 'Audio streams to the assistant service on your laptop and on to Deepgram to be transcribed. Neither saves the audio: Deepgram keeps it only while transcribing.'),
        h('p', null, 'The words, as text, go to the AI service (OpenAI, or Claude if chosen) to follow your talk against your material. They aren’t used for training; the provider may keep them up to 30 days for abuse checks.'),
        h('p', null, 'Your material (the text read from your sources, and your corrections) went to the same services when you added it, so they can prompt you.'),
        h('p', null, 'The transcript is here under Review after you press End. It isn’t shared with anyone else unless you share it.'),
        h('p', null, 'Teammates on Telegram see only the notes they send and what happened to them.'),
      ),
    ),
    h('div', { class: 'ph-grid' }, start),
    msg,
  )
}

/** The live screen while a talk runs; past talks when it doesn't. */
export async function liveScreen(main: HTMLElement, c: LiveContext) {
  const talk = await c.api.talk(c.glassesTalkId).catch(() => null)
  const s = c.session
  if (!s || !s.running()) {
    const sessions = await c.api.sessions(c.glassesTalkId).catch(() => [] as SessionSummary[])
    render(
      main,
      h('a', { href: '#/', class: 'ph-back' }, '‹ Talks'),
      h('h1', null, 'Live'),
      h('div', { class: 'ph-card' }, h('p', { class: 'ph-flat' }, 'Nothing running. ', h('a', { href: `#/talk/${encodeURIComponent(c.glassesTalkId)}/start` }, `Start “${talk?.title ?? c.glassesTalkId}” ›`))),
      pastTalks(sessions),
    )
    return
  }
  const clockEl = h('div', { class: 'ph-clock' })
  const left = h('div', { class: 'ph-muted' })
  const problem = h('div', { class: 'ph-problem', role: 'alert' })
  const rows = h('dl', { class: 'ph-dl' })
  const meter = h('div', { class: 'ph-meter' }, h('div'))
  // The lens, as the glasses show it: a new cue types itself in, like on the G2.
  const lensCue = h('div', { class: 'lens-cue' })
  const lensMate = h('div', { class: 'lens-mate' })
  const lensStatus = h('div', { class: 'lens-status' })
  const lensNote = h('div', { class: 'lens-caption' })
  const lens = h('div', { class: 'lens hero' }, h('div', { class: 'lens-glass' }, h('div', { class: 'lens-label' }, c.rehearse ? 'Rehearsal · on the lens now' : 'On the lens now'), lensCue, lensMate, lensStatus), lensNote)
  let shownCue: string | null | undefined
  let stopTyping = () => {}
  let endArmed = false
  const end = h('button', { class: 'danger ph-big ph-wide' }, 'End')
  end.addEventListener('click', async () => {
    if (!endArmed) {
      endArmed = true
      end.textContent = 'Tap again to end the talk'
      setTimeout(() => ((endArmed = false), (end.textContent = 'End')), 4000)
      return
    }
    end.disabled = true
    const id = await s.end()
    c.go(id ? `#/review/${encodeURIComponent(id)}` : '#/')
  })
  const reconnect = h('button', { class: 'primary' }, 'Reconnect mic')
  reconnect.addEventListener('click', async () => {
    reconnect.disabled = true
    reconnect.textContent = 'Reconnecting…'
    await s.reconnectMic().catch(() => false)
    reconnect.disabled = false
    reconnect.textContent = 'Reconnect mic'
  })
  render(main, h('h1', null, talk?.title ?? 'Live'), c.lensMirror ? g2Lens(c.lensMirror) : null, h('div', { class: 'ph-card ph-center' }, clockEl, left), problem, h('section', { class: 'ph-card' }, rows, meter), c.lensMirror ? null : lens, end)

  const draw = () => {
    const st = s.status()
    if (!st.running) return void c.go(st.sessionId ? `#/review/${encodeURIComponent(st.sessionId)}` : '#/')
    clockEl.textContent = clock(st.elapsedMs)
    const limit = talk?.time_limit_s
    left.textContent = limit ? (st.elapsedMs / 1000 <= limit ? `${clock(limit * 1000 - st.elapsedMs)} left of ${Math.round(limit / 60)} min` : `${clock(st.elapsedMs - limit * 1000)} over ${Math.round(limit / 60)} min`) : 'No time limit'
    render(problem, st.problem && h('div', { class: 'ph-card ph-error' }, h('strong', null, st.problem), st.mic === 'mic_disconnected' && h('p', { class: 'ph-muted' }, c.rehearse ? 'No sound from this device’s microphone. Allow the microphone for this site in the address bar, then reconnect.' : 'Nothing is being heard. The gap will be marked in the transcript.'), st.mic === 'mic_disconnected' && reconnect))
    const state = (ok: boolean, text: string) => h('dd', { class: ok ? 'ok' : 'warn' }, text)
    render(
      rows,
      h('dt', null, 'Mic'),
      state(st.mic === 'listening', st.mic === 'listening' ? `listening · ${c.rehearse ? 'this device’s' : st.micSource === 'phone' ? 'phone' : 'glasses'} mic` : 'disconnected'),
      h('dt', null, 'Assistant'),
      state(st.gateway === 'open', st.gateway === 'open' ? 'connected' : 'reconnecting…'),
      h('dt', null, 'Telegram notes'),
      state(st.notes === 'open' || st.notes === 'off', st.notes === 'open' ? 'on' : st.notes === 'off' ? 'off' : st.notes),
    )
    ;(meter.firstChild as HTMLElement).style.width = `${Math.max(0, Math.min(100, ((st.levelDbfs + 60) / 60) * 100))}%`
    if (st.cue !== shownCue) {
      shownCue = st.cue
      stopTyping()
      stopTyping = st.cue ? typeIn(lensCue, st.cue) : (lensCue.textContent = '', () => {})
    }
    lensStatus.textContent = st.cue ? 'Listening' : 'Nothing yet: cues show at your pauses.'
    lensMate.textContent = st.mate ?? ''
    lensNote.textContent = st.lastNote && st.lastNote !== st.mate ? `Last note · ${st.lastNote}` : ''
    lensNote.hidden = !lensNote.textContent
  }
  draw()
  const here = location.hash
  const timer = setInterval(() => (location.hash === here && main.isConnected ? draw() : clearInterval(timer)), 500)
}

function pastTalks(sessions: SessionSummary[]) {
  if (!sessions.length) return null
  return h(
    'section',
    { class: 'ph-card' },
    h('h2', null, 'Past talks'),
    h(
      'ul',
      { class: 'ph-list' },
      sessions.map(x => {
        const started = new Date(x.started_at)
        const dur = x.ended_at ? clock(new Date(x.ended_at).getTime() - started.getTime()) : 'running'
        return h(
          'li',
          null,
          h('a', { href: `#/review/${encodeURIComponent(x.session_id)}`, class: 'ph-row ph-link' }, h('span', null, started.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })), h('span', { class: 'ph-muted' }, `${dur} · ${x.notes} note${x.notes === 1 ? '' : 's'} · ${x.review ? 'review ready' : 'no review yet'}`)),
        )
      }),
    ),
  )
}
