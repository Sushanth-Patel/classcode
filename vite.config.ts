import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        chat: resolve(import.meta.dirname, 'chat/index.html'),
        admin: resolve(import.meta.dirname, 'admin/index.html'),
        submit: resolve(import.meta.dirname, 'submit/index.html'),
      },
    },
  },
});
