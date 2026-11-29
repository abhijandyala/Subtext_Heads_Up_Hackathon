// PowerPoint slides as pictures, drawn on the phone, so the speaker sees the deck they uploaded (like a PDF's
// pages). A .pptx is a zip of XML: each slide lists its shapes (position, fill, outline, text) and pictures, and
// inherits a background, decorations, placeholder positions and text styles from its layout and master, with
// colours and fonts from the theme. This draws that on a canvas. It covers what decks use most (pictures,
// text boxes and placeholders, filled and outlined shapes incl. custom outlines, groups, rotation, gradients,
// backgrounds); charts, tables and SmartArt show as a light box. Fonts the phone doesn't have fall back.
import type { ZipLib } from './office'

interface ZipEntry {
  async(type: 'string'): Promise<string>
  async(type: 'blob'): Promise<Blob>
}
interface Zip {
  file(path: string): ZipEntry | null
}
type El = Element

const EMU_PER_PT = 12700
const kids = (el: El | null | undefined, name: string): El[] => (el ? [...el.children].filter(c => c.localName === name) : [])
const kid = (el: El | null | undefined, ...path: string[]): El | null => {
  let cur: El | null | undefined = el
  for (const p of path) cur = kids(cur, p)[0]
  return cur ?? null
}
const num = (el: El | null | undefined, attr: string, dflt = 0) => {
  const v = el?.getAttribute(attr)
  return v == null || v === '' ? dflt : Number(v)
}
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml').documentElement
const resolve = (base: string, target: string) => {
  const out: string[] = []
  for (const p of (target.startsWith('/') ? target.slice(1) : `${base}/${target}`).split('/')) if (p === '..') out.pop()
  else if (p && p !== '.') out.push(p)
  return out.join('/')
}
const dirOf = (path: string) => path.replace(/\/[^/]+$/, '')
const relsPath = (path: string) => `${dirOf(path)}/_rels/${path.split('/').pop()}.rels`

// ── colours ────────────────────────────────────────────────────────────────
type Rgb = { r: number; g: number; b: number; a: number }
function hsl(c: Rgb): [number, number, number] {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}
function fromHsl(h: number, s: number, l: number, a: number): Rgb {
  if (s === 0) return { r: l * 255, g: l * 255, b: l * 255, a }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const f = (t: number) => {
    t = (t + 1) % 1
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
  }
  return { r: f(h + 1 / 3) * 255, g: f(h) * 255, b: f(h - 1 / 3) * 255, a }
}
const css = (c: Rgb) => `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${Math.max(0, Math.min(1, c.a))})`
const hex = (v: string): Rgb => ({ r: parseInt(v.slice(0, 2), 16), g: parseInt(v.slice(2, 4), 16), b: parseInt(v.slice(4, 6), 16), a: 1 })
const PRESET: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080' }

interface Theme { colors: Record<string, string>; major: string; minor: string }

/** The colour inside a fill-ish element (srgbClr, schemeClr, sysClr, prstClr), with its modifiers. */
function colorOf(holder: El | null | undefined, theme: Theme, map: Record<string, string>, placeholderColor?: Rgb): Rgb | null {
  const c = holder && [...holder.children].find(x => ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr'].includes(x.localName))
  if (!c) return null
  let rgb: Rgb
  if (c.localName === 'srgbClr') rgb = hex(c.getAttribute('val') ?? '000000')
  else if (c.localName === 'sysClr') rgb = hex(c.getAttribute('lastClr') ?? (c.getAttribute('val') === 'window' ? 'FFFFFF' : '000000'))
  else if (c.localName === 'prstClr') rgb = hex(PRESET[c.getAttribute('val') ?? ''] ?? '000000')
  else if (c.localName === 'scrgbClr') rgb = { r: (num(c, 'r') / 100000) * 255, g: (num(c, 'g') / 100000) * 255, b: (num(c, 'b') / 100000) * 255, a: 1 }
  else {
    const v = c.getAttribute('val') ?? 'tx1'
    if (v === 'phClr' && placeholderColor) rgb = { ...placeholderColor }
    else rgb = hex(theme.colors[map[v] ?? v] ?? '000000')
  }
  for (const m of c.children) {
    const val = num(m, 'val') / 100000
    if (m.localName === 'alpha') rgb.a = val
    else if (m.localName === 'lumMod' || m.localName === 'lumOff') {
      const [h, s, l] = hsl(rgb)
      rgb = fromHsl(h, s, Math.min(1, m.localName === 'lumMod' ? l * val : l + val), rgb.a)
    } else if (m.localName === 'tint') rgb = { r: rgb.r + (255 - rgb.r) * (1 - val), g: rgb.g + (255 - rgb.g) * (1 - val), b: rgb.b + (255 - rgb.b) * (1 - val), a: rgb.a }
    else if (m.localName === 'shade') rgb = { r: rgb.r * val, g: rgb.g * val, b: rgb.b * val, a: rgb.a }
  }
  return rgb
}

// ── the slide's parts ──────────────────────────────────────────────────────
interface Part {
  root: El
  path: string
  rels: Map<string, string> // rId → zip path
}
interface Slide {
  slide: Part
  layout: Part | null
  master: Part | null
  theme: Theme
  map: Record<string, string> // tx1 → dk1, ...
}

const DEFAULT_MAP: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }

