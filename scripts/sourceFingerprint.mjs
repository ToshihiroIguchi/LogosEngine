// Fingerprint of the files a build is made from.
//
// vite.config.ts writes it to dist/build-info.json, and serve.py recomputes it with
// source_fingerprint() to tell whether dist/ is out of date. The two implementations must agree
// byte for byte; tests/test_serve.py runs both on the same trees and compares the results.
//
// Recipe:
//   files  = SOURCE_ROOT_FILES and .env* files at the top level (regular files only),
//            plus every regular file under src/ and public/ except dotfiles, symbolic links
//            (and Windows junctions), directories named "tests" or "__pycache__", and *.test.* files
//   order  = by the UTF-8 bytes of the path relative to the root, using "/" as the separator
//   hash   = SHA-256 over: path, NUL, content, NUL for each file
//   content = file bytes; for text files (no NUL byte in the first 8192 bytes) CRLF is replaced by LF,
//            so checkouts with different line-ending settings give the same fingerprint

import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'

export const SOURCE_ROOT_FILES = [
  'index.html', 'package.json', 'package-lock.json', 'vite.config.ts',
  'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json',
]
export const SOURCE_DIRS = ['src', 'public']
const PROBE_BYTES = 8192

function isRegularFile(path) {
  try {
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

/** Paths (relative to `root`, "/" separated, sorted by UTF-8 bytes) of the files a build is made from. */
export function sourceFiles(root) {
  const envFiles = readdirSync(root).filter((name) => name.startsWith('.env'))
  const files = [...SOURCE_ROOT_FILES, ...envFiles].filter((name) => isRegularFile(`${root}/${name}`))

  const walk = (dir) => {
    for (const entry of readdirSync(`${root}/${dir}`, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const rel = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name !== 'tests' && entry.name !== '__pycache__') walk(rel)
      } else if (entry.isFile() && !entry.name.includes('.test.')) {
        files.push(rel)
      }
    }
  }
  for (const dir of SOURCE_DIRS) if (existsSync(`${root}/${dir}`)) walk(dir)

  return files.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
}

function readNormalized(path) {
  const data = readFileSync(path)
  if (data.subarray(0, PROBE_BYTES).includes(0)) return data // binary: leave untouched
  return Buffer.from(data.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')
}

/** SHA-256 (hex) over the build's source files; see the recipe at the top of this file. */
export function sourceFingerprint(root) {
  const hash = createHash('sha256')
  for (const rel of sourceFiles(root)) {
    hash.update(rel)
    hash.update('\0')
    hash.update(readNormalized(`${root}/${rel}`))
    hash.update('\0')
  }
  return hash.digest('hex')
}
