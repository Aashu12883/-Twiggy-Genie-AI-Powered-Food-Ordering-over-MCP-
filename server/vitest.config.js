import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 60000,
    hookTimeout: 120000,
    fileParallelism: false,
    env: { NODE_ENV: 'test', JWT_SECRET: 'test-secret', SIM_SPEED: '1' },
  },
});
