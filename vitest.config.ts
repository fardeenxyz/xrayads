import { defineConfig } from 'vitest/config';

// Standalone config: unit tests cover pure logic only, so the app's Vite plugins (Solid, Tailwind) aren't loaded.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
