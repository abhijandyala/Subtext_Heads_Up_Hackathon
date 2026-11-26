// Loads replay scenarios (JSONL) and turns them into a play list.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ContractMessage } from '../../src/contract/events'

export const SCENARIO_DIR = fileURLToPath(new URL('./scenarios', import.meta.url))

export type Gesture = 'click' | 'double_click' | 'up' | 'down' | 'long_press' | 'long_press_release'

/** Lens state expected at a moment; null = slot must be empty. Checked in G18. */
export type Expectation = Partial<Record<'label' | 'cue' | 'mate' | 'status' | 'focus', string | null>>

export type ScenarioLine =
  | { kind: 'message'; t_ms: number; from: 'adhvik' | 'telegram'; msg: ContractMessage; note?: string }
  | { kind: 'gesture'; t_ms: number; gesture: Gesture; note?: string }
  | { kind: 'expect'; t_ms: number; expect: Expectation; note?: string }
  /** Remote-controls the app (dev only), e.g. "mic_fault_on" or "end". */
  | { kind: 'dev'; t_ms: number; cmd: string; note?: string }
  /** The gateway drops the app's socket and refuses connections for `ms`;
   *  messages due meanwhile are held and sent late, after the app reconnects. */
  | { kind: 'outage'; t_ms: number; ms: number; note?: string }
  /** Demo recordings only (G21): on-screen caption and optional narration. The gateway ignores it. */
  | { kind: 'caption'; t_ms: number; text: string; say?: string; note?: string }

export interface Scenario {
  id: string // "01"
  name: string // "first-customer"
  file: string
  description: string
  lines: ScenarioLine[]
}

export function listScenarioFiles(dir = SCENARIO_DIR): string[] {
  return readdirSync(dir)
    .filter(f => /^\d{2}-.+\.jsonl$/.test(f))
    .sort()
}

/** Accepts "1", "01", "01-first-customer" or "first-customer". */
export function resolveScenario(ref: string, dir = SCENARIO_DIR): string {
  const files = listScenarioFiles(dir)
  const padded = /^\d+$/.test(ref) ? ref.padStart(2, '0') : ref
  const match = files.find(f => f.startsWith(`${padded}-`) || f === `${ref}.jsonl` || f.slice(3) === `${ref}.jsonl`)
  if (!match) throw new Error(`no scenario "${ref}". Available: ${files.join(', ')}`)
  return join(dir, match)
}

export function loadScenario(ref: string, dir = SCENARIO_DIR): Scenario {
  const file = resolveScenario(ref, dir)
  const base = file.split('/').pop()!.replace(/\.jsonl$/, '')
  let description = ''
  const lines: ScenarioLine[] = []

  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((text, i) => {
      if (text.trim() === '') return
      let raw: Record<string, unknown>
      try {
        raw = JSON.parse(text)
      } catch {
        throw new Error(`${base}:${i + 1}: invalid JSON`)
      }
      const note = typeof raw.note === 'string' ? raw.note : undefined
      if (raw.t_ms === undefined) {
        if (note) description = note
        return
      }
      const t_ms = Number(raw.t_ms)
      if (!Number.isFinite(t_ms) || t_ms < 0) throw new Error(`${base}:${i + 1}: bad t_ms`)
      if (raw.msg) {
        if (raw.from !== 'adhvik' && raw.from !== 'telegram') throw new Error(`${base}:${i + 1}: bad from`)
        lines.push({ kind: 'message', t_ms, from: raw.from, msg: raw.msg as ContractMessage, note })
      } else if (raw.gesture) {
        lines.push({ kind: 'gesture', t_ms, gesture: raw.gesture as Gesture, note })
      } else if (raw.expect) {
        lines.push({ kind: 'expect', t_ms, expect: raw.expect as Expectation, note })
      } else if (typeof raw.caption === 'string') {
        lines.push({ kind: 'caption', t_ms, text: raw.caption, say: typeof raw.say === 'string' ? raw.say : undefined, note })
      } else if (typeof raw.outage_ms === 'number') {
        lines.push({ kind: 'outage', t_ms, ms: raw.outage_ms, note })
      } else if (typeof raw.dev === 'string') {
        lines.push({ kind: 'dev', t_ms, cmd: raw.dev, note })
      } else {
        throw new Error(`${base}:${i + 1}: line has t_ms but no msg, gesture, expect or dev`)
      }
    })

  lines.sort((a, b) => a.t_ms - b.t_ms)
  return { id: base.slice(0, 2), name: base.slice(3), file, description, lines }
}

/** Fill placeholders and make msg_ids unique per run, so replaying a scenario
 *  twice in one session isn't swallowed by the receiver's msg_id dedupe.
 *  `offsetMs` moves audio-timeline fields (at_ms, start_ms, end_ms) from
 *  scenario time to session time, for scenarios played mid-session. */
export function bindMessage(msg: ContractMessage, sessionId: string, runId: string, now = new Date(), offsetMs = 0): ContractMessage {
  const json = JSON.stringify(msg)
    .replaceAll('"$SESSION"', JSON.stringify(sessionId))
    .replaceAll('"$NOW"', JSON.stringify(now.toISOString()))
  const bound = JSON.parse(json) as ContractMessage & Record<string, unknown>
  bound.msg_id = `${runId}:${bound.msg_id}`
  if (offsetMs) for (const f of ['at_ms', 'start_ms', 'end_ms']) if (typeof bound[f] === 'number') bound[f] = (bound[f] as number) + offsetMs
  return bound
}
