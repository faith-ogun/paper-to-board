import { defineConfig } from 'vitest/config';

// Paper to Board builds to a plain static site that Firebase Hosting serves from dist/.
export default defineConfig({
  build: { target: 'es2022', sourcemap: false },
  server: { port: 5173, strictPort: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