async function loadPart(zip: Zip, path: string): Promise<Part | null> {
  const xml = await zip.file(path)?.async('string')
  if (!xml) return null
  const relsXml = await zip.file(relsPath(path))?.async('string')
  const rels = new Map<string, string>()
  for (const m of relsXml?.matchAll(/<Relationship\b[^>]*>/g) ?? []) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1]
    const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1]
    if (id && target && !/TargetMode="External"/.test(m[0])) rels.set(id, resolve(dirOf(path), target))
  }
  return { root: parse(xml), path, rels }
}
const relOfType = async (zip: Zip, part: Part, type: string) => {
  const relsXml = (await zip.file(relsPath(part.path))?.async('string')) ?? ''
  const m = [...relsXml.matchAll(/<Relationship\b[^>]*>/g)].find(x => new RegExp(`Type="[^"]*/${type}"`).test(x[0]))
  const target = m && /\bTarget="([^"]+)"/.exec(m[0])?.[1]
  return target ? resolve(dirOf(part.path), target) : null
}

function themeOf(root: El | null): Theme {
  const colors: Record<string, string> = {}
  const scheme = root && kid(root, 'themeElements', 'clrScheme')
  for (const c of scheme ? [...scheme.children] : []) {
    const v = kid(c, 'srgbClr')?.getAttribute('val') ?? kid(c, 'sysClr')?.getAttribute('lastClr')
    if (v) colors[c.localName] = v
  }
  const fonts = root && kid(root, 'themeElements', 'fontScheme')
  return { colors, major: kid(fonts, 'majorFont', 'latin')?.getAttribute('typeface') ?? 'Calibri Light', minor: kid(fonts, 'minorFont', 'latin')?.getAttribute('typeface') ?? 'Calibri' }
}

// ── placeholders and text styles ───────────────────────────────────────────
const phOf = (sp: El) => kid(sp, 'nvSpPr', 'nvPr', 'ph') ?? kid(sp, 'nvPicPr', 'nvPr', 'ph')
const phType = (ph: El | null) => ph?.getAttribute('type') ?? (ph ? 'body' : null)
function findPh(part: Part | null, ph: El): El | null {
  if (!part) return null
  const tree = kid(part.root, 'cSld', 'spTree')
  const all = [...(tree?.getElementsByTagNameNS('*', 'sp') ?? [])]
  const idx = ph.getAttribute('idx')
  const type = phType(ph)
  return (
    (idx != null && all.find(s => phOf(s)?.getAttribute('idx') === idx)) ||
    all.find(s => phType(phOf(s)) === type) ||
    (type === 'ctrTitle' ? all.find(s => phType(phOf(s)) === 'title') : null) ||
    (type === 'subTitle' ? all.find(s => phType(phOf(s)) === 'body') : null) ||
    null
  )
}
/** A shape and the placeholders it inherits from (layout, then master), nearest first. */
function chain(sp: El, s: Slide): El[] {
  const ph = phOf(sp)
  if (!ph) return [sp]
  const fromLayout = findPh(s.layout, ph)
  const fromMaster = fromLayout ? findPh(s.master, phOf(fromLayout) ?? ph) : findPh(s.master, ph)
  return [sp, fromLayout, fromMaster].filter((x): x is El => !!x)
}
function masterStyle(s: Slide, sp: El): El | null {
  const type = phType(phOf(sp))
  const styles = kid(s.master?.root, 'txStyles')
  return type === 'title' || type === 'ctrTitle' ? kid(styles, 'titleStyle') : type ? kid(styles, 'bodyStyle') : kid(styles, 'otherStyle')
}

