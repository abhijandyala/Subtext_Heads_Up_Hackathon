// Section 3 P6: the Team tab. Who presents and who wears the glasses, who owns
// which outline section, the time limit with section budgets, teammates'
// Telegram invites (QR, copy, share) and the teammate list. Section 4 (Q0):
// the speaker's own Telegram for prep conflicts.
// Saving sends one PUT /talks/:id; notes-service relays it to the assistant as talk_upsert.
import { ApiError, type Presenter } from './api'
import { h, render } from './dom'
import type { PrepContext } from './prep-screens'
import { copyText } from './review'

interface Teammate { user: number; name: string; recipient_presenter_id: string; status: 'active' | 'removed' | 'blocked'; paired_at: string }

/** Unique across talks (the service refuses a presenter ID another talk uses). */
const newPresenterId = () => `p-${Math.random().toString(36).slice(2, 10)}`
const fmt = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`)

export async function teamTab(body: HTMLElement, c: PrepContext) {
  render(body, planCard(c), await teammatesCard(c), await speakerTelegram(c))
}

// ── who presents, sections, time limit ──────────────────────────────────────
function planCard(c: PrepContext): HTMLElement {
  const talk = c.talk
  const box = h('section', { class: 'ph-card ph-grid' })
  const people: Array<Presenter & { isNew?: boolean }> = talk.presenters.map(p => ({ ...p }))
  let wearer = talk.wearer_presenter_id ?? people.find(p => p.wears_glasses)?.presenter_id ?? people[0]?.presenter_id ?? ''
  const sections = c.prep.prep?.sections ?? []
  const owner = new Map<string, string>()
  for (const p of people) for (const t of p.sections ?? []) owner.set(t, p.presenter_id)
  const budget = new Map((talk.section_budgets ?? []).map(b => [b.title, b.seconds]))
  let limitOn = talk.time_limit_s !== null
  let limitS = talk.time_limit_s ?? 180
  const msg = h('p', { class: 'ph-muted' })
  let dirty = false
  const touch = () => {
    dirty = true
    box.classList.add('ph-editing') // the tab's auto-refresh waits while this is on screen
  }

  const draw = () => {
    const rows = people.map((p, i) =>
      h(
        'div',
        { class: 'ph-row' },
        h('input', {
          value: p.name,
          maxLength: 40,
          placeholder: 'Name',
          'aria-label': 'Presenter name',
          oninput: (e: Event) => ((p.name = (e.target as HTMLInputElement).value), touch()),
          onchange: () => draw(), // the section pickers show the new name
        }),
        h('label', { class: 'ph-inline' }, h('input', { type: 'radio', name: 'wearer', checked: p.presenter_id === wearer, onchange: () => ((wearer = p.presenter_id), touch(), draw()) }), 'wears glasses'),
        p.isNew && h('button', { class: 'ph-linkish', onclick: () => (people.splice(i, 1), touch(), draw()) }, 'Remove'),
      ),
    )
    const sectionRows = sections.map(s =>
      h(
        'div',
        { class: 'ph-row' },
        h('span', { class: 'ph-sec-title' }, s.title),
        h(
          'select',
          {
            'aria-label': `Who presents ${s.title}`,
            onchange: (e: Event) => {
              const v = (e.target as HTMLSelectElement).value
              if (v) owner.set(s.title, v)
              else owner.delete(s.title)
              touch()
            },
          },
          h('option', { value: '', selected: !owner.get(s.title) }, 'Auto'),
          people.map(p => h('option', { value: p.presenter_id, selected: owner.get(s.title) === p.presenter_id }, p.name || 'Unnamed')),
        ),
        limitOn &&
          h('input', {
            type: 'number',
            min: 5,
            max: 3600,
            step: 5,
            class: 'ph-secs',
            value: budget.has(s.title) ? String(budget.get(s.title)) : '',
            placeholder: s.est_duration_s ? `~${s.est_duration_s}` : 'auto',
            'aria-label': `Seconds for ${s.title}`,
            oninput: (e: Event) => {
              const v = Number((e.target as HTMLInputElement).value)
              if (v > 0) budget.set(s.title, Math.round(v))
              else budget.delete(s.title)
              touch()
              sum.textContent = sumText()
            },
          }),
      ),
    )
    const sumText = () => {
      const set = sections.reduce((a, s) => a + (budget.get(s.title) ?? 0), 0)
      return set ? `Budgets you set: ${fmt(set)} of ${fmt(limitS)}. The other sections share the rest.` : 'Empty budgets are filled from your material, keeping about 30 s for the close.'
    }
    const sum = h('p', { class: 'ph-muted ph-flat' }, sumText())
    render(
      box,
      h('h2', null, 'Who presents'),
      ...rows,
      h('div', { class: 'ph-row ph-start' }, h('button', { onclick: () => (people.push({ presenter_id: newPresenterId(), name: '', wears_glasses: false, isNew: true }), touch(), draw()) }, '+ Add a presenter')),
      h('h2', null, 'Time limit'),
      h(
        'div',
        { class: 'ph-row ph-start' },
        h('label', { class: 'ph-inline' }, h('input', { type: 'checkbox', checked: limitOn, onchange: (e: Event) => ((limitOn = (e.target as HTMLInputElement).checked), touch(), draw()) }), 'Time limit'),
        limitOn && h('input', { type: 'number', min: 0.5, max: 240, step: 0.5, class: 'ph-secs', value: String(limitS / 60), 'aria-label': 'Minutes', oninput: (e: Event) => ((limitS = Math.round(Number((e.target as HTMLInputElement).value) * 60)), touch()) }),
        limitOn && h('span', { class: 'ph-muted' }, 'minutes'),
      ),
      !limitOn && h('p', { class: 'ph-muted ph-flat' }, 'No time limit: the glasses never say you’re late.'),
      h('h2', null, 'Sections'),
      sections.length
        ? [h('p', { class: 'ph-muted ph-flat' }, `Who presents each part of the outline${limitOn ? ', and its seconds' : ''}. Auto: whoever presents the section before it (the first goes to whoever wears the glasses).`), ...sectionRows, limitOn && sum]
        : h('p', { class: 'ph-muted ph-flat' }, 'Sections appear here once the assistant has read your material.'),
      h('div', { class: 'ph-row ph-start' }, h('button', { class: 'primary', onclick: () => void save() }, 'Save team and timing')),
      msg,
    )
  }

  const save = async () => {
    const named = people.filter(p => p.name.trim())
    if (!named.length) return void (msg.textContent = 'Add at least one presenter.')
    if (!named.some(p => p.presenter_id === wearer)) wearer = named[0].presenter_id
    if (limitOn && !(limitS >= 30 && limitS <= 4 * 3600)) return void (msg.textContent = 'The time limit must be between half a minute and 4 hours.')
    const budgets = limitOn ? sections.filter(s => budget.has(s.title)).map(s => ({ title: s.title, seconds: budget.get(s.title)! })) : []
    const body = {
      title: talk.title,
      presenters: named.map(p => ({ presenter_id: p.presenter_id, name: p.name.trim(), wears_glasses: p.presenter_id === wearer, sections: sections.filter(s => owner.get(s.title) === p.presenter_id).map(s => s.title) })),
      wearer_presenter_id: wearer,
      time_limit_s: limitOn ? limitS : null,
      section_budgets: budgets,
    }
    msg.textContent = 'Saving…'
    try {
      await c.api.call('PUT', `/talks/${encodeURIComponent(talk.talk_id)}`, body)
      dirty = false
      box.classList.remove('ph-editing')
      msg.textContent = 'Saved. The assistant gets the new plan; section times update in a moment.'
      setTimeout(() => !dirty && c.refresh(), 1500)
    } catch (err) {
      msg.textContent = err instanceof ApiError ? err.message : 'Couldn’t save.'
    }
  }

  draw()
  return box
}

// ── teammates on Telegram (T2 invites, T10 list) ────────────────────────────
async function teammatesCard(c: PrepContext): Promise<HTMLElement> {
  const box = h('section', { class: 'ph-card ph-grid' })
  const path = `/talks/${encodeURIComponent(c.talk.talk_id)}`
  const nameOf = (id: string) => c.talk.presenters.find(p => p.presenter_id === id)?.name ?? id
  const msg = h('p', { class: 'ph-muted' })
  let invite: { url: string; qr_svg?: string; expires_at: string } | null = null
  let poll: ReturnType<typeof setTimeout> | undefined

  const draw = async () => {
    clearTimeout(poll)
    let mates: Teammate[] = []
    try {
      mates = await c.api.call<Teammate[]>('GET', `${path}/teammates`)
    } catch (err) {
      msg.textContent = err instanceof ApiError ? err.message : 'Couldn’t load teammates.'
    }
    const recipient = h(
      'select',
      { 'aria-label': 'Whose glasses their notes go to' },
      c.talk.presenters.filter(p => p.wears_glasses || p.presenter_id === c.talk.wearer_presenter_id).concat(c.talk.presenters.filter(p => !(p.wears_glasses || p.presenter_id === c.talk.wearer_presenter_id))).map(p => h('option', { value: p.presenter_id }, p.name)),
    )
    const name = h('input', { placeholder: 'Their name on the lens (optional)', maxLength: 40 })
    render(
      box,
      h('h2', null, 'Teammates on Telegram'),
      h('p', { class: 'ph-muted ph-flat' }, 'They send short notes during the talk. Each note shows with their name at the next pause; they see only their own notes.'),
      mates.length
        ? h(
            'ul',
            { class: 'ph-list' },
            mates.map(m =>
              h(
                'li',
                { class: 'ph-row' },
                h('span', null, h('strong', null, m.name), h('span', { class: 'ph-muted' }, ` → ${nameOf(m.recipient_presenter_id)}`)),
                h('span', { class: `ph-pill ${m.status === 'active' ? 'ok' : m.status === 'blocked' ? 'warn' : ''}` }, m.status),
                m.status === 'active' &&
                  h('button', { class: 'danger', onclick: async () => {
                    try {
                      await c.api.call('DELETE', `${path}/teammates/${m.user}`)
                      msg.textContent = `${m.name} was removed. The bot told them.`
                      await draw()
                    } catch (err) {
                      msg.textContent = err instanceof ApiError ? err.message : 'Couldn’t remove.'
                    }
                  } }, 'Remove'),
              ),
            ),
          )
        : h('p', { class: 'ph-muted ph-flat' }, 'No teammates yet.'),
      invite
        ? h(
            'div',
            { class: 'ph-grid ph-center' },
            invite.qr_svg && h('img', { class: 'ph-qr', alt: 'Invite QR code', src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(invite.qr_svg)}` }),
            h('a', { href: invite.url, target: '_blank', rel: 'noopener', class: 'ph-source' }, invite.url),
            h('p', { class: 'ph-muted ph-flat' }, 'Works once, for 15 minutes. They scan it or open the link, then press Join in Telegram.'),
            h(
              'div',
              { class: 'ph-row' },
              h('button', { onclick: async () => (msg.textContent = (await copyText(invite!.url)) ? 'Link copied.' : 'Couldn’t copy: press and hold the link instead.') }, 'Copy link'),
              typeof navigator.share === 'function' && h('button', { onclick: () => void navigator.share({ title: 'Join my talk on Telegram', url: invite!.url }).catch(() => {}) }, 'Share…'),
              h('button', { onclick: () => ((invite = null), void draw()) }, 'Done'),
            ),
          )
        : h(
            'div',
            { class: 'ph-grid' },
            h('label', null, 'Their notes go to', recipient),
            name,
            h('div', { class: 'ph-row ph-start' }, h('button', { class: 'primary', onclick: async () => {
              try {
                invite = await c.api.call('POST', `${path}/invites`, { recipient: recipient.value, ...(name.value.trim() ? { name: name.value.trim() } : {}) })
                msg.textContent = ''
                await draw()
              } catch (err) {
                msg.textContent = err instanceof ApiError ? err.message : 'Couldn’t make an invite.'
              }
            } }, 'Invite a teammate')),
          ),
      msg,
    )
    // While an invite is showing, look for the teammate joining.
    if (invite) {
      const before = mates.filter(m => m.status === 'active').length
      const check = async () => {
        if (!box.isConnected || !invite) return
        const now = await c.api.call<Teammate[]>('GET', `${path}/teammates`).catch(() => null)
        if (now && now.filter(m => m.status === 'active').length > before) {
          const joined = now.filter(m => m.status === 'active').at(-1)!
          invite = null
          msg.textContent = `${joined.name} joined.`
          return void draw()
        }
        poll = setTimeout(check, 2500)
      }
      poll = setTimeout(check, 2500)
    }
  }
  await draw()
  return box
}

