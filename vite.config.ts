import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths let the build run from any folder on a static host.
  base: './',
  plugins: [react()],
  test: { include: ['tests/**/*.test.ts'] },
});
