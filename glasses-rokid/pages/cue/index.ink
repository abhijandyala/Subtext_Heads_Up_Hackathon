<script def>
{
  "navigationBarTitleText": "Subtext"
}
</script>

<script setup lang="ts">
// The lens during a pitch: one cue at the bottom, the top kept clear so the
// room stays visible. A temple tap (Enter) hides it; a double tap
// brings it back (Rokid sends it as Backspace). See lib/taps.ts and docs/rokid/aiui-notes.md, Q3 and Q4.
// AIUI's TypeScript can't mix type and value names in one import, so they're split.
import { initialTaps, onKey } from '../../lib/taps.ts'
import type { TapState } from '../../lib/taps.ts'

export default {
  data: {
    visible: true,
    label: 'NEXT · SLIDE 3',
    cue: 'Traction · School pilot',
    status: 'Tap to hide · double tap to show',
    lastKey: '',
  },

  onLoad() {
    this.taps = initialTaps(true) as TapState
  },

  press(code: string) {
    const r = onKey(this.taps, code, Date.now())
    this.taps = r.state
    // One setData per input (docs: 0-guide/performance/runtime).
    this.setData({ visible: r.state.visible, lastKey: code })
    return r.consumed
  },

  onKeyUp(event: { code: string; preventDefault(): void }) {
    // Take over the keys taps.ts handles (Enter, GlobalHook, Backspace on a hidden cue)
    // so Rokid does not also run its default. Swipes keep Rokid behaviour for now.
    if (this.press(event.code)) event.preventDefault()
  },

  // A click in the browser preview or Studio's simulator counts as a temple tap.
  handleTap() {
    this.press('Enter')
  },
}
</script>

<page>
  <view class="lens" bindtap="handleTap">
    <view class="block" ink:if="{{ visible }}">
      <text class="label">{{ label }}</text>
      <text class="cue">{{ cue }}</text>
    </view>
    <text class="status">{{ status }}</text>
    <text class="debug" ink:if="{{ lastKey }}">key {{ lastKey }}</text>
  </view>
</page>

<style>
/* Rokid monochrome green: one colour, hierarchy by opacity (100 / 60 / 40 %),
   black is see-through. Canvas 480 x 352. (docs: 6-design/visual/monochrome) */
.lens {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  height: 352px;
  padding: 0 12px 14px;
  background: #000000;
}

.block {
  display: flex;
  flex-direction: column;
  margin-bottom: 8px;
}

.label,
.cue,
.status,
.debug {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.label {
  font-family: sans-serif;
  font-size: 13px;
  font-weight: 600;
  color: rgba(64, 255, 94, 0.6);
  margin-bottom: 4px;
}

.cue {
  font-family: monospace;
  font-size: 24px;
  font-weight: 700;
  color: #40ff5e;
}

.status {
  font-family: sans-serif;
  font-size: 13px;
  color: rgba(64, 255, 94, 0.4);
}

.debug {
  font-family: monospace;
  font-size: 11px;
  color: rgba(64, 255, 94, 0.4);
}
</style>
