// Deterministic unit tests - no LLM, no external network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  mechanicalClean,
  calculateMetrics,
  checkFidelity,
  assessNumberRepair,
  repairMissingNumbers,
  countSyllables,
  analyzeSentences,
  computeStylometry,
  sanitizeInputSuperhumanizer,
  validateFormat,
  getPurposeReadabilityInstruction
} = require('./humanizer.js');
const tells = require('./tells');

function test(name, fn) {
  const r = fn();
  if (r && typeof r.then === 'function') {
    return r.then(() => console.log(`PASS ${name}`)).catch(e => { console.error(`FAIL ${name}`); throw e; });
  }
  console.log(`PASS ${name}`);
}

(async () => {
  console.log('=== Deterministic Unit Tests ===');

  await test('Test 1: Mechanical Cleaning & Capitalization', () => {
    const rawAiSample = `In today's fast-paced digital landscape, artificial intelligence plays a pivotal role in modern industries. Furthermore, the technology fosters unprecedented innovation across multiple sectors. It is worth noting that this rapid evolution stands as a testament to human ingenuity. Moreover, researchers delve into novel architectures to seamlessly optimize performance. In conclusion, adoption surged by 42% in 2025.`;
    const { cleaned, replacementCount } = mechanicalClean(rawAiSample);
    assert(replacementCount >= 6, 'Should replace at least 6 AI clichés');
    assert(!cleaned.toLowerCase().includes('pivotal role'), 'Should eliminate pivotal role');
    assert(!cleaned.toLowerCase().includes('delve into'), 'Should eliminate delve into');
    assert(cleaned.charAt(0) === cleaned.charAt(0).toUpperCase(), 'Text must start with capital letter');
  });

  await test('Test 2: Gunning Fog & Syllable Counting', () => {
    assert(countSyllables('innovation') >= 3, 'innovation has >= 3 syllables');
    assert(countSyllables('the') === 1, 'the has 1 syllable');
    const rawAiSample = `In today's fast-paced digital landscape, artificial intelligence plays a pivotal role in modern industries. Furthermore, the technology fosters unprecedented innovation across multiple sectors.`;
    const aiMetrics = calculateMetrics(rawAiSample);
    assert(aiMetrics.gunningFog > 0, 'Gunning fog must be computed');
  });

  await test('Test 3: Fidelity Verification', () => {
    const rawAiSample = `In today's fast-paced digital landscape, artificial intelligence plays a pivotal role in modern industries. Furthermore, the technology fosters unprecedented innovation across multiple sectors. It is worth noting that this rapid evolution stands as a testament to human ingenuity. Moreover, researchers delve into novel architectures to seamlessly optimize performance. In conclusion, adoption surged by 42% in 2025.`;
    const humanSample = `AI exploded in 2025. Surged by 42%, in fact. While engineers build faster pipelines and ditch old models, real-world adoption is mostly messy, practical, and fast-moving. It just works.`;
    const fidelityCheck = checkFidelity(rawAiSample, humanSample);
    assert(fidelityCheck.numbersPreserved === true, '42% and 2025 must be preserved');
  });

  await test('Test 4: Sentence Heatmap Classification (User Screenshot Case)', () => {
    const userScreenshotSample = `Still awake after 20 minutes? Get up. Go do something boring under dim light until you feel drowsy again. The real goal is breaking that frustrating mental link between your mattress and the misery of being stuck awake. Once you combine mental distraction with physical relaxation, you finally signal to your body that it is safe to let go.`;
    const evalBefore = analyzeSentences(userScreenshotSample);
    assert(evalBefore.aiSentenceCount >= 2, 'Should detect at least 2 AI-flagged sentences in user screenshot text');
    assert(evalBefore.overallAiPercent > 50, 'Overall AI percent should be high before rewrite');
  });

  await test('Test 5: Format validation catches heading loss', () => {
    const src = '## Intro\n\nHello world.\n\n## Methods\n\nDetails here.';
    const out = 'Hello world.\n\nDetails here.';
    const v = validateFormat(src, out);
    assert(v.ok === false, 'missing headings should be reported');
    assert(v.issues.some(i => /heading/i.test(i)), 'issue mentions heading');
  });

  await test('Test 6: Purpose/readability instruction is defined and non-empty (coldstart #28 regression)', () => {
    assert(typeof getPurposeReadabilityInstruction === 'function', 'getPurposeReadabilityInstruction must be exported');
    const s = getPurposeReadabilityInstruction('general', 'standard');
    assert(typeof s === 'string' && s.trim().length > 40, 'instruction must be a non-empty string');
    assert(/Purpose:/i.test(s), 'instruction must include Purpose guidance');
    assert(/Readability:/i.test(s), 'instruction must include Readability guidance');

    const root = path.join(__dirname, '..');
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(/function getPurposeReadabilityInstruction\(/.test(src), `${rel} must define getPurposeReadabilityInstruction`);
      assert(/const\s+styleInstruction\s*=\s*getPurposeReadabilityInstruction\(/.test(src), `${rel} must define styleInstruction before prompt use`);
    }
  });

  await test('Test 7: New Wikipedia/stylometry patterns are mechanically cleaned', () => {
    const sample = `The nestled village is renowned for its groundbreaking research. Needless to say, we used tools in order to win due to the fact that speed matters. I hope this helps you find valuable insights in connection with the data. Let us dive in today.`;
    const { cleaned, replacementCount } = mechanicalClean(sample);
    assert(replacementCount >= 5, `should replace >= 5 new AI clichés (got ${replacementCount})`);
    for (const tell of ['nestled', 'renowned for', 'groundbreaking', 'needless to say', 'valuable insights']) {
      assert(!cleaned.toLowerCase().includes(tell), `"${tell}" must be removed`);
    }
    // tells.js single source of truth counts (coldstart 2026-12-09)
    assert(tells.BANNED_PATTERN_SOURCES.length === 139, 'banned count must stay 139');
    assert(tells.AI_FORMULA_SOURCES.length === 46, 'formula count must stay 46');
    assert(tells.STYLOMETRY_PHRASE_SOURCES.length === 43, 'stylometry count must stay 43');
    assert(tells.NARRATIVE_SIGNAL_SOURCES.length === 5, 'narrative count must stay 5');
  });

  await test('Test 8: computeStylometry separates AI vs human cadence', () => {
    const aiSample = `In today's fast-paced digital landscape, artificial intelligence plays a pivotal role in modern industries. Furthermore, the technology fosters unprecedented innovation across multiple sectors. It is worth noting that this rapid evolution stands as a testament to human ingenuity. Moreover, researchers delve into novel architectures to seamlessly optimize performance. In conclusion, adoption surged by 42% in 2025.`;
    const humanSample = `Still awake after 20 minutes? Get up. Go do something boring under dim light until you feel drowsy again. The lamp hums. Outside, a dog barks twice and settles. I stopped counting somewhere around the third lap of the kitchen.`;
    const stAi = computeStylometry(aiSample);
    const stHuman = computeStylometry(humanSample);
    assert(typeof stAi.score === 'number' && stAi.score >= 0 && stAi.score <= 1, 'score in 0..1');
    assert(stAi.score > stHuman.score, `AI (${stAi.score}) must score above human (${stHuman.score})`);
    assert(stAi.matchedMarkers.length > 0, 'AI sample must match weighted markers');
    assert(['low', 'medium', 'high', 'uncalibrated'].includes(stAi.densityTier), 'valid density tier');
    assert(stAi.ngramDensity > stHuman.ngramDensity, 'AI ngram density must be higher');
    // wired into metrics + detectors
    const metrics = calculateMetrics(aiSample);
    assert(metrics.stylometry && typeof metrics.stylometry.score === 'number', 'calculateMetrics.stylometry present');
    const ev = analyzeSentences(aiSample);
    assert(ev.detectors.stylometry && ev.detectors.stylometry.name === 'Stylometry', 'detectors.stylometry badge present');
    assert(typeof ev.stylometry.score === 'number', 'evaluation.stylometry present');
  });

  await test('Test 9: StoryScope narrative signals flag theme/moral statements', () => {
    const narr = `The story shows that hard work always pays off in the end. Tom fixed the fence on Tuesday.`;
    const ev = analyzeSentences(narr);
    const flagged = ev.sentences.filter(s => s.reasons.some(r => /StoryScope|theme|moral|narrator|depth/i.test(r)));
    assert(flagged.length >= 1, 'at least one sentence must carry a StoryScope narrative reason');
    assert(flagged[0].score >= 30, 'narrative signal must add >= 30 score');
  });

  await test('Test 10: Layer A hardening strips private-use/noncharacter/plane-14 chars', () => {
    const dirty = [
      'hello', String.fromCodePoint(0xE000),   // private use
      'world', String.fromCodePoint(0xFDD0),   // noncharacter
      'foo',   String.fromCodePoint(0xE0001),  // plane 14 (tag)
      'bar',   String.fromCodePoint(0x10FFFD), // plane 16 private use
      ' baz',  String.fromCodePoint(0xA0),     // NBSP
      'qux'
    ].join('');
    const clean = sanitizeInputSuperhumanizer(dirty);
    for (const cp of [0xE000, 0xFDD0, 0xE0001, 0x10FFFD]) {
      assert(!clean.includes(String.fromCodePoint(cp)), `U+${cp.toString(16)} must be stripped`);
    }
    assert(clean === 'helloworldfoobar baz qux', 'visible text preserved, NBSP normalized: got ' + JSON.stringify(clean));

    // detector must fire, and repeatedly (regression: g-flag .test statefulness)
    const probe = 'Invisible' + String.fromCodePoint(0xE000) + ' marker here.';
    const ev1 = analyzeSentences(probe);
    const ev2 = analyzeSentences(probe);
    assert(ev1.detectors.synthid.passed === false, 'first scan must flag Layer A invisible chars');
    assert(ev2.detectors.synthid.passed === false, 'second scan must still flag (lastIndex reset)');
  });

  await test('Test 11: worker build parity — tells/EXTRA_RULES/Mimo/stylometry inlined', () => {
    const root = path.join(__dirname, '..');
    const bw = fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8');
    const wk = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    for (const [name, src] of [['build_worker.js', bw], ['worker.js', wk]]) {
      assert(src.includes('TELLS_SOURCES'), `${name} must inline TELLS_SOURCES`);
      assert(src.includes('ADDITIONAL TELL-SIGN RULES'), `${name} must contain EXTRA_RULES text`);
      assert(src.includes('MIMO_API_KEY'), `${name} must have Mimo provider chain`);
      assert(src.includes('mimo-v2.6-flash'), `${name} must default mimo-v2.6-flash`);
      assert(src.includes('computeStylometry'), `${name} must have computeStylometry`);
      assert(src.includes('NARRATIVE_SIGNALS'), `${name} must have NARRATIVE_SIGNALS`);
      assert(/version: 'v38'/.test(src), `${name} must carry VERSION_LOG v38`);
    }
    assert(/userPrompt = userPrompt\.replace\(/.test(bw), 'build_worker must inject EXTRA_RULES into Pass 1 prompts');
    assert(/\+ EXTRA_RULES;/.test(bw), 'build_worker must append EXTRA_RULES to rehumanizeSentence');
    // compiled worker counts must equal tells source counts (no drift)
    const m = wk.match(/const TELLS_SOURCES = (\{[\s\S]*?\});/);
    assert(m, 'worker.js must expose TELLS_SOURCES assignment');
    const data = JSON.parse(m[1]);
    assert(data.banned.length === tells.BANNED_PATTERN_SOURCES.length, 'worker banned count matches tells');
    assert(data.formulas.length === tells.AI_FORMULA_SOURCES.length, 'worker formula count matches tells');
    assert(data.stylometry.length === tells.STYLOMETRY_PHRASE_SOURCES.length, 'worker stylometry count matches tells');
    assert(data.narrative.length === tells.NARRATIVE_SIGNAL_SOURCES.length, 'worker narrative count matches tells');
  });

  await test('Test 12: 8th-grade readability + readable-shape rules in all artifacts (v36)', () => {
    // Default readability instruction must target 8th grade (user feedback 2026-12-10)
    const s = getPurposeReadabilityInstruction('general', 'standard');
    assert(/8th Grade/i.test(s), 'standard readability must target 8th Grade');
    assert(/Gunning Fog/i.test(s), 'readability must state the Gunning Fog target');
    const sExplicit = getPurposeReadabilityInstruction('general', 'eighth_grade');
    assert(/8th Grade/i.test(sExplicit), 'explicit eighth_grade key must resolve');
    assert(/High School/i.test(getPurposeReadabilityInstruction('general', 'high_school')), 'high_school opt-in must remain');

    // The two shared rules must exist in every shipped artifact (engine source,
    // builder source, and the compiled worker) so edge and local cannot drift.
    const root = path.join(__dirname, '..');
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('8TH-GRADE READING LEVEL'), `${rel} must carry the 8th-grade readability rule`);
      assert(src.includes('READABLE SHAPE'), `${rel} must carry the readable-shape rule`);
      assert(src.includes('Do not flatten a list into prose'), `${rel} must forbid flattening lists`);
      assert(src.includes('8th-grade reading level'), `${rel} must state the level in rewrite prompts`);
    }

    // Rules must be injected into the live paths: Pass 1 (all modes) and the
    // targeted sentence rewriter both append EXTRA_RULES.
    const bw = fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8');
    assert(/userPrompt = userPrompt\.replace\(/.test(bw), 'Pass 1 must inject EXTRA_RULES');
    assert(/\+ EXTRA_RULES;/.test(bw), 'rehumanizeSentence must append EXTRA_RULES');
  });

  await test('Test 13: KEEP THE PROOF rule (AEO/GEO facts) in all artifacts (v37)', () => {
    const root = path.join(__dirname, '..');
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('KEEP THE PROOF'), `${rel} must carry the proof-preservation rule`);
      assert(src.includes('never round it, drop it'), `${rel} must forbid rounding/dropping numbers`);
      assert(src.includes('Keep each mechanism linked to its result'), `${rel} must keep mechanism-to-result links`);
    }
    // The rule must ride the shared injection points, not a single mode.
    const bw = fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8');
    const extraStart = bw.indexOf('ADDITIONAL TELL-SIGN RULES');
    const extraEnd = bw.indexOf('KEEP THE PROOF');
    assert(extraStart !== -1 && extraEnd > extraStart, 'KEEP THE PROOF must live inside EXTRA_RULES');
  });

  await test('Test 14: number-repair guard — restores source figures, never fabricates (v38)', () => {
    assert(typeof assessNumberRepair === 'function', 'assessNumberRepair must be exported');
    assert(typeof repairMissingNumbers === 'function', 'repairMissingNumbers must be exported');

    const original = 'The grinder holds +/- 5% variance with 40mm burrs and a 1.2L hopper.';
    const preRepair = 'The grinder holds variance with a hopper.'; // lost 5%, 40, 1.2

    // 1. Clean restore of every source figure is accepted.
    const good = 'The grinder holds +/- 5% variance with 40mm burrs and a 1.2L hopper.';
    const v1 = assessNumberRepair(original, preRepair, good);
    assert(v1.applied === true, 'clean restore must be accepted');
    assert(v1.restored.length === 3, 'all three source figures restored, got: ' + v1.restored.join(','));

    // 2. Inventing a figure the source never stated rejects the repair.
    const fabricated = 'The grinder holds 5% variance with 40mm burrs and a 1.2L hopper, rated 99/100.';
    const v2 = assessNumberRepair(original, preRepair, fabricated);
    assert(v2.applied === false, 'fabricated number must reject the repair');
    assert(v2.fabricated.includes('99') && v2.fabricated.includes('100'), 'invented figures must be flagged');

    // 3. Dropping a figure the rewrite already had rejects the repair.
    const pre2 = 'The grinder holds 5% variance with a hopper.';
    const regression = 'The grinder holds variance with a hopper.';
    const v3 = assessNumberRepair(original, pre2, regression);
    assert(v3.applied === false, 'repair that loses an existing figure must be rejected');
    assert(v3.lostExisting.includes('5'), 'lost 5 must be flagged');

    // 4. A no-progress candidate is rejected.
    const v4 = assessNumberRepair(original, preRepair, preRepair);
    assert(v4.applied === false, 'no-progress repair must be rejected');

    // 5. Partial strict improvement (some restored, none lost, none invented) is accepted.
    const partial = 'The grinder holds 5% variance with a hopper.';
    const v5 = assessNumberRepair(original, preRepair, partial);
    assert(v5.applied === true, 'partial strict-improvement restore must be accepted');
    assert(v5.stillMissing.length === 2, 'remaining gaps must still be reported');

    // 6. Guard shipped in every artifact + UI warning wired.
    const root = path.join(__dirname, '..');
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('assessNumberRepair'), `${rel} must define assessNumberRepair`);
      assert(src.includes('repairMissingNumbers'), `${rel} must define repairMissingNumbers`);
      assert(src.includes('MISSING NUMBERS (from the original only)'), `${rel} must restrict repair to source-only figures`);
      assert(src.includes('numberRepair'), `${rel} must expose numberRepair from auto-loop`);
    }
    const html = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    assert(html.includes('id="fidelityWarn"'), 'UI must have the fidelity warning element');
    assert(html.includes('data.fidelity.numbersPreserved === false'), 'UI must render the warning from fidelity');
    const wk = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    assert(wk.includes('fidelityWarn'), 'compiled worker must embed the UI warning');
    assert(wk.includes('Restoring missing figures'), 'compiled worker must have the repair phase label');
  });

  console.log('\nALL DETERMINISTIC UNIT TESTS PASSED.');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
