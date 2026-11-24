// Guards the rules that keep the app testable without the simulator.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EventSourceType, OsEventTypeList } from '@evenrealities/even_hub_sdk'
import { EventSource, EventType } from '../src/input/normalize'

const SRC = join(__dirname, '..', 'src')
// Matches `from '…sdk'`, `import '…sdk'` and `import('…sdk')`, not comments.
const SDK_IMPORT = /(?:from\s+|import\s*\(?\s*)['"]@evenrealities\/even_hub_sdk['"]/
const ALLOWED = new Set(['bridge/real.ts'])

const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []
  })
}

describe('architecture', () => {
  it(`only ${[...ALLOWED].join(', ')} imports the SDK`, () => {
    const offenders = walk(SRC)
      .map(p => relative(SRC, p))
      .filter(rel => !ALLOWED.has(rel))
      .filter(rel => SDK_IMPORT.test(stripComments(readFileSync(join(SRC, rel), 'utf8'))))
    expect(offenders).toEqual([])
  })

  it('mirrored event-type values match the installed SDK', () => {
    expect(EventType).toEqual({
      CLICK: OsEventTypeList.CLICK_EVENT,
      SCROLL_TOP: OsEventTypeList.SCROLL_TOP_EVENT,
      SCROLL_BOTTOM: OsEventTypeList.SCROLL_BOTTOM_EVENT,
      DOUBLE_CLICK: OsEventTypeList.DOUBLE_CLICK_EVENT,
      FOREGROUND_ENTER: OsEventTypeList.FOREGROUND_ENTER_EVENT,
      FOREGROUND_EXIT: OsEventTypeList.FOREGROUND_EXIT_EVENT,
      ABNORMAL_EXIT: OsEventTypeList.ABNORMAL_EXIT_EVENT,
      SYSTEM_EXIT: OsEventTypeList.SYSTEM_EXIT_EVENT,
      IMU_DATA_REPORT: OsEventTypeList.IMU_DATA_REPORT,
      LONG_PRESS: OsEventTypeList.LONG_PRESS_EVENT,
      LONG_PRESS_RELEASE: OsEventTypeList.LONG_PRESS_RELEASE_EVENT,
    })
  })

  it('mirrored event-source values match the installed SDK', () => {
    expect(EventSource).toEqual({
      NONE: EventSourceType.TOUCH_EVENT_FORM_DUMMY_NULL,
      TEMPLE_R: EventSourceType.TOUCH_EVENT_FROM_GLASSES_R,
      RING: EventSourceType.TOUCH_EVENT_FROM_RING,
      TEMPLE_L: EventSourceType.TOUCH_EVENT_FROM_GLASSES_L,
    })
  })
})
