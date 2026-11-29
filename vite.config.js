import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const assetsDir = 'build';
const workerMap = 'maplibre-gl-worker.mjs.map';

export default defineConfig({
  plugins: [react(), {
    name: 'maplibre-worker-sourcemap',
    apply: 'build',
    async generateBundle() {
      // The worker is imported as a URL, so Vite copies its source map reference verbatim.
      const source = await readFile(new URL(import.meta.resolve(`maplibre-gl/dist/${workerMap}`)));
      this.emitFile({ type: 'asset', fileName: `${assetsDir}/${workerMap}`, source });
    },
  }],
  build: { outDir: 'dist', assetsDir, emptyOutDir: true, sourcemap: true },
  server: { proxy: { '/api': 'http://127.0.0.1:8000', '/uploads': 'http://127.0.0.1:8000' } },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    css: true,
    globals: true,
    include: ['src/**/*.{test,spec}.{js,jsx,ts,tsx}'],
  },
});
