// T0 + S0: fail if anything git would see (tracked or untracked, not ignored)
// holds a Telegram bot token or an AI / speech key (OpenAI, Anthropic, Deepgram),
// or if a .env file isn't ignored.   npm run secret-scan
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TOKEN_PATTERN } from '../src/config.ts'

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
const patterns: [RegExp, string, string][] = [
  [new RegExp(TOKEN_PATTERN, 'g'), 'bot token?', 'revoke it with @BotFather (/token)'],
  [/\bsk-(?:ant-|proj-|svcacct-|admin-)?[A-Za-z0-9_-]{24,}/g, 'OpenAI or Anthropic key?', 'revoke it in the provider console'],
  [/\b(?:OPENAI|ANTHROPIC|DEEPGRAM)_API_KEY\s*[=:]\s*['"]?[A-Za-z0-9_-]{16,}/g, 'API key assigned?', 'revoke it in the provider console'],
]
const fixes = new Set<string>()
const hits: string[] = []
for (const f of files) {
  const path = join(root, f)
  let text: string
  try {
    if (statSync(path).size > 5_000_000) continue
    text = readFileSync(path, 'utf8')
  } catch {
    continue // deleted in the working tree
  }
  if (text.includes('\0')) continue // binary
  text.split('\n').forEach((line, i) => {
    for (const [re, label, fix] of patterns)
      for (const m of line.matchAll(re)) {
        hits.push(`${f}:${i + 1}: ${m[0].slice(0, 4)}…${m[0].slice(-2)} (${label})`)
        fixes.add(fix)
      }
  })
}
for (const env of ['notes-service/.env', 'notes-service/.env.demo', 'speech-service/.env', 'glasses-app/.env']) {
  try {
    execFileSync('git', ['check-ignore', '-q', env], { cwd: root })
  } catch {
    hits.push(`${env}: not ignored by git`)
  }
}
if (hits.length) {
  console.error(`secret scan: ${hits.length} problem(s)\n${hits.join('\n')}\nIf a secret was ever committed or pushed: ${[...fixes].join('; ') || 'fix the .gitignore'}.`)
  process.exit(1)
}
console.log(`secret scan: ${files.length} files clean, .env files ignored`)
