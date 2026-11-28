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
