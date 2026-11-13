import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds the extension into dist/: two pages (archive, popup) plus the
// service worker, which must keep a fixed file name for the manifest.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  build: {
    target: 'chrome123',
    modulePreload: false,
    rollupOptions: {
      input: {
        archive: path.resolve(import.meta.dirname, 'archive.html'),
        popup: path.resolve(import.meta.dirname, 'popup.html'),
        background: path.resolve(import.meta.dirname, 'src/background.js'),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
});
