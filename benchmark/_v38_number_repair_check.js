// One-off live check for v38: repairMissingNumbers restores source figures only.
// Run: node benchmark/_v38_number_repair_check.js
const h = require('../engine/humanizer.js');

const original = `## Grinder specs

The Element grinder keeps particle size within +/- 5%, and even particles extract evenly, so the cup tastes clean. Cheaper grinders vary by 20%, which is why the shot turns bitter. Three facts matter: 40mm burrs, a 1.2L hopper, and 60 grind settings.`;

// Simulates the v37 incident: figures lost during rewrite.
const degraded = `## Grinder specs

Even particles extract evenly, so the cup tastes clean. Cheaper grinders vary, which is why the shot turns bitter. Three facts matter: a hopper and grind settings.`;

const extract = (s) => (s.match(/\d+(?:\.\d+)?/g) || []);

(async () => {
  console.log('original numbers:', extract(original).join(', '));
  console.log('degraded numbers:', extract(degraded).join(', '));
  console.log('missing:', h.checkFidelity(original, degraded).missingNumbers.join(', '));

  // Case A: numbersPreserved already true -> must skip (no LLM call needed).
  const skip = await h.repairMissingNumbers(original, original);
  console.log('\n[A] skip path:', JSON.stringify({ applied: skip.applied, skipped: skip.skipped }));
  if (skip.skipped !== true) throw new Error('A: expected skip when nothing is missing');

  // Case B: restore missing source figures.
  const r = await h.repairMissingNumbers(original, degraded);
  console.log('\n--- REPAIRED ---\n' + r.text + '\n----------------');
  console.log('[B] applied:', r.applied, '| restored:', (r.restored || []).join(', '), '| remaining:', (r.remaining || []).join(', '));

  const origNums = extract(original);
  const outNums = extract(r.text);
  const fabricated = outNums.filter(n => !origNums.includes(n));
  const stillMissing = h.checkFidelity(original, r.text).missingNumbers;
  console.log('[B] numbers in output not in source (must be []):', JSON.stringify(fabricated));
  console.log('[B] still missing (target: []):', JSON.stringify(stillMissing));

  let fail = 0;
  if (r.applied !== true) { console.log('FAIL: repair not applied'); fail++; }
  if (fabricated.length > 0) { console.log('FAIL: fabricated numbers present'); fail++; }
  if (stillMissing.length > 0) { console.log('FAIL: source figures still missing'); fail++; }
  if (!/40mm/.test(r.text) || !/1\.2L/.test(r.text) || !/\+\/- 5%/.test(r.text)) {
    console.log('FAIL: exact unit forms (40mm / 1.2L / +/- 5%) not restored verbatim'); fail++;
  }
  if (!/20%/.test(r.text)) { console.log('FAIL: 20% lost'); fail++; }
  if (!/60/.test(r.text)) { console.log('FAIL: 60 lost'); fail++; }

  console.log(fail === 0 ? '\nALL V38 NUMBER-REPAIR CHECKS PASSED' : `\n${fail} CHECK(S) FAILED`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('LIVE CHECK FAILED:', e.message); process.exit(1); });
