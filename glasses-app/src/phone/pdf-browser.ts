// pdf.js for the phone screen, loaded only when a PDF is picked (it's large),
// with its own worker so reading a deck never freezes the page.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { pdfToUnits, type PdfLib, type Unit } from './extract'

let lib: Promise<PdfLib> | null = null

export function loadPdfLib(): Promise<PdfLib> {
  lib ??= import('pdfjs-dist').then(m => {
    m.GlobalWorkerOptions.workerSrc = workerUrl
    return m as unknown as PdfLib
  })
  return lib
}

export async function readPdf(data: ArrayBuffer, onPage?: (done: number, total: number) => void): Promise<Unit[]> {
  return pdfToUnits(new Uint8Array(data), await loadPdfLib(), onPage)
}

/** Draw every page as a JPEG (a data: URL), so the speaker sees the slides they uploaded, not just their text.
 *  Fonts are drawn properly here (unlike reading, which only needs the text). Pages go one at a time. */
export async function drawPages(data: ArrayBuffer, each: (idx: number, image: string, total: number) => Promise<void>, width = 900): Promise<void> {
  const pdfjs = (await loadPdfLib()) as unknown as {
    getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; verbosity?: number }): { promise: Promise<DrawDoc>; destroy(): Promise<void> }
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false, verbosity: 0 })
  try {
    const doc = await task.promise
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff' // a PDF page is white unless it says otherwise
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      page.cleanup?.()
      await each(n - 1, canvas.toDataURL('image/jpeg', 0.8), doc.numPages)
    }
  } finally {
    await task.destroy().catch(() => {})
  }
}

interface DrawDoc {
  numPages: number
  getPage(n: number): Promise<{
    getViewport(o: { scale: number }): { width: number; height: number }
    render(o: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> }
    cleanup?(): void
  }>
}