// ── geometry ───────────────────────────────────────────────────────────────
/** Where PowerPoint puts a placeholder that nothing positions (a file without layouts), as slide fractions. */
function defaultBox(type: string | null, W: number, H: number): Box {
  const [x, y, w, h] = type === 'ctrTitle' ? [0.075, 0.3, 0.85, 0.2] : type === 'subTitle' ? [0.15, 0.53, 0.7, 0.2] : type === 'title' ? [0.05, 0.05, 0.9, 0.18] : [0.05, 0.26, 0.9, 0.64]
  return { x: x * W, y: y * H, w: w * W, h: h * H, rot: 0, flipH: false, flipV: false }
}
/** Text size when nothing (shape, layout, master) sets one, in points. */
const defaultSize = (type: string | null) => (type === 'title' || type === 'ctrTitle' ? 44 : type === 'subTitle' ? 32 : type ? 28 : 18)
interface Box { x: number; y: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean }
type Map2 = (b: Box) => Box
const ident: Map2 = b => b
function boxOf(xfrm: El | null, map: Map2): Box | null {
  const off = kid(xfrm, 'off')
  const ext = kid(xfrm, 'ext')
  if (!off || !ext) return null
  return map({ x: num(off, 'x'), y: num(off, 'y'), w: num(ext, 'cx'), h: num(ext, 'cy'), rot: num(xfrm, 'rot') / 60000, flipH: xfrm?.getAttribute('flipH') === '1', flipV: xfrm?.getAttribute('flipV') === '1' })
}

interface Painter {
  ctx: CanvasRenderingContext2D
  k: number // px per EMU
  W: number // slide size, EMU
  H: number
  zip: Zip
  images: Map<string, Promise<CanvasImageSource | null>>
}

async function image(p: Painter, path: string): Promise<CanvasImageSource | null> {
  if (!p.images.has(path)) {
    p.images.set(
      path,
      (async () => {
        const blob = await p.zip.file(path)?.async('blob')
        if (!blob) return null
        const type = /\.svg$/i.test(path) ? 'image/svg+xml' : /\.png$/i.test(path) ? 'image/png' : /\.jpe?g$/i.test(path) ? 'image/jpeg' : /\.gif$/i.test(path) ? 'image/gif' : /\.webp$/i.test(path) ? 'image/webp' : ''
        if (!type) return null // EMF/WMF and the like: browsers can't draw them
        const url = URL.createObjectURL(new Blob([blob], { type }))
        try {
          const img = new Image()
          img.decoding = 'async'
          img.src = url
          await img.decode()
          return img
        } catch {
          return null
        } finally {
          setTimeout(() => URL.revokeObjectURL(url), 30_000)
        }
      })(),
    )
  }
  return p.images.get(path)!
}

/** Run `draw` in the box's own space (0,0 → w,h in px), rotated and flipped like the shape. */
function inBox(p: Painter, b: Box, draw: (w: number, h: number) => void) {
  const { ctx, k } = p
  ctx.save()
  ctx.translate((b.x + b.w / 2) * k, (b.y + b.h / 2) * k)
  if (b.rot) ctx.rotate((b.rot * Math.PI) / 180)
  ctx.scale(b.flipH ? -1 : 1, b.flipV ? -1 : 1)
  ctx.translate((-b.w / 2) * k, (-b.h / 2) * k)
  draw(b.w * k, b.h * k)
  ctx.restore()
}

