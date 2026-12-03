// Backward-compatible entrypoint.
// - Deterministic tests: always run.
// - Live tests: run only when RUN_LIVE_TESTS=1 or --live is passed.
const { spawnSync } = require('child_process');
const path = require('path');

const runLive = process.env.RUN_LIVE_TESTS === '1' || process.argv.includes('--live');
const tests = [path.join(__dirname, 'test.unit.js')];
if (runLive) tests.push(path.join(__dirname, 'test.live.js'));

for (const t of tests) {
  console.log(`\n>>> Running ${path.basename(t)}${runLive ? '' : ''}`);
  const r = spawnSync(process.execPath, [t], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) process.exit(r.status || 1);
}

if (!runLive) {
  console.log('\nSkipped live/E2E tests. Run `RUN_LIVE_TESTS=1 node engine/test.js` or `node engine/test.js --live` for network/LLM checks.');
}
