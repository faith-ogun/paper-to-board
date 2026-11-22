import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

// Paper to Board builds to a plain static site that Firebase Hosting serves from dist/.
export default defineConfig({
  build: { target: 'es2022', sourcemap: false, rollupOptions: { input: { main: resolve(__dirname, 'index.html'), technology: resolve(__dirname, 'technology.html'), privacy: resolve(__dirname, 'privacy.html') } } },
  server: { port: 5173, strictPort: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