/** The shape's outline as a path (preset rect/roundRect/ellipse/triangle…, or its custom geometry). */
function outline(ctx: CanvasRenderingContext2D, spPr: El | null, w: number, h: number) {
  ctx.beginPath()
  const cust = kid(spPr, 'custGeom')
  if (cust) {
    for (const path of kids(kid(cust, 'pathLst'), 'path')) {
      const pw = num(path, 'w', w) || w
      const ph = num(path, 'h', h) || h
      const pt = (e: El) => [(num(e, 'x') / pw) * w, (num(e, 'y') / ph) * h] as const
      for (const cmd of path.children) {
        const pts = kids(cmd, 'pt').map(pt)
        if (cmd.localName === 'moveTo' && pts[0]) ctx.moveTo(...pts[0])
        else if (cmd.localName === 'lnTo' && pts[0]) ctx.lineTo(...pts[0])
        else if (cmd.localName === 'cubicBezTo' && pts.length === 3) ctx.bezierCurveTo(...pts[0], ...pts[1], ...pts[2])
        else if (cmd.localName === 'quadBezTo' && pts.length === 2) ctx.quadraticCurveTo(...pts[0], ...pts[1])
        else if (cmd.localName === 'close') ctx.closePath()
      }
    }
    return
  }
  const prst = kid(spPr, 'prstGeom')?.getAttribute('prst') ?? 'rect'
  if (prst === 'ellipse') ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  else if (prst === 'roundRect') {
    const adj = kid(kid(spPr, 'prstGeom'), 'avLst')?.children[0]?.getAttribute('fmla')
    const r = Math.min(w, h) * (adj ? Number(/val (\d+)/.exec(adj)?.[1] ?? 16667) / 100000 : 0.16667)
    ctx.roundRect(0, 0, w, h, r)
  } else if (prst === 'triangle') (ctx.moveTo(w / 2, 0), ctx.lineTo(w, h), ctx.lineTo(0, h), ctx.closePath())
  else if (prst === 'line' || prst === 'straightConnector1') (ctx.moveTo(0, 0), ctx.lineTo(w, h))
  else ctx.rect(0, 0, w, h)
}

async function paintFill(p: Painter, s: Slide, part: Part, fillHolder: El | null, w: number, h: number, styleColor?: Rgb | null): Promise<boolean> {
  const { ctx } = p
  if (!fillHolder) return false
  if (kid(fillHolder, 'noFill')) return true
  const solid = kid(fillHolder, 'solidFill')
  if (solid) {
    const c = colorOf(solid, s.theme, s.map, styleColor ?? undefined)
    if (c) (ctx.fillStyle = css(c)), ctx.fill()
    return true
  }
  const grad = kid(fillHolder, 'gradFill')
  if (grad) {
    const stops = kids(kid(grad, 'gsLst'), 'gs')
    const ang = ((num(kid(grad, 'lin'), 'ang', 5400000) / 60000) * Math.PI) / 180
    const cx = w / 2, cy = h / 2, len = (Math.abs(w * Math.cos(ang)) + Math.abs(h * Math.sin(ang))) / 2
    const g = kid(grad, 'path') ? ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) / 2) : ctx.createLinearGradient(cx - Math.cos(ang) * len, cy - Math.sin(ang) * len, cx + Math.cos(ang) * len, cy + Math.sin(ang) * len)
    for (const st of stops) {
      const c = colorOf(st, s.theme, s.map, styleColor ?? undefined)
      if (c) g.addColorStop(Math.max(0, Math.min(1, num(st, 'pos') / 100000)), css(c))
    }
    ctx.fillStyle = g
    ctx.fill()
    return true
  }
  const blipFill = kid(fillHolder, 'blipFill')
  if (blipFill) {
    const id = kid(blipFill, 'blip')?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ?? kid(blipFill, 'blip')?.getAttribute('r:embed')
    const path = id && part.rels.get(id)
    const img = path ? await image(p, path) : null
    if (img) {
      ctx.save()
      ctx.clip()
      drawCropped(ctx, img, kid(blipFill, 'srcRect'), w, h)
      ctx.restore()
    }
    return true
  }
  return false
}

function drawCropped(ctx: CanvasRenderingContext2D, img: CanvasImageSource, src: El | null, w: number, h: number) {
  const iw = (img as HTMLImageElement).naturalWidth || (img as ImageBitmap).width
  const ih = (img as HTMLImageElement).naturalHeight || (img as ImageBitmap).height
  if (!iw || !ih) return
  const l = num(src, 'l') / 100000, t = num(src, 't') / 100000, r = num(src, 'r') / 100000, b = num(src, 'b') / 100000
  const sx = l * iw, sy = t * ih, sw = iw * (1 - l - r), sh = ih * (1 - t - b)
  if (sw > 0 && sh > 0) ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h)
}

