// Message IDs must be unique per sender; the app dedupes on them.
const prefix = Math.random().toString(36).slice(2, 6)
let n = 0
export const msgId = () => `svc-${prefix}-${++n}`
