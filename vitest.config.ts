import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      include: ['src/cw/**', 'src/game/session.ts', 'src/game/enemy.ts', 'src/settings/**'],
    },
  },
});
