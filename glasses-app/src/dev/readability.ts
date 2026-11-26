// G19 glance test page (readability/index.html). Dev-only: shows real lens
// renders for ~1 s each, records what the tester repeats, scores it by key
// words, and produces a Markdown table for the README. Results live in this
// browser's localStorage only.
import { GLANCE_FRAMES, scoreGlance, type GlanceFrame } from '../lens/glance'

interface Answer {
  id: string
  said: string
  mate: string
  fact: boolean
  teammate: boolean | null
}
interface TesterResult {
  tester: string
  exposureMs: number
  scale: number
  at: string
  answers: Answer[]
}

const KEY = 'speakingcues.glance.v1'
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

function load(): TesterResult[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as TesterResult[]
  } catch {
    return []
  }
}
function store(all: TesterResult[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    /* storage blocked: results still shown on the page */
  }
}

// Preload so the first frame isn't late.
const images = new Map<string, HTMLImageElement>()
for (const g of GLANCE_FRAMES) {
  const img = new Image()
  img.src = `/readability/frames/${g.id}.png`
  img.alt = ''
  images.set(g.id, img)
}

let order: GlanceFrame[] = []
let index = 0
let current: TesterResult | null = null
let phase: 'idle' | 'ready' | 'showing' | 'answering' = 'idle'

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function stageSize(scale: number) {
  const stage = $('stage')
  stage.style.width = `${576 * scale}px`
  stage.style.height = `${288 * scale}px`
}

function showReady() {
  phase = 'ready'
  $('stage').innerHTML = '<div class="cue"><div><span class="cross">+</span><br>Tester: look at the cross.<br>Operator: press Space to show the frame.</div></div>'
  $('progress').textContent = `Frame ${index + 1} of ${order.length}`
  $('answer').classList.add('hidden')
}

function flash() {
  if (phase !== 'ready' || !current) return
  phase = 'showing'
  const g = order[index]
  const stage = $('stage')
  stage.innerHTML = ''
  stage.appendChild(images.get(g.id)!)
  setTimeout(() => {
    stage.innerHTML = '<div class="cue">What did it say?</div>'
    phase = 'answering'
    $('answer').classList.remove('hidden')
    ;($('said') as HTMLInputElement).value = ''
    ;($('mate') as HTMLInputElement).value = ''
    $('said').focus()
  }, current.exposureMs)
}

function submitAnswer(ev: Event) {
  ev.preventDefault()
  if (phase !== 'answering' || !current) return
  const g = order[index]
  const said = ($('said') as HTMLInputElement).value
  const mate = ($('mate') as HTMLInputElement).value
  const score = scoreGlance(g, said, mate)
  current.answers.push({ id: g.id, said, mate, ...score })
  index += 1
  if (index < order.length) return showReady()
  phase = 'idle'
  $('run').classList.add('hidden')
  showResult()
}

const mark = (v: boolean | null) => (v === null ? '—' : v ? '<span class="ok">✓</span>' : '<span class="no">✗</span>')
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function showResult() {
  if (!current) return
  $('result').classList.remove('hidden')
  $('resultTitle').textContent = `Result: ${current.tester}`
  const byId = new Map(GLANCE_FRAMES.map(g => [g.id, g]))
  const rows = current.answers
    .map((a, i) => {
      const g = byId.get(a.id)!
      return `<tr><td>${esc(a.id)}<br><span style="color:var(--muted)">${esc(g.answer)}</span></td><td>${esc(a.said) || '<em>(nothing)</em>'}${a.mate ? `<br>teammate: ${esc(a.mate)}` : ''}</td>
        <td><button class="secondary" data-i="${i}" data-k="fact">${mark(a.fact)}</button></td>
        <td>${a.teammate === null ? '—' : `<button class="secondary" data-i="${i}" data-k="teammate">${mark(a.teammate)}</button>`}</td></tr>`
    })
    .join('')
  $('resultTable').innerHTML = `<tr><th>Frame / expected</th><th>Tester said</th><th>Fact</th><th>Teammate</th></tr>${rows}`
}

