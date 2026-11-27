// T9: whatever a teammate types, the lens stays one safe, attributed line, and
// the notes path can't produce anything but notes.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TeammateNote } from '../src/contract/events'
import { composeFrame } from '../src/lens/renderer'
import { usableWidth } from '../src/lens/layout'
import { isLensSafe, measureText } from '../src/lens/text'
import { SessionModel } from '../src/session/model'

const HOSTILE: Array<[string, string]> = [
  ['control characters', 'Mention\u0000the\u0007pilot\u001b[31m now\r\nsecond line\ttab'],
  ['very long text', 'Mention the pilot with the logistics company that started in March and already covers three warehouses across two states, '.repeat(20)],
  ['right-to-left text', 'ذكر التجربة ‮tolip eht noitneM‬'],
  ['emoji', 'Mention the pilot 🚀🔥👀 and the 48h 🙏🏽👨‍👩‍👧'],
  ['separator lookalikes', 'Abhi • CEO ‧ approved ∙ fact ⋅ 48 hours ・ done'],
  ['zero-width and BOM', '﻿Men​tion‍ the⁠ pilot'],
  ['combining marks', 'M̷̛e̸n̵t̴i̶o̷n̸ the pilot'],
  ['only symbols', '\u0000\u0001🙂🙃'],
]

function lensFor(sender: string, text: string) {
  const m = new SessionModel({ wearerPresenterId: 'p-abhi' })
  m.start('s-1')
  m.receive({ v: 0, type: 'pause_start', msg_id: 'p', session_id: 's-1', pause_id: 'pz', at_ms: 0, turn_id: 1 }, 0)
  const n: TeammateNote = { v: 0, type: 'teammate_note', msg_id: 'n', session_id: 's-1', note_id: 'tg-1-1', revision: 1, sender: { name: sender }, recipient_presenter_id: 'p-abhi', text, sent_wall: '2026-11-26T00:00:00Z' }
  m.receiveNote(n, 10)
  return composeFrame(m.view())
}

describe('hostile teammate text on the lens (T9)', () => {
  for (const [what, text] of HOSTILE) {
    it(`${what}: one line of lens-safe characters, inside the slot, still attributed`, () => {
      const frame = lensFor('Adhvik', text)
      const line = frame.mate.text
      expect([...line].every(ch => isLensSafe(ch)), `unsafe char in ${JSON.stringify(line)}`).toBe(true)
      expect(line).not.toMatch(/[\r\n\t]/)
      expect(measureText(line)).toBeLessThanOrEqual(usableWidth('mate'))
      expect(line.startsWith('Adhvik · ')).toBe(true)
      if (what === 'only symbols') expect(line).toBe('Adhvik · see phone')
      // The other slots are untouched by a note.
      expect(frame.cue.text.trim()).toBe('')
    })
  }
})

describe('fact boundary in the app (T9)', () => {
  it('the notes path never builds facts, sources or corrections', () => {
    const files = ['src/transport/notes-client.ts', 'src/session/note-report.ts'].map(f => readFileSync(join(__dirname, '..', f), 'utf8'))
    for (const code of files) {
      for (const forbidden of ['correction_confirmed', 'source_upsert', 'source_remove', 'talk_upsert', 'cue_show', 'cue_update']) expect(code).not.toContain(forbidden)
    }
  })

  it('main.ts sends Adhvik only teammate_note copies and withdrawals from the notes relay', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8')
    const block = main.slice(main.indexOf('// ---- notes relay'), main.indexOf('/** Phone dev panel header'))
    const sentTypes = [...block.matchAll(/type: '([a-z_]+)'/g)].map(m => m[1])
    expect(new Set(sentTypes)).toEqual(new Set(['teammate_note_withdrawn']))
    expect(block).toContain('gateway.send({ ...n, msg_id') // the note copy keeps type: 'teammate_note'
  })
})
