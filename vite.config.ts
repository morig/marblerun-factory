import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/marblerun-factory/',
  test: {
    // Two projects, run one after the other by sequence.groupOrder: every ordinary
    // test file first (in parallel as usual), then the wall-clock checks in tests/perf/
    // on their own, so they never compete with other workers for the CPU.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'tests/perf/**'],
          sequence: { groupOrder: 1 },
        },
      },
      {
        extends: true,
        test: {
          name: 'perf',
          include: ['tests/perf/**/*.test.ts'],
          fileParallelism: false,
          sequence: { groupOrder: 2 },
        },
      },
    ],
  },
});
