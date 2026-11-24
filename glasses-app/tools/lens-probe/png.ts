// Minimal PNG decoder for the simulator's lens screenshots (8-bit RGBA or
// RGB, non-interlaced), so the measurement tools need no extra dependency.
import { inflateSync } from 'node:zlib'

export interface Image {
  width: number
  height: number
  /** RGBA, 4 bytes per pixel */
  data: Uint8Array
}

export function decodePng(buf: Uint8Array): Image {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10]
  if (!sig.every((b, i) => buf[i] === b)) throw new Error('not a PNG')
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let pos = 8
  let width = 0
  let height = 0
  let colorType = 0
  const idat: Uint8Array[] = []
  while (pos < buf.length) {
    const len = view.getUint32(pos)
    const type = String.fromCharCode(...buf.subarray(pos + 4, pos + 8))
    const body = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      const h = new DataView(body.buffer, body.byteOffset, body.byteLength)
      width = h.getUint32(0)
      height = h.getUint32(4)
      const bitDepth = body[8]
      colorType = body[9]
      if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2) || body[12] !== 0) {
        throw new Error(`unsupported PNG (depth ${bitDepth}, color ${colorType}, interlace ${body[12]})`)
      }
    } else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    pos += 12 + len
  }

  const bpp = colorType === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const out = new Uint8Array(width * height * 4)
  const prev = new Uint8Array(stride)
  const cur = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0
      const b = prev[x]
      const c = x >= bpp ? prev[x - bpp] : 0
      let v = line[x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      cur[x] = v & 0xff
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      out[o] = cur[x * bpp]
      out[o + 1] = cur[x * bpp + 1]
      out[o + 2] = cur[x * bpp + 2]
      out[o + 3] = bpp === 4 ? cur[x * bpp + 3] : 255
    }
    prev.set(cur)
  }
  return { width, height, data: out }
}

/** Lit = alpha > 0 (simulator: brightness levels show up as alpha). */
export function lit(img: Image, x: number, y: number): number {
  return img.data[(y * img.width + x) * 4 + 3]
}

/** Bounding box of lit pixels inside a band of rows, or null if none. */
export function litBox(img: Image, y0: number, y1: number, x0 = 0, x1 = img.width) {
  let minX = Infinity
  let maxX = -1
  let minY = Infinity
  let maxY = -1
  let sum = 0
  let count = 0
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
      const a = lit(img, x, y)
      if (a > 0) {
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)
        sum += a
        count += 1
      }
    }
  }
  return count === 0 ? null : { minX, maxX, minY, maxY, count, meanAlpha: sum / count }
}
