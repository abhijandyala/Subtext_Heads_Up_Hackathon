// Pictures of a PowerPoint's slides, for the phone (loaded only when one is uploaded: it's sizeable).
import type { ZipLib } from './office'
import { drawPptx } from './pptx-draw'

export async function drawSlides(data: ArrayBuffer, each: (slideIdx: number, image: string, total: number) => Promise<void>, width = 960) {
  const JSZip = ((await import('jszip')) as unknown as { default: ZipLib }).default
  await drawPptx(data, JSZip, each, width)
}
