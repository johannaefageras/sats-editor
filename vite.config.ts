import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [svelte({ compilerOptions: { customElement: true } })],
  root: process.env.VITEST ? '.' : 'demo',
  server: { fs: { allow: ['..'] } },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    lib: { entry: '../src/index.ts', formats: ['es'], fileName: 'sats' },
  },
})
