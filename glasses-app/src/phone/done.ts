// Done: one button at the bottom of a screen, there while you scroll, so nobody has to find Back to know their
// work is kept. `run` saves whatever is still pending and moves on; it returns a problem to show instead.
import { h } from './dom'

export function doneBar(run: () => Promise<string | null | void>, label = 'Done') {
  const msg = h('p', { class: 'ph-warn-text', role: 'status' })
  const btn = h('button', { class: 'primary ph-big' }, label)
  btn.addEventListener('click', async () => {
    btn.disabled = true
    msg.textContent = ''
    try {
      const problem = await run()
      if (problem) msg.textContent = problem
    } catch {
      msg.textContent = 'Couldn’t save that. Try again.'
    } finally {
      btn.disabled = false
    }
  })
  return h('div', { class: 'ph-donebar' }, msg, btn)
}

/** Edits on screen that haven't been confirmed or cancelled (an open Fix, Other value, typed page text). */
export function openEdits(root: ParentNode): boolean {
  return [...root.querySelectorAll('.ph-editing')].some(el => !el.closest('.ph-donebar'))
}
