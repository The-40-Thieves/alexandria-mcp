import { defineConfig } from 'vitest/config';

// This suite has no MongoDB benchmarks. Disable CodSpeed's optional Axios
// tracer before loading the plugin, including for local runs.
delete process.env.CODSPEED_MONGO_INSTR_SERVER_ADDRESS;
const { default: codspeedPlugin } = await import('@codspeed/vitest-plugin');

// Benchmarks only: the unit tests run on node:test (`npm test`), not vitest.
export default defineConfig({
  plugins: [codspeedPlugin()],
  test: {
    include: ['bench/**/*.bench.ts'],
    benchmark: { include: ['bench/**/*.bench.ts'] },
    env: {
      ALEXANDRIA_STATE_DB: ':memory:',
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
    },
  },
});
