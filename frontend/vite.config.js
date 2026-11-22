import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const frontendDirectory = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      allow: [frontendDirectory, resolve(frontendDirectory, '../shared')]
    },
    proxy: {
      '/api': 'http://127.0.0.1:3000'
    }
  }
});