// ── text ───────────────────────────────────────────────────────────────────
interface RunStyle { size: number; bold: boolean; italic: boolean; color: Rgb; face: string; caps: boolean; underline: boolean }
interface Word { text: string; style: RunStyle; space: boolean }

/** lvlNpPr for this paragraph level from a list style (shape's own, its placeholders', the master's). */
const lvlPr = (lst: El | null, lvl: number) => kid(lst, `lvl${lvl + 1}pPr`)

function runStyle(rPr: El | null, levels: Array<El | null>, s: Slide, styleFont: Rgb | null, fontScale: number, size = 18): RunStyle {
  // Nearest first: the run, then each level's default run properties.
  const all = [rPr, ...levels.map(l => kid(l, 'defRPr'))].filter((x): x is El => !!x)
  const attr = (name: string) => all.find(e => e.hasAttribute(name))?.getAttribute(name) ?? null
  const fill = all.map(e => kid(e, 'solidFill')).find(Boolean)
  const color = (fill && colorOf(fill, s.theme, s.map)) || styleFont || hex(s.theme.colors[s.map.tx1 ?? 'dk1'] ?? '000000')
  let face = all.map(e => kid(e, 'latin')?.getAttribute('typeface')).find(Boolean) ?? '+mn-lt'
  face = face === '+mj-lt' ? s.theme.major : face === '+mn-lt' ? s.theme.minor : face
  return { size: (Number(attr('sz') ?? size * 100) / 100) * fontScale, bold: attr('b') === '1' || attr('b') === 'true', italic: attr('i') === '1', color, face, caps: attr('cap') === 'all', underline: !!attr('u') && attr('u') !== 'none' }
}
const fontCss = (st: RunStyle, k: number) => `${st.italic ? 'italic ' : ''}${st.bold ? 700 : 400} ${st.size * EMU_PER_PT * k}px "${st.face}", "Inter Variable", -apple-system, Helvetica, Arial, sans-serif`