$('resultTable').addEventListener('click', ev => {
  const btn = (ev.target as HTMLElement).closest('button')
  if (!btn || !current) return
  const a = current.answers[Number(btn.dataset.i)]
  if (btn.dataset.k === 'fact') a.fact = !a.fact
  else if (a.teammate !== null) a.teammate = !a.teammate
  showResult()
})

function renderSummary() {
  const all = load()
  const ids = GLANCE_FRAMES.map(g => g.id)
  const cell = (t: TesterResult, id: string) => {
    const a = t.answers.find(x => x.id === id)
    if (!a) return '—'
    return `${a.fact ? '✓' : '✗'}${a.teammate === null ? '' : a.teammate ? ' ✓' : ' ✗'}`
  }
  $('summaryTable').innerHTML = all.length
    ? `<tr><th>Tester</th><th>Exposure</th>${ids.map(i => `<th>${esc(i)}</th>`).join('')}</tr>` +
      all.map(t => `<tr><td>${esc(t.tester)}</td><td>${t.exposureMs} ms</td>${ids.map(i => `<td>${cell(t, i)}</td>`).join('')}</tr>`).join('')
    : '<tr><td>No testers saved yet.</td></tr>'

  const misses = all.flatMap(t => t.answers.filter(a => !a.fact || a.teammate === false).map(a => `${t.tester}: ${a.id}${!a.fact ? ' (fact)' : ''}${a.teammate === false ? ' (teammate)' : ''}`))
  const verdict =
    all.length < 3
      ? `${all.length}/3 testers so far.`
      : misses.length === 0
        ? `PASS: all ${all.length} testers repeated every main fact and every teammate name.`
        : `NOT YET: ${misses.length} miss(es). Fix line breaks/wording first, then spacing, then brightness, and retest.`
  $('verdict').textContent = verdict

  const md = [
    `### Readability glance test (G19), ${new Date().toISOString().slice(0, 10)}`,
    '',
    `Real simulator renders of ${ids.length} lens frames shown on a laptop at lens resolution (576 × 288, 1×), green on black, about 1 s each in random order. Each tester said the main line and the teammate's name. Laptop approximation, not the glasses.`,
    '',
    `Key: first mark = main fact, second = teammate name (— = no teammate line).`,
    '',
    `| Tester | Exposure | ${ids.join(' | ')} |`,
    `|---|---|${ids.map(() => '---').join('|')}|`,
    ...all.map(t => `| ${t.tester} | ${t.exposureMs} ms | ${ids.map(i => cell(t, i)).join(' | ')} |`),
    '',
    `**${verdict}**`,
    ...(misses.length ? ['', 'Misses:', ...misses.map(m => `- ${m}`)] : []),
  ].join('\n')
  ;($('md') as HTMLTextAreaElement).value = all.length ? md : ''
}

$('start').addEventListener('click', () => {
  const tester = ($('name') as HTMLInputElement).value.trim() || `Tester ${load().length + 1}`
  const exposureMs = Number(($('ms') as HTMLSelectElement).value)
  const scale = Number(($('scale') as HTMLSelectElement).value)
  current = { tester, exposureMs, scale, at: new Date().toISOString(), answers: [] }
  order = shuffle(GLANCE_FRAMES)
  index = 0
  stageSize(scale)
  $('result').classList.add('hidden')
  $('run').classList.remove('hidden')
  showReady()
})
document.addEventListener('keydown', ev => {
  if (ev.code === 'Space' && phase === 'ready') {
    ev.preventDefault()
    flash()
  }
})
$('stage').addEventListener('click', () => flash())
$('answer').addEventListener('submit', submitAnswer)
$('save').addEventListener('click', () => {
  if (!current) return
  store([...load(), current])
  current = null
  $('result').classList.add('hidden')
  ;($('name') as HTMLInputElement).value = ''
  renderSummary()
})
$('discard').addEventListener('click', () => {
  current = null
  $('result').classList.add('hidden')
})
$('copy').addEventListener('click', () => void navigator.clipboard?.writeText(($('md') as HTMLTextAreaElement).value))
$('clear').addEventListener('click', () => {
  if (!confirm('Delete all saved test results in this browser?')) return
  store([])
  renderSummary()
})
renderSummary()
