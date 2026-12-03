import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
// base './' membuat aplikasi jalan di GitHub Pages walau nama repositorinya berbeda.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});
