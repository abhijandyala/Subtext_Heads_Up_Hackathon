// Ink (the AIUI runtime) compiles TypeScript by removing types, but leaves two features in, and
// QuickJS then refuses the whole module: the page doesn't load at all (found with one-construct
// probes in aix preview, Dec 9; docs/rokid/aiui-notes.md, "TypeScript Ink can't run"):
//   - class member modifiers: private, readonly, public, protected;
//   - optional parameters: f(a?: number).
// Also `declare const x` (kept as a const with no value). Classes, typed fields, `as`, generics,
// `!`, `?.`, `??` and `catch {}` all work. This scans every file the agent package ships.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const shipped = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? shipped(join(dir, e.name)) : /\.(ts|ink)$/.test(e.name) && !e.name.endsWith('.test.ts') ? [join(dir, e.name)] : [],
  )

const RULES: Array<[RegExp, string]> = [
  [/^\s+(private|readonly|public|protected)\s+\w/, 'class member modifier'],
  [/(^|[(,]\s*)\w+\?\s*:/, 'optional parameter'],
  [/^\s*declare\s+(const|let|var)\b/, 'declare const'],
]

test('no TypeScript the Ink runtime refuses, in any shipped file', () => {
  const problems: string[] = []
  for (const file of [...shipped('lib'), ...shipped('pages'), 'app.js']) {
    readFileSync(join(root, file), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
        // Properties of interfaces and inline object types are fine (Ink drops interfaces whole);
        // only flag `name?:` when the line is a function or method signature.
        for (const [re, what] of RULES) {
          if (what === 'optional parameter' && !/\)\s*(:\s*[\w<>[\]|. ]+)?\s*\{\s*$|=>/.test(line)) continue
          if (re.test(line)) problems.push(`${file}:${i + 1} ${what}: ${line.trim()}`)
        }
      })
  }
  assert.deepEqual(problems, [])
})
