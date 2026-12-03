import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { execSync } from 'child_process'
import pkg from './package.json'
// Fingerprint of the files this build is made from; serve.py recomputes it to detect an out-of-date dist/.
// The recipe lives in a shared module so that a test can compare it with serve.py's implementation.
import { sourceFingerprint } from './scripts/sourceFingerprint.mjs'

// A source archive or shallow checkout has no git metadata; the build must still work.
function readCommitHash(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'unknown'
  }
}

const buildInfo = (): Plugin => {
  let root = process.cwd()
  return {
    name: 'logos-build-info',
    apply: 'build',
    configResolved(config) {
      root = config.root // honors `vite build --root ...`
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build-info.json',
        source: JSON.stringify({ sourceHash: sourceFingerprint(root) }),
      })
    },
  }
}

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
