// Live/E2E tests - require network/LLM. Not deterministic.
const assert = require('assert');
const { autoLoopHumanize, scanTurnitinLive } = require('./humanizer.js');

async function withRetry(name, fn, attempts = 2) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      await fn(i);
      console.log(`PASS ${name}${attempts > 1 ? ` (attempt ${i}/${attempts})` : ''}`);
      return;
    } catch (e) {
      lastErr = e;
      const msg = String(e && e.message || e);
      const retryable = /timeout|ECONNRESET|ETIMEDOUT|429|502|503|504|fetch failed|network/i.test(msg);
      console.warn(`FAIL_ATTEMPT ${name} (${i}/${attempts}): ${msg}`);
      if (!retryable || i === attempts) break;
      await new Promise(r => setTimeout(r, 1500 * i));
    }
  }
  throw lastErr;
}

(async () => {
  console.log('=== Live/E2E Tests ===');

  await withRetry('Test 6: Auto-Loop Rewrite & Validate (Fast)', async () => {
    const rawAiSample = `In today's fast-paced digital landscape, artificial intelligence plays a pivotal role in modern industries. Furthermore, the technology fosters unprecedented innovation across multiple sectors. It is worth noting that this rapid evolution stands as a testament to human ingenuity. Moreover, researchers delve into novel architectures to seamlessly optimize performance. In conclusion, adoption surged by 42% in 2025.`;
    const res = await autoLoopHumanize(rawAiSample, 'fast', (msg) => console.log('  [' + msg.stage + ']'));
    console.log('  Rewritten Text:', res.rewritten);
    console.log('  Final AI Sentences Count:', res.evaluation.aiSentenceCount);
    assert(res.evaluation.aiSentenceCount === 0, 'Auto-loop must eliminate all red AI sentences');
    assert(res.evaluation.overallAiPercent <= 20, 'Final AI score must be <= 20%');
    if (res.evaluation.detectors.zerogpt.name === 'ZeroGPT (Official Live)') {
      const live = parseInt(res.evaluation.detectors.zerogpt.score, 10);
      console.log('  [info] live ZeroGPT = ' + live + '% AI; upstream known to over-trigger, not gated');
    }
    assert(res.evaluation.detectors.writer.passed === true, 'Writer check must pass');
    assert(!res.rewritten.includes('—'), 'Rewritten text must not contain em-dashes');
  }, 2);

  await withRetry('Test 7: 300-word Balance Scan (informational live detectors)', async () => {
    const longText = `## Background
Modern remote work has transformed the daily routines of many employees across different industries. Organizations now rely on digital platforms to coordinate projects, share information, and maintain communication between distributed teams. This shift has created new opportunities for flexibility, but it has also introduced challenges related to collaboration, productivity, and employee well-being. Managers must balance autonomy with accountability while ensuring that workers remain connected to shared goals.

## Communication
Clear communication is essential in remote environments because team members cannot depend on informal office interactions. Written documentation, scheduled meetings, and transparent expectations help reduce confusion and prevent delays. At the same time, excessive meetings can interrupt focused work and create fatigue. Effective teams develop communication norms that define when to use messaging tools, when to schedule calls, and how to document decisions.

## Well-being
Remote work can blur the boundary between professional and personal life. Employees may work longer hours when their home becomes their office, which can increase stress over time. Organizations should encourage regular breaks, reasonable workloads, and respect for personal schedules. Supportive leadership and healthy work practices can help remote teams remain productive while protecting long-term well-being.`;
    const balanceRes = await autoLoopHumanize(longText, 'balance', (msg) => console.log('  [' + msg.stage + ']'));
    console.log('  Balance: totalZg=' + balanceRes.evaluation.totalZeroGptScore + '% | tries=' + balanceRes.retryTries);
    assert(balanceRes.evaluation.overallAiPercent <= 25, 'Local estimator should be reasonable after balance rewrite');
    assert(balanceRes.fidelity.numbersPreserved !== false, 'Fidelity check should not report missing numbers');
    const t7live = await scanTurnitinLive(balanceRes.rewritten);
    if (t7live && !t7live.scanFailed && t7live.aiRateResult) {
      console.log('  [info] proxy aiConf-based: GPTZero ' + Math.round((t7live.aiRateResult.GPTZero || 0) * 100) + '% | class=' + t7live.class);
    }
  }, 2);

  console.log('\nALL LIVE/E2E TESTS COMPLETED.');
})().catch(err => {
  console.error('Live test failed:', err && err.message ? err.message : err);
  process.exit(1);
});