function paintText(p: Painter, s: Slide, sp: El, ch: El[], w: number, h: number) {
  const { ctx, k } = p
  const body = kid(sp, 'txBody')
  if (!body) return
  const bodyPrs = ch.map(e => kid(e, 'txBody', 'bodyPr'))
  const bp = (a: string) => bodyPrs.find(b => b?.hasAttribute(a))?.getAttribute(a) ?? null
  const lIns = Number(bp('lIns') ?? 91440) * k, rIns = Number(bp('rIns') ?? 91440) * k, tIns = Number(bp('tIns') ?? 45720) * k, bIns = Number(bp('bIns') ?? 45720) * k
  const anchor = bp('anchor') ?? 't'
  const noWrap = bp('wrap') === 'none'
  const auto = bodyPrs.map(b => kid(b, 'normAutofit')).find(Boolean)
  const fontScale = num(auto, 'fontScale', 100000) / 100000
  const spacingCut = 1 - num(auto, 'lnSpcReduction', 0) / 100000
  const styleFont = colorOf(kid(sp, 'style', 'fontRef'), s.theme, s.map)
  const dsz = defaultSize(phType(phOf(sp)))
  const lists = [...ch.map(e => kid(e, 'txBody', 'lstStyle')), masterStyle(s, sp)]
  const boxW = Math.max(1, w - lIns - rIns)
  type Line = { words: Word[]; width: number; height: number; ascent: number; align: string; indent: number; before: number; after: number }
  const lines: Line[] = []
  for (const para of kids(body, 'p')) {
    const pPr = kid(para, 'pPr')
    const lvl = num(pPr, 'lvl')
    const levels = [pPr, ...lists.map(l => lvlPr(l, lvl))]
    const pAttr = (a: string) => levels.find(l => l?.hasAttribute(a))?.getAttribute(a) ?? null
    const align = pAttr('algn') ?? 'l'
    const marL = Number(pAttr('marL') ?? 0) * k
    const spc = (name: string) => levels.map(l => kid(l, name)).find(Boolean)
    const lnPct = (num(kid(spc('lnSpc'), 'spcPct'), 'val', 100000) / 100000) * spacingCut
    const ptsOf = (el: El | null | undefined) => (kid(el, 'spcPts') ? (num(kid(el, 'spcPts'), 'val') / 100) * EMU_PER_PT * k : 0)
    const before = ptsOf(spc('spcBef')), after = ptsOf(spc('spcAft'))
    const words: Word[] = []
    const base = runStyle(kid(para, 'endParaRPr'), levels, s, styleFont, fontScale, dsz)
    // A bullet, when the paragraph (or its style) has one and there's text.
    const bu = levels.map(l => l && [...l.children].find(c => c.localName === 'buChar' || c.localName === 'buNone' || c.localName === 'buAutoNum')).find(Boolean)
    const hasText = [...para.children].some(r => (r.localName === 'r' || r.localName === 'fld') && (kid(r, 't')?.textContent ?? '').trim())
    if (bu?.localName === 'buChar' && hasText) words.push({ text: `${bu.getAttribute('char') ?? '•'} `, style: runStyle(kid(kids(para, 'r')[0], 'rPr'), levels, s, styleFont, fontScale, dsz), space: false })
    for (const r of para.children) {
      if (r.localName === 'br') {
        words.push({ text: '\n', style: base, space: false })
        continue
      }
      if (r.localName !== 'r' && r.localName !== 'fld') continue
      const st = runStyle(kid(r, 'rPr'), levels, s, styleFont, fontScale, dsz)
      let t = kid(r, 't')?.textContent ?? ''
      if (st.caps) t = t.toUpperCase()
      for (const [i, part] of t.split(/(\s+)/).entries()) if (part) words.push({ text: part, style: st, space: i % 2 === 1 })
    }
    // Wrap into lines.
    let cur: Line = { words: [], width: 0, height: 0, ascent: 0, align, indent: marL, before, after: 0 }
    const push = () => {
      const tallest = Math.max(...cur.words.map(w2 => w2.style.size), base.size) * EMU_PER_PT * k
      cur.height = tallest * 1.2 * lnPct
      cur.ascent = tallest * 0.95
      lines.push(cur)
      cur = { words: [], width: 0, height: 0, ascent: 0, align, indent: marL, before: 0, after: 0 }
    }
    for (const wd of words) {
      if (wd.text === '\n') {
        push()
        continue
      }
      ctx.font = fontCss(wd.style, k)
      const ww = ctx.measureText(wd.text).width
      if (!noWrap && !wd.space && cur.words.length && cur.width + ww > boxW - marL) {
        while (cur.words.length && cur.words[cur.words.length - 1].space) cur.width -= ctx.measureText(cur.words.pop()!.text).width
        push()
      }
      if (wd.space && !cur.words.length) continue
      cur.words.push(wd)
      cur.width += ww
    }
    push()
    lines[lines.length - 1].after = after
  }
  const total = lines.reduce((n, l) => n + l.before + l.height + l.after, 0)
  let y = anchor === 'ctr' ? tIns + (h - tIns - bIns - total) / 2 : anchor === 'b' ? h - bIns - total : tIns
  for (const line of lines) {
    y += line.before
    const avail = boxW - line.indent
    let x = lIns + line.indent + (line.align === 'ctr' ? (avail - line.width) / 2 : line.align === 'r' ? avail - line.width : 0)
    const baseline = y + line.ascent
    for (const wd of line.words) {
      ctx.font = fontCss(wd.style, k)
      ctx.fillStyle = css(wd.style.color)
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(wd.text, x, baseline)
      const ww = ctx.measureText(wd.text).width
      if (wd.style.underline && !wd.space) ctx.fillRect(x, baseline + 2, ww, Math.max(1, wd.style.size * EMU_PER_PT * k * 0.06))
      x += ww
    }
    y += line.height + line.after
  }
}

