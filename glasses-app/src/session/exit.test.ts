import { describe, expect, it } from 'vitest'
import { ExitFlow } from './exit'

describe('G15 option (a): double tap and the exit dialog', () => {
  it('double tap recalls during a session', () => {
    const f = new ExitFlow()
    expect(f.doubleTap('armed')).toBe('recall')
    expect(f.doubleTap('live')).toBe('recall')
    expect(f.exiting).toBe(false)
  })

  it('double tap opens the exit dialog before Start and after End, once', () => {
    for (const phase of ['idle', 'ended'] as const) {
      const f = new ExitFlow()
      expect(f.doubleTap(phase)).toBe('open_exit_dialog')
      expect(f.exiting).toBe(true)
      expect(f.doubleTap(phase)).toBe('none')
    }
  })

  it('reads the inverted foreground events while the dialog is up', () => {
    const f = new ExitFlow()
    f.doubleTap('idle')
    expect(f.lifecycle('fg_enter')).toBe('dialog_shown')
    expect(f.lifecycle('fg_exit')).toBe('dialog_cancelled') // "No"
    expect(f.exiting).toBe(false)
    // back to normal meaning afterwards
    expect(f.lifecycle('fg_exit')).toBe('backgrounded')
    expect(f.lifecycle('fg_enter')).toBe('foregrounded')
  })

  it('"Yes" (system exit) shuts down, and nothing happens after that', () => {
    const f = new ExitFlow()
    f.doubleTap('ended')
    expect(f.lifecycle('system_exit')).toBe('shutdown')
    expect(f.doubleTap('idle')).toBe('none')
    expect(f.lifecycle('fg_enter')).toBe('none')
  })

  it('a system exit mid-session shuts down (system menu Close); an abnormal exit keeps it resumable', () => {
    expect(new ExitFlow().lifecycle('system_exit')).toBe('shutdown')
    expect(new ExitFlow().lifecycle('abnormal_exit')).toBe('crashed')
  })

  it('a failed dialog request leaves the app usable', () => {
    const f = new ExitFlow()
    f.doubleTap('idle')
    f.dialogFailed()
    expect(f.doubleTap('idle')).toBe('open_exit_dialog')
  })
})
