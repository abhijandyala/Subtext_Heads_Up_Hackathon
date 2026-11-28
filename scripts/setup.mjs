#!/usr/bin/env node
// npm run setup: install the three packages.
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
for (const p of ['glasses-app', 'notes-service', 'speech-service']) {
  console.log(`\n── npm install in ${p}`)
  execFileSync('npm', ['install'], { cwd: join(ROOT, p), stdio: 'inherit' })
}
console.log('\nDone. Next: keys (optional, see each .env.example), then npm run demo:up')
