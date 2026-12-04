import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts', 'src/audio/cues.ts', 'src/audio/announce.ts'],
      reporter: ['text'],
    },
  },
});
