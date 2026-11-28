// P13: a few seconds of the speaker's voice on the phone, for a spoken correction. The clip goes to
// our laptop service and on to the speech service to be heard; it isn't kept anywhere.

export const MAX_CLIP_MS = 6000

/** Can this WebView record? (The Even app's may not: then a recorded file can be picked instead.) */
export const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

/** Start recording; `stop()` ends it early. Resolves with the clip (stops itself after MAX_CLIP_MS). */
export async function recordClip(): Promise<{ stop: () => void; done: Promise<Blob> }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const rec = new MediaRecorder(stream)
  const chunks: Blob[] = []
  rec.ondataavailable = e => e.data.size && chunks.push(e.data)
  const done = new Promise<Blob>(resolve => {
    rec.onstop = () => {
      for (const t of stream.getTracks()) t.stop()
      resolve(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }))
    }
  })
  rec.start()
  const timer = setTimeout(() => rec.state === 'recording' && rec.stop(), MAX_CLIP_MS)
  return {
    stop: () => {
      clearTimeout(timer)
      if (rec.state === 'recording') rec.stop()
    },
    done,
  }
}

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
