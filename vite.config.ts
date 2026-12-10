/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { installDnsFallback } from './server/dnsFallback'

// Dev only: the page talks to Neon Auth through this dev server (same origin), and this Node process looks Neon up with a public DNS
// fallback. It helps on networks whose DNS cannot resolve Neon's host names. Production calls Neon Auth directly.
installDnsFallback()
const NEON_AUTH_TARGET = 'https://ep-dark-paper-besuetka.neonauth.c-9.us-east-2.aws.neon.tech'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/neon-auth': { target: NEON_AUTH_TARGET, changeOrigin: true, secure: true, rewrite: (path) => path.replace(/^\/neon-auth/, '/neondb/auth'), headers: { origin: 'http://localhost:5173' } },
    },
  },
  build: {
    // three.js alone is ~700 kB minified; one bundle is fine for a local game.
    chunkSizeWarningLimit: 2000,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
  },
})
