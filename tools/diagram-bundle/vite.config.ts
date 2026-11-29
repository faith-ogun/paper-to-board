import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// One self-contained script for the iPhone app's diagram web view.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: resolve(import.meta.dirname, '../../ios/PaperToBoard/Diagram'),
    emptyOutDir: false,
    lib: { entry: resolve(import.meta.dirname, 'entry.ts'), name: 'PTBDiagram', formats: ['iife'], fileName: () => 'diagram.js' },
    minify: true,
  },
});