// ── shapes ─────────────────────────────────────────────────────────────────
async function paintTree(p: Painter, s: Slide, part: Part, tree: El | null, map: Map2, placeholders: boolean) {
  for (const el of tree ? [...tree.children] : []) {
    if (el.localName === 'grpSp') {
      const x = kid(el, 'grpSpPr', 'xfrm')
      const off = kid(x, 'off'), ext = kid(x, 'ext'), chOff = kid(x, 'chOff'), chExt = kid(x, 'chExt')
      if (!off || !ext || !chOff || !chExt) {
        await paintTree(p, s, part, el, map, placeholders)
        continue
      }
      const sx = num(chExt, 'cx') ? num(ext, 'cx') / num(chExt, 'cx') : 1
      const sy = num(chExt, 'cy') ? num(ext, 'cy') / num(chExt, 'cy') : 1
      const inner: Map2 = b => map({ ...b, x: num(off, 'x') + (b.x - num(chOff, 'x')) * sx, y: num(off, 'y') + (b.y - num(chOff, 'y')) * sy, w: b.w * sx, h: b.h * sy })
      await paintTree(p, s, part, el, inner, placeholders)
    } else if (el.localName === 'sp' || el.localName === 'cxnSp') {
      const ph = phOf(el)
      if (ph && !placeholders) continue // layouts' and masters' placeholders are only prompts ("Click to add title")
      if (ph && ['sldNum', 'dt', 'ftr', 'hdr'].includes(phType(ph) ?? '')) continue
      const ch = chain(el, s)
      const box = ch.map(e => boxOf(kid(e, 'spPr', 'xfrm'), e === el ? map : ident)).find(Boolean) ?? (ph ? defaultBox(phType(ph), p.W, p.H) : null)
      if (!box) continue
      const spPr = kid(el, 'spPr')
      const style = kid(el, 'style')
      await inBoxAsync(p, box, async (w, h) => {
          const { ctx } = p
          outline(ctx, spPr ?? kid(ch[1], 'spPr'), w, h)
          const fillColor = num(kid(style, 'fillRef'), 'idx') > 0 ? colorOf(kid(style, 'fillRef'), s.theme, s.map) : null
          const filled = (await paintFill(p, s, part, spPr, w, h, fillColor)) || ch.slice(1).some(e => kid(kid(e, 'spPr'), 'solidFill'))
          if (!filled && fillColor && el.localName === 'sp') (ctx.fillStyle = css(fillColor)), ctx.fill()
          const ln = kid(spPr, 'ln')
          const lnColor = ln && kid(ln, 'noFill') ? null : colorOf(kid(ln, 'solidFill'), s.theme, s.map) ?? (num(kid(style, 'lnRef'), 'idx') > 0 ? colorOf(kid(style, 'lnRef'), s.theme, s.map) : null)
          if (lnColor) {
            outline(ctx, spPr, w, h)
            ctx.strokeStyle = css(lnColor)
            ctx.lineWidth = Math.max(1, num(ln, 'w', 12700) * p.k)
            ctx.stroke()
          }
          paintText(p, s, el, ch, w, h)
      })
    } else if (el.localName === 'pic') {
      const box = boxOf(kid(el, 'spPr', 'xfrm'), map) ?? chain(el, s).map(e => boxOf(kid(e, 'spPr', 'xfrm'), ident)).find(Boolean)
      const blip = kid(el, 'blipFill', 'blip')
      const id = blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ?? blip?.getAttribute('r:embed')
      const path = id && part.rels.get(id)
      const img = path ? await image(p, path) : null
      const fitted = box ?? (img ? fitBox(img, p.W, p.H) : null)
      if (fitted && img) {
        await inBoxAsync(p, fitted, async (w, h) => {
          outline(p.ctx, kid(el, 'spPr'), w, h)
          p.ctx.save()
          p.ctx.clip()
          drawCropped(p.ctx, img, kid(el, 'blipFill', 'srcRect'), w, h)
          p.ctx.restore()
        })
      }
    } else if (el.localName === 'graphicFrame') {
      // Charts, tables, SmartArt: a light box where they sit.
      const box = boxOf(kid(el, 'xfrm'), map)
      if (box)
        inBox(p, box, (w, h) => {
          p.ctx.fillStyle = 'rgba(127,127,127,0.12)'
          p.ctx.strokeStyle = 'rgba(127,127,127,0.35)'
          p.ctx.lineWidth = 1
          p.ctx.fillRect(0, 0, w, h)
          p.ctx.strokeRect(0, 0, w, h)
        })
    }
  }
}

/** A picture nothing positions: centred, as large as fits in 80% of the slide. */
function fitBox(img: CanvasImageSource, W: number, H: number): Box {
  const iw = (img as HTMLImageElement).naturalWidth || 1, ih = (img as HTMLImageElement).naturalHeight || 1
  const k = Math.min((W * 0.8) / iw, (H * 0.8) / ih)
  return { x: (W - iw * k) / 2, y: (H - ih * k) / 2, w: iw * k, h: ih * k, rot: 0, flipH: false, flipV: false }
}

