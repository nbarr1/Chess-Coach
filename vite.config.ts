import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { offline } from './scripts/offline-plugin.mjs';

export default defineConfig({
  // Relative paths let the build run from any folder on a static host.
  base: './',
  plugins: [react(), offline()],
  test: { include: ['tests/**/*.test.ts'] },
});
