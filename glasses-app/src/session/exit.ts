// G15: what a double tap and the lifecycle events mean, decided as option (a):
// - during a session (armed or live), double tap = recall (PRD p.12, brief p.2);
// - before Start and after End, double tap = Even's exit dialog
//   (shutDownPageContainer(1)), as Even's QA rule requires on the root page.
// Exiting mid-session goes through the system menu's Close or End on the phone.
//
// The exit dialog inverts foreground events: FOREGROUND_ENTER while it shows,
// FOREGROUND_EXIT when the wearer picks "No", SYSTEM_EXIT on "Yes". So the
// "exiting" flag is armed synchronously, before the dialog is requested, and
// foreground events are read through it. Pure: the app performs the actions.
import type { IntentKind } from '../input/normalize'
import type { SessionPhase } from './state'

export type ExitAction =
  | 'recall' // double tap during a session
  | 'open_exit_dialog' // double tap on idle/ended: call shutDownPageContainer(1)
  | 'dialog_shown' // fg_enter while the dialog is up: nothing to do
  | 'dialog_cancelled' // "No": back to the app as it was
  | 'shutdown' // the wearer is closing the app: end the session, stop the mic, close the socket
  | 'crashed' // abnormal exit: save the session so the next start resumes it (G16)
  | 'backgrounded' // real foreground exit (G16 marks a capture gap)
  | 'foregrounded' // real foreground enter (G16 re-arms the mic)
  | 'none'

export class ExitFlow {
  /** True from the moment the dialog is requested until it is answered. */
  exiting = false
  /** Set once a shutdown was decided; later events change nothing. */
  closed = false

  doubleTap(phase: SessionPhase): ExitAction {
    if (this.closed) return 'none'
    if (phase === 'armed' || phase === 'live') return 'recall'
    if (this.exiting) return 'none' // dialog already requested
    this.exiting = true
    return 'open_exit_dialog'
  }

  /** The dialog request failed: the app keeps running. */
  dialogFailed() {
    this.exiting = false
  }

  lifecycle(kind: IntentKind): ExitAction {
    if (this.closed) return 'none'
    switch (kind) {
      case 'fg_enter':
        return this.exiting ? 'dialog_shown' : 'foregrounded'
      case 'fg_exit':
        if (this.exiting) {
          this.exiting = false
          return 'dialog_cancelled'
        }
        return 'backgrounded'
      case 'system_exit':
        this.exiting = false
        this.closed = true
        return 'shutdown'
      case 'abnormal_exit':
        // Not the wearer's choice: keep the session resumable instead of ending it.
        this.exiting = false
        this.closed = true
        return 'crashed'
      default:
        return 'none'
    }
  }
}
