// T0: fail if anything git would see (tracked or untracked, not ignored) holds
// a Telegram bot token, or if a .env file isn't ignored.   npm run secret-scan
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TOKEN_PATTERN } from '../src/config.ts'

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
const pattern = new RegExp(TOKEN_PATTERN, 'g')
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
    for (const m of line.matchAll(pattern)) hits.push(`${f}:${i + 1}: ${m[0].slice(0, 4)}…${m[0].slice(-2)} (bot token?)`)
  })
}
for (const env of ['notes-service/.env', 'notes-service/.env.demo']) {
  try {
    execFileSync('git', ['check-ignore', '-q', env], { cwd: root })
  } catch {
    hits.push(`${env}: not ignored by git`)
  }
}
if (hits.length) {
  console.error(`secret scan: ${hits.length} problem(s)\n${hits.join('\n')}\nIf a token was ever committed or pushed, revoke it now with @BotFather (/token).`)
  process.exit(1)
}
console.log(`secret scan: ${files.length} files clean, .env files ignored`)
