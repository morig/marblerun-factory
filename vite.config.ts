import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/marblerun-factory/',
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
