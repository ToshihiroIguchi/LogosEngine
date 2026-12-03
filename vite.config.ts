import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { execSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, readFileSync, readdirSync } from 'fs'
import pkg from './package.json'

// A source archive or shallow checkout has no git metadata; the build must still work.
function readCommitHash(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'unknown'
  }
}

// Fingerprint of the files this build is made from. It is written to dist/build-info.json so that
// serve.py can tell whether dist/ is out of date. The file list and hashing recipe must stay in
// step with source_files() and source_fingerprint() in serve.py.
function sourceFingerprint(root: string): string {
  const files = ['index.html', 'package.json', 'vite.config.ts']
  const walk = (dir: string) => {
    for (const entry of readdirSync(`${root}/${dir}`, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const rel = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name !== 'tests' && entry.name !== '__pycache__') walk(rel)
      } else if (!entry.name.includes('.test.')) {
        files.push(rel)
      }
    }
  }
  for (const dir of ['src', 'public']) if (existsSync(`${root}/${dir}`)) walk(dir)

  const hash = createHash('sha256')
  for (const rel of files.sort()) {
    hash.update(rel)
    hash.update('\0')
    hash.update(readFileSync(`${root}/${rel}`))
    hash.update('\0')
  }
  return hash.digest('hex')
}

const buildInfo = (): Plugin => ({
  name: 'logos-build-info',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'build-info.json',
      source: JSON.stringify({ sourceHash: sourceFingerprint(process.cwd()) }),
    })
  },
})

// Cross-origin isolation enables SharedArrayBuffer, which the engine uses to stop running
// code without losing variables. Hosts that cannot send these headers (GitHub Pages) get the
// same effect from public/coi-serviceworker.js.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __COMMIT_HASH__: JSON.stringify(readCommitHash()),
  },
  plugins: [
    react(),
    tailwindcss(),
    buildInfo(),
  ],
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  worker: {
    format: 'es',
  },
})