// ── section 4 (Q0): the speaker's own Telegram gets the prep conflicts ──────
async function speakerTelegram(c: PrepContext): Promise<HTMLElement> {
  const box = h('section', { class: 'ph-card ph-grid' })
  const path = `/talks/${encodeURIComponent(c.talk.talk_id)}`
  const draw = async () => {
    const msg = h('p', { class: 'ph-muted' })
    let linked: { linked: boolean; name?: string }
    try {
      linked = await c.api.call('GET', `${path}/speaker`)
    } catch {
      return render(box, h('p', { class: 'ph-muted' }, 'Conflicts in Telegram need a newer laptop service.'))
    }
    if (linked.linked) {
      return render(
        box,
        h('div', { class: 'ph-row' }, h('h2', null, 'Conflicts in Telegram'), h('span', { class: 'ph-pill ok' }, 'linked')),
        h('p', null, `${linked.name}’s Telegram gets a card for each fact your sources disagree on, and can settle it there. Decisions there and here are the same record.`),
        h('div', { class: 'ph-row ph-start' }, h('button', { onclick: async () => {
          try {
            await c.api.call('DELETE', `${path}/speaker`)
            await draw()
          } catch (err) {
            msg.textContent = err instanceof ApiError ? err.message : 'Couldn’t unlink.'
          }
        } }, 'Unlink')),
        msg,
      )
    }
    render(
      box,
      h('h2', null, 'Get conflicts in Telegram'),
      h('p', { class: 'ph-muted ph-flat' }, `Settle facts your sources disagree on from your own Telegram too${c.prep.unresolved ? ` (${c.prep.unresolved} open now)` : ''}. Only your linked account can change them; teammates never can.`),
      h('div', { class: 'ph-row ph-start' }, h('button', { onclick: async () => {
        try {
          const inv = await c.api.call<{ url: string; expires_at: string }>('POST', `${path}/speaker-invite`)
          render(
            box,
            h('h2', null, 'Open this with your Telegram'),
            h('a', { href: inv.url, target: '_blank', rel: 'noopener', class: 'ph-source' }, inv.url),
            h('p', { class: 'ph-muted ph-flat' }, 'Works once, for 15 minutes. Press Link in the chat that opens.'),
            h('div', { class: 'ph-row ph-start' }, h('button', { onclick: async () => (msg.textContent = (await copyText(inv.url)) ? 'Copied.' : 'Couldn’t copy: press and hold the link instead.') }, 'Copy link'), h('button', { onclick: () => void draw() }, 'Done')),
            msg,
          )
        } catch (err) {
          msg.textContent = err instanceof ApiError ? err.message : 'Couldn’t make a link.'
        }
      } }, 'Make a link')),
      msg,
    )
  }
  await draw()
  return box
}
