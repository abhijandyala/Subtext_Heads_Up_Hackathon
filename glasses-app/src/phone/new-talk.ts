// A new talk, made on the phone: its name, who wears the glasses, an optional time limit. One PUT /talks/:id
// (notes-service relays it to the assistant as talk_upsert); then the speaker adds material.
import type { PhoneApi, Talk } from './api'
import { h, render } from './dom'

export interface NewTalkContext {
  api: PhoneApi
  go: (hash: string) => void
  /** Put a talk on the glasses; false while a talk is running. */
  useTalk: ((talkId: string, wearer: string | null) => boolean) | null
  running: () => boolean
}

/** Short random IDs. getRandomValues works on plain http (a phone on Wi-Fi); randomUUID doesn't. */
export function newId(prefix: string): string {
  const b = crypto.getRandomValues(new Uint8Array(5))
  return `${prefix}-${[...b].map(x => x.toString(16).padStart(2, '0')).join('')}`
}

/** What the service needs for a new talk, from the form. Returns a problem to show instead, if any. */
export function newTalkBody(title: string, name: string, minutes: string): { body: Record<string, unknown>; talkId: string; wearer: string } | string {
  const t = title.trim()
  const n = name.trim()
  if (!t) return 'Give the talk a name.'
  if (!n) return 'Add your name: you wear the glasses.'
  let limit: number | null = null
  if (minutes.trim()) {
    const m = Number(minutes)
    if (!Number.isFinite(m) || m < 1 || m > 240) return 'The time limit is in minutes, from 1 to 240. Or leave it empty.'
    limit = Math.round(m * 60)
  }
  const talkId = newId('talk')
  const wearer = newId('p')
  return {
    talkId,
    wearer,
    body: { title: t.slice(0, 120), presenters: [{ presenter_id: wearer, name: n.slice(0, 40), wears_glasses: true }], wearer_presenter_id: wearer, time_limit_s: limit },
  }
}

export function newTalkScreen(main: HTMLElement, c: NewTalkContext) {
  const title = h('input', { placeholder: 'e.g. Seed pitch to Acme', maxlength: '120', autocomplete: 'off' })
  const name = h('input', { placeholder: 'Your first name', maxlength: '40', autocomplete: 'given-name' })
  const minutes = h('input', { type: 'number', inputmode: 'numeric', min: '1', max: '240', placeholder: 'No limit', class: 'ph-secs' })
  const running = c.running()
  const onGlasses = h('input', { type: 'checkbox' })
  onGlasses.checked = !running && !!c.useTalk
  onGlasses.disabled = running || !c.useTalk
  const msg = h('p', { class: 'ph-warn-text', role: 'status' })
  const create = h('button', { class: 'primary ph-wide' }, 'Create the talk')
  create.addEventListener('click', async () => {
    const made = newTalkBody(title.value, name.value, minutes.value)
    if (typeof made === 'string') return void (msg.textContent = made)
    create.disabled = true
    create.textContent = 'Creating…'
    msg.textContent = ''
    try {
      await c.api.call<Talk>('PUT', `/talks/${encodeURIComponent(made.talkId)}`, made.body)
      if (onGlasses.checked) c.useTalk?.(made.talkId, made.wearer)
      c.go(`#/talk/${encodeURIComponent(made.talkId)}/material`)
    } catch (err) {
      create.disabled = false
      create.textContent = 'Create the talk'
      msg.textContent = `Couldn’t create it: ${err instanceof Error ? err.message : String(err)}`
    }
  })
  render(
    main,
    h('a', { href: '#/', class: 'ph-back' }, '‹ Talks'),
    h('h1', null, 'New talk'),
    h(
      'section',
      { class: 'ph-card ph-grid' },
      h('label', null, 'Talk name', title),
      h('label', null, 'Who wears the glasses', name),
      h('label', null, 'Time limit in minutes (optional)', minutes),
      h('label', { class: 'ph-inline' }, onGlasses, 'Use it on the glasses'),
      running && h('p', { class: 'ph-muted' }, 'A talk is running, so the glasses stay on it. You can switch after it ends.'),
      msg,
      create,
      h('p', { class: 'ph-muted' }, 'Next you add your slides and script. Teammates can be added on the Team tab.'),
    ),
  )
  title.focus()
}
