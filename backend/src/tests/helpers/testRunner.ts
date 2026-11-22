import { spawnSync } from 'child_process';
import path from 'path';

// Works cleanly in both CommonJS (ts-node/tsc) and ESM (tsx)
const currentDir = typeof __dirname !== 'undefined'
  ? __dirname
  : path.resolve(process.cwd(), 'src/tests/helpers');
const backendRoot = path.resolve(currentDir, '../../..');

// Ensure NODE_ENV is strictly test before any application or test module initializes
const testEnv = {
  ...process.env,
  NODE_ENV: 'test'
};

// Locate tsx CLI executable
let tsxCli: string;
try {
  tsxCli = path.resolve(backendRoot, 'node_modules/tsx/dist/cli.mjs');
} catch {
  console.error('[testRunner] Failed to resolve tsx CLI path.');
  process.exit(1);
}

// 1. Run Critical Backend Engine Suite (runTests.ts)
console.log('==> Step 1: Running Critical Backend Engine Suite (runTests.ts)...');
const runTestsResult = spawnSync(
  process.execPath,
  [tsxCli, 'src/tests/runTests.ts'],
  {
    cwd: backendRoot,
    stdio: 'inherit',
    env: testEnv
  }
);

if (runTestsResult.status !== 0) {
  process.exit(runTestsResult.status || 1);
}

// 2. Run All Unit & Integration Tests Sequentially (--test-concurrency=1)
console.log('\n==> Step 2: Running Complete Backend Test Suite Sequentially...');
const extraArgs = process.argv.slice(2);
const testTargets = extraArgs.length > 0 ? extraArgs : ['src/tests/*.test.ts'];

const testSuiteResult = spawnSync(
  process.execPath,
  [tsxCli, '--test', '--test-concurrency=1', ...testTargets],
  {
    cwd: backendRoot,
    stdio: 'inherit',
    env: testEnv
  }
);

process.exit(testSuiteResult.status || 0);