async function inBoxAsync(p: Painter, b: Box, draw: (w: number, h: number) => Promise<void>) {
  const { ctx, k } = p
  ctx.save()
  ctx.translate((b.x + b.w / 2) * k, (b.y + b.h / 2) * k)
  if (b.rot) ctx.rotate((b.rot * Math.PI) / 180)
  ctx.scale(b.flipH ? -1 : 1, b.flipV ? -1 : 1)
  ctx.translate((-b.w / 2) * k, (-b.h / 2) * k)
  try {
    await draw(b.w * k, b.h * k)
  } finally {
    ctx.restore()
  }
}

async function paintBackground(p: Painter, s: Slide, W: number, H: number) {
  const { ctx } = p
  for (const part of [s.slide, s.layout, s.master]) {
    const bg = kid(part?.root, 'cSld', 'bg')
    if (!part || !bg) continue
    ctx.beginPath()
    ctx.rect(0, 0, W, H)
    const bgPr = kid(bg, 'bgPr')
    if (bgPr && (await paintFill(p, s, part, bgPr, W, H))) return
    const ref = kid(bg, 'bgRef')
    const c = ref && colorOf(ref, s.theme, s.map)
    if (c) return void ((ctx.fillStyle = css(c)), ctx.fill())
  }
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, H)
}

/** Draw every slide of a .pptx as a JPEG (data: URL), in order, `width` px wide. */
export async function drawPptx(data: ArrayBuffer, zipLib: ZipLib, each: (slideIdx: number, image: string, total: number) => Promise<void>, width = 960): Promise<void> {
  const zip = (await zipLib.loadAsync(data)) as unknown as Zip
  const pres = await loadPart(zip, 'ppt/presentation.xml')
  if (!pres) return
  const sz = kid(pres.root, 'sldSz')
  const cx = num(sz, 'cx', 12192000), cy = num(sz, 'cy', 6858000)
  const ids = kids(kid(pres.root, 'sldIdLst'), 'sldId').map(e => e.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? e.getAttribute('r:id'))
  const paths = ids.map(id => (id ? pres.rels.get(id) : undefined)).filter((x): x is string => !!x)
  const images = new Map<string, Promise<CanvasImageSource | null>>()
  const themes = new Map<string, Theme>()
  for (const [i, path] of paths.entries()) {
    const slide = await loadPart(zip, path)
    if (!slide) continue
    const layoutPath = await relOfType(zip, slide, 'slideLayout')
    const layout = layoutPath ? await loadPart(zip, layoutPath) : null
    const masterPath = layout ? await relOfType(zip, layout, 'slideMaster') : null
    const master = masterPath ? await loadPart(zip, masterPath) : null
    const themePath = master ? await relOfType(zip, master, 'theme') : null
    if (themePath && !themes.has(themePath)) themes.set(themePath, themeOf(parse((await zip.file(themePath)?.async('string')) ?? '<a/>')))
    const clrMap = kid(master?.root, 'clrMap')
    const map = clrMap ? Object.fromEntries([...clrMap.attributes].map(a => [a.name, a.value])) : DEFAULT_MAP
    const s: Slide = { slide, layout, master, theme: (themePath && themes.get(themePath)) || { colors: {}, major: 'Helvetica', minor: 'Helvetica' }, map }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = Math.round((width * cy) / cx)
    const ctx = canvas.getContext('2d')!
    const p: Painter = { ctx, k: width / cx, W: cx, H: cy, zip, images }
    await paintBackground(p, s, canvas.width, canvas.height)
    const showMaster = (el: El | null | undefined) => el?.getAttribute('showMasterSp') !== '0'
    if (master && showMaster(slide.root) && showMaster(layout?.root)) await paintTree(p, s, master, kid(master.root, 'cSld', 'spTree'), ident, false)
    if (layout && showMaster(slide.root)) await paintTree(p, s, layout, kid(layout.root, 'cSld', 'spTree'), ident, false)
    await paintTree(p, s, slide, kid(slide.root, 'cSld', 'spTree'), ident, true)
    await each(i, canvas.toDataURL('image/jpeg', 0.82), paths.length)
  }
}
