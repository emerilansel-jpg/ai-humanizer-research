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
  computeVoiceMarkers,
  computeUniformity,
  scoreQuillbotRisk,
  hasEditableRisk,
  assessDeuniform,
  parseSentenceReplacements,
  assessZeroGptRepair,
  assessVoicePolish,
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

function serverHasAdminGate(root) {
  const src = fs.readFileSync(path.join(root, 'engine/server.js'), 'utf8');
  return src.includes('async function checkAdmin') && (src.includes('ADMIN_KEY') || src.includes('adminConfig(')) && !src.includes("!== 'ADMIN'");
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
    // tells.js single source of truth counts (v39: +2 Copyleaks collocations,
    // +22 mechanical contractions, +4 corpus-phrase stylometry entries)
    assert(tells.BANNED_PATTERN_SOURCES.length === 185, 'banned count must stay 185');
    assert(tells.AI_FORMULA_SOURCES.length === 48, 'formula count must stay 48');
    assert(tells.STYLOMETRY_PHRASE_SOURCES.length === 47, 'stylometry count must stay 47');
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

  await test('Test 15: v39 detector bypass — HUMAN VOICE rules, collocation bans, voice metrics, guarded polish (all artifacts)', () => {
    const root = path.join(__dirname, '..');

    // 1. Mechanical collocation bans (Copyleaks explain-API discoveries).
    const col = mechanicalClean('AI has opened up new ways. There are real concerns about data privacy and more.');
    assert(!/AI has opened up new/i.test(col.cleaned), 'AI has opened up new must be replaced');
    assert(!/concerns about data privacy/i.test(col.cleaned), 'concerns about data privacy must be replaced');

    // 2. Mechanical contractions (v39 voice enforcement).
    const con = mechanicalClean('It is not possible that we do not know. They are not ready and we cannot wait.');
    assert(!/\bIt is not\b/.test(con.cleaned), 'It is not must contract');
    assert(!/\bdo not\b/.test(con.cleaned), 'do not must contract');
    assert(!/\bcannot\b/.test(con.cleaned), 'cannot must contract');
    assert(/isn't/.test(con.cleaned) && /don't/.test(con.cleaned) && /can't/.test(con.cleaned), 'contracted forms must appear');
    // Sentence capitalization must survive contraction at sentence start.
    const cap = mechanicalClean('It is fine. We are ready.');
    assert(/^It's fine/.test(cap.cleaned.trim()), 'sentence-initial contraction keeps capital: ' + cap.cleaned);

    // 3. Voice markers: flat text scores zero, voiced text scores above.
    const flat = calculateMetrics('Students now use digital learning platforms to plan their study time. These tools track how each student is doing and they adjust the lessons to fit. The plan has three parts and the app gives feedback.');
    assert(flat.voice && flat.voice.contractions === 0 && flat.voice.questions === 0, 'flat text must have zero voice markers');
    const voiced = calculateMetrics("It's fine, isn't it? I don't think we're lost - though I wasn't sure at first. We are here now, anyway.");
    assert(voiced.voice.contractions >= 3, 'voiced text must count contractions, got ' + voiced.voice.contractions);
    assert(voiced.voice.questions >= 1, 'voiced text must count questions');

    // 4. assessVoicePolish: pure guard — accepts voice gain, rejects number drift.
    const orig = 'The plan has three parts. Review notes for 20 minutes.';
    const pre = 'The plan has three parts. Review notes for 20 minutes.';
    const good = "The plan has three parts, doesn't it? Review notes for 20 minutes.";
    const bad = "The plan has three parts, doesn't it? Review notes for 25 minutes.";
    const v1 = assessVoicePolish(orig, pre, good);
    assert(v1.applied === true, 'voice-gaining candidate must be accepted: ' + v1.reason);
    const v2 = assessVoicePolish(orig, pre, bad);
    assert(v2.applied === false && /number/.test(v2.reason), 'number-changing candidate must be rejected: ' + v2.reason);
    const v3 = assessVoicePolish(orig, pre, pre);
    assert(v3.applied === false, 'no-gain candidate must be rejected');

    // 5. Markers present in every artifact.
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('HUMAN VOICE'), `${rel} must carry the HUMAN VOICE rule`);
      assert(src.includes('AVOID AI-CORPUS PHRASES'), `${rel} must carry the AVOID AI-CORPUS PHRASES rule`);
      assert(src.includes('computeVoiceMarkers'), `${rel} must define computeVoiceMarkers`);
      assert(src.includes('assessVoicePolish'), `${rel} must define assessVoicePolish`);
      assert(src.includes('polishVoice'), `${rel} must define polishVoice`);
      assert(src.includes('voiceRepair'), `${rel} must expose voiceRepair from auto-loop`);
      // Stock opener suggestions must be gone (they are now AI-corpus-common).
      assert(!src.includes("Use natural prepositional openers ('In practice,'"), `${rel} must not suggest stock openers`);
    }
    // VERSION_LOG v39 lives in store.js (engine) and build_worker.js (worker).
    const store = fs.readFileSync(path.join(root, 'engine/store.js'), 'utf8');
    assert(/version: 'v39'/.test(store), 'store.js must carry VERSION_LOG v39');
    assert(/version: 'v40'/.test(store), 'store.js must carry VERSION_LOG v40');
    assert(/version: 'v40'/.test(fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8')), 'build_worker.js must carry VERSION_LOG v40');
    assert(/version: 'v40'/.test(fs.readFileSync(path.join(root, 'worker.js'), 'utf8')), 'worker.js must carry VERSION_LOG v40');

    // 6. UI phase label for the voice pass.
    const html = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    assert(html.includes("voice: 'Adding human voice"), 'UI must have the voice phase label');
    const wk = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    assert(wk.includes('Adding human voice'), 'compiled worker must embed the voice phase label');
  });

  await test('Test 16: number-repair sanity guard — rejects prompt echo, format loss, length blow-up (F-01)', () => {
    const original = '## Plan\n\n- Review notes for 20 minutes\n- Do practice problems\n\nStudy apps track progress.';
    const pre = 'Study apps track progress, though it varies.\n\n## Plan\n\n- Review notes\n- Do practice problems';

    // 1. Prompt echo: the model pasted its own instructions into the answer.
    const leaked = 'RULES:\n- Insert each missing number exactly once.\n- Return ONLY the full corrected rewritten text.\n\n' + pre + ' Review notes 20 minutes.';
    const v1 = assessNumberRepair(original, pre, leaked);
    assert(v1.applied === false && /leaked/.test(v1.rejectReason), 'prompt echo must be rejected: ' + v1.rejectReason);

    // 2. Format loss: the figure comes back but the list is flattened.
    const flat = 'Study apps track progress, though it varies. Plan has two parts. Review notes for 20 minutes.';
    const v2 = assessNumberRepair(original, pre, flat);
    assert(v2.applied === false && /format/.test(v2.rejectReason), 'lost list must be rejected: ' + v2.rejectReason);

    // 3. Length blow-up: the whole source document is appended back.
    const dbl = pre + '\n\n' + original + '\n\nThe review takes 20 minutes.';
    const v3 = assessNumberRepair(original, pre, dbl);
    assert(v3.applied === false, 'duplicated document must be rejected: ' + v3.rejectReason);

    // 4. A real minimal restore still passes.
    const good = 'Study apps track progress, though it varies.\n\n## Plan\n\n- Review notes for 20 minutes\n- Do practice problems';
    const v4 = assessNumberRepair(original, pre, good);
    assert(v4.applied === true, 'minimal restore must be accepted: ' + v4.rejectReason);

    // 5. The guard ships in every artifact.
    const root = path.join(__dirname, '..');
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('prompt text leaked into candidate'), `${rel} must carry the leak rejection`);
      assert(src.includes('rejectReason'), `${rel} must return rejectReason`);
    }
  });

  await test('Test 17: source-audit coverage — Wikipedia vocabulary + blader staging tells (v40)', () => {
    const root = path.join(__dirname, '..');
    const sample = "Here's the thing, the plan works. Honestly? It could potentially work. The team meticulously garnered praise. It aligns with the brief. We took a deep dive. Let that sink in. That is the real win. A tempting approach would be to wait. This article will explain it. The following table shows it. These are intricate, valuable, enduring and bolstered claims.";
    const { cleaned } = mechanicalClean(sample);
    const gone = ["here's the thing", 'honestly?', 'could potentially', 'meticulously', 'garnered', 'aligns with', 'deep dive', 'let that sink in', 'that is the real win', 'a tempting approach would be', 'this article will', 'the following table', 'intricate', 'valuable', 'enduring', 'bolstered'];
    const low = cleaned.toLowerCase();
    for (const tell of gone) {
      assert(!low.includes(tell), `"${tell}" must be removed, got: ${cleaned}`);
    }
    // Plain-word replacements landed.
    assert(/carefully/.test(low) && /got praise/.test(low), 'Wikipedia vocabulary must become plain words: ' + cleaned);
    assert(/close look/.test(low), 'deep dive must become close look');
    // The two staging formulas exist and carry their source reason.
    assert(tells.AI_FORMULA_SOURCES.some(f => f.reason === 'Staged run-up (blader/humanizer)'), 'staged run-up formula must exist');
    assert(tells.AI_FORMULA_SOURCES.some(f => f.reason === 'Arguing with no one (blader/humanizer)'), 'arguing-with-no-one formula must exist');
    // Rules ship in every artifact.
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('NO STAGED RUN-UPS OR CLOSERS'), `${rel} must carry the staged run-up rule`);
      assert(src.includes('NO ARGUING WITH NO ONE'), `${rel} must carry the arguing-with-no-one rule`);
      assert(src.includes('NO FORCED TRIADS'), `${rel} must carry the triad rule`);
      assert(src.includes('NO DECORATIVE FORMATTING'), `${rel} must carry the decorative-formatting rule`);
      assert(src.includes('PREFER PLAIN GRAMMAR'), `${rel} must carry the plain-grammar rule`);
    }
    // The engine reads tells.js at runtime; the builder JSON-inlines it, so the
    // literal only reaches worker.js.
    assert(fs.readFileSync(path.join(root, 'engine/tells.js'), 'utf8').includes('Staged run-up (blader/humanizer)'), 'tells.js must carry the new formula tells');
    assert(fs.readFileSync(path.join(root, 'worker.js'), 'utf8').includes('Staged run-up (blader/humanizer)'), 'worker.js must inline the new formula tells');
    assert(fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8').includes("require('./engine/tells')"), 'build_worker.js must build from tells.js');
  });

  await test('Test 18: quiet ZeroGPT UI, loop accounting, predictable-structure gauge (v42)', () => {
    const root = path.join(__dirname, '..');
    const labeled = 'GEO relies on four core techniques:\n\n- **Direct answers:** Put clear definitions early. AI systems grab the takeaways fast.\n- **Citations:** Original research and quotes raise the odds an LLM cites you.\n- **Schema:** Structured data helps models map brands and people.\n- **Mentions:** LLMs weigh consensus across their training data and live web indices.';

    // 1. The gauge sees predictable structure (QuillBot's own wording).
    const u = computeUniformity(labeled);
    assert(u.parallelListLabels === 4, 'must count 4 parallel bold list labels, got ' + u.parallelListLabels);
    assert(u.bullets === 4, 'must count 4 bullets, got ' + u.bullets);
    assert(u.leadInColon === 1, 'must flag the colon lead-in before the list');
    const risk = scoreQuillbotRisk(labeled);
    assert(risk.reasons.some(r => /parallel list labels/.test(r)), 'risk must name parallel list labels: ' + risk.reasons.join(' | '));
    assert(risk.reasons.some(r => /colon lead-in/.test(r)), 'risk must name the colon lead-in: ' + risk.reasons.join(' | '));

    // 2. The new signals ship in every artifact and the rhythm pass targets them.
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('parallelListLabels'), `${rel} must carry parallelListLabels`);
      assert(src.includes('loops: loopSummary'), `${rel} must expose loops from auto-loop`);
      assert(src.includes('pass1Retries'), `${rel} must count pass-1 retries in loops`);
      assert(src.includes('hasEditableRisk'), `${rel} must gate the rhythm pass on editable risk`);
      assert(src.includes('list labels lost'), `${rel} must reject a rhythm edit that drops bold labels`);
    }
    for (const rel of ['engine/humanizer.js', 'build_worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('Break predictable structure'), `${rel} must tell the rhythm pass to break stock list frames`);
    }

    // 3. The ZeroGPT entry is back, score only: no icon, no verdict text.
    const html = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    assert(html.includes('det_zerogpt'), 'UI must render the ZeroGPT badge');
    assert(html.includes("setBadge('det_zerogpt', d.zerogpt, zgText)"), 'ZeroGPT badge must show the score only');
    assert(!html.includes('zgLabel') && !html.includes('zg.feedback'), 'ZeroGPT badge must not render verdict text');
    assert(!html.includes('zeroGptScore'), 'UI must not let live ZeroGPT drive the gauge');
    const wk = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    assert(wk.includes('det_zerogpt'), 'compiled worker must render the ZeroGPT badge');
    assert(!wk.includes('zgLabel'), 'compiled worker must not render ZeroGPT verdict text');

    // 4. The rhythm gate fires only on signals the pass can change: a risk
    //    built on source-owned structure (bold labels, colon lead-in) cannot
    //    be repaired, so the call would be wasted.
    const layoutOnly = { sentenceCount: 8, cv: 0.55, shortRatio: 0.25, longRatio: 0.12, openerRepeatRatio: 0, repeatTrigramRatio: 0.01, contractions: 3 };
    assert(hasEditableRisk(layoutOnly, 40) === false, 'layout-only risk must not trigger the rhythm pass');
    const flatRhythm = Object.assign({}, layoutOnly, { openerRepeatRatio: 0.3 });
    assert(hasEditableRisk(flatRhythm, 40) === true, 'repeated openers must trigger the rhythm pass');
    const noContractions = Object.assign({}, layoutOnly, { contractions: 0 });
    assert(hasEditableRisk(noContractions, 120) === true, 'no contractions over 80 words must trigger the rhythm pass');
    assert(hasEditableRisk({ sentenceCount: 2, cv: 0.9, shortRatio: 0.5, longRatio: 0.5, openerRepeatRatio: 0, repeatTrigramRatio: 0, contractions: 1 }, 20) === false, 'short clean text must not trigger the pass');

    // 5. A rhythm candidate that strips the bold labels is rejected.
    const pre = 'Tools sit in a row:\n\n- **Two:** A mid sentence sits here with about ten words.\n- **Four:** Done and dusted for now.';
    const stripped = 'Tools sit in a row:\n\n- Two: A mid sentence sits here with about ten words.\n- Four: Done and dusted for now.';
    const labelVerdict = assessDeuniform(pre, pre, stripped);
    assert(labelVerdict.applied === false && /list labels/.test(labelVerdict.reason), 'label loss must be rejected: ' + labelVerdict.reason);

    // 6. VERSION_LOG v42 in store + builder + worker.
    assert(/version: 'v42'/.test(fs.readFileSync(path.join(root, 'engine/store.js'), 'utf8')), 'store.js must carry VERSION_LOG v42');
    assert(/version: 'v42'/.test(fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8')), 'build_worker.js must carry VERSION_LOG v42');
    assert(/version: 'v42'/.test(wk), 'worker.js must carry VERSION_LOG v42');
    assert(/version: 'v43'/.test(wk), 'worker.js must carry VERSION_LOG v43');
  });

  await test('Test 19: batched flag repair, advisory ZeroGPT score (v46)', async () => {
    const root = path.join(__dirname, '..');
    // 1. The repair call and its guard live in the engine, builder and worker.
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('repairZeroGptSentences'), `${rel} must define the ZeroGPT sentence repair`);
      assert(src.includes('assessZeroGptRepair'), `${rel} must guard the ZeroGPT repair`);
      assert(src.includes('sentence repair applied'), `${rel} must log an applied sentence repair`);
      // v46: one batched call, counted once, and no rescan gate.
      assert(src.includes('loops.repairCalls = 1'), `${rel} must count the batched repair as one call`);
      assert(src.includes('+ loops.repairCalls +'), `${rel} must count repairCalls in totalCalls`);
      assert(!src.includes('rescan not lower'), `${rel} must not gate the repair on a rescan`);
      assert(!src.includes("loops.optionalPasses.push('zerogpt')"), `${rel} must not report a separate zerogpt pass`);
    }
    // 2. The single-sentence pass is gone: no per-sentence rewrite in the loop.
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(!src.includes('const fixResults = await Promise.all(batch.map'), `${rel} must not run one call per flagged sentence`);
    }
    // 3. VERSION_LOG v46 shipped.
    assert(/version: 'v46'/.test(fs.readFileSync(path.join(root, 'engine/store.js'), 'utf8')), 'store.js must carry v46');
    assert(/version: 'v46'/.test(fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8')), 'build_worker.js must carry v46');

    // 2. The reply parser accepts a fenced array and rejects a wrong count.
    assert.deepStrictEqual(parseSentenceReplacements('["a", "b"]', 2), ['a', 'b']);
    assert.deepStrictEqual(parseSentenceReplacements('Here is the list:\n```json\n["one",\n "two"]\n```', 2), ['one', 'two']);
    assert.strictEqual(parseSentenceReplacements('["a"]', 2), null, 'wrong count must be rejected');
    assert.strictEqual(parseSentenceReplacements('', 1), null, 'empty reply must be rejected');

    // 3. The guard keeps facts. A moved number or an identical text is rejected.
    const pre = 'GEO keeps 40 words ready. The page has 12 sections for readers.';
    const movedNumber = 'GEO keeps 41 words ready. The page has 12 sections for readers.';
    const edited = 'GEO keeps 40 words ready. The page now has 12 sections for readers.';
    assert.strictEqual(assessZeroGptRepair(pre, pre, movedNumber).applied, false, 'number change must be rejected');
    assert.strictEqual(assessZeroGptRepair(pre, pre, pre).applied, false, 'no-op must be rejected');
    assert.strictEqual(assessZeroGptRepair(pre, pre, edited).applied, true, 'a safe edit must pass');
  });


  await test('Test 20: aborted rewrite fixes (deadline, refund, failed chunks)', () => {
    const root = path.join(__dirname, '..');
    for (const rel of ['build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(/const parsed = await res\.json\(\);[\s\S]{0,900}clearTimeout\(timer\);/.test(src), `${rel} must read the body before it clears the deadline`);
      assert(src.includes('const res = await fetch(chatCompletionsUrl'), `${rel} must declare res inside the deadline scope`);
      assert(!/clearTimeout\(timer\);\s*\}\s*if \(!res\.ok\)/.test(src), `${rel} must not clear the deadline at the headers`);
      assert(src.includes('auto-loop refund (failed run)'), `${rel} must refund the credit when the run fails`);
      assert(src.includes('failedChunks'), `${rel} must count chunks that stayed unrewritten`);
    }
    for (const rel of ['build_worker.js', 'worker.js', 'engine/server.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(/if \(job\) \{ job\.error = (?:safeMessage|err\.message); job\.doneFlag = true; \}[\s\S]{0,700}refund/.test(src), `${rel} must refund inside the failure path`);
    }
    const eng = fs.readFileSync(path.join(root, 'engine/humanizer.js'), 'utf8');
    assert(eng.includes('failedChunks: 0'), 'engine loops must start failedChunks at 0');
    assert(eng.includes('loops.failedChunks++'), 'engine must count a chunk that falls back');
  });


  await test('Test 21: run budget and honest aborts (v47)', () => {
    const root = path.join(__dirname, '..');
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      const passStart = src.indexOf('if (inputWords <= 600) {');
      const budgetAt = src.indexOf('const budgetMs = Number(options.timeBudgetMs)');
      assert(passStart > 0 && budgetAt > 0 && budgetAt < passStart, `${rel} must arm the run budget before pass 1`);
      assert(src.includes('if (timeLeft() < 30000)'), `${rel} must not start a chunk batch that cannot finish`);
      assert(src.includes('REWRITE_UNAVAILABLE'), `${rel} must name the one honest abort reason`);
      assert(src.includes('final ZeroGPT scan skipped'), `${rel} must skip the advisory scan under budget`);
      assert(src.includes('initial detector scans skipped'), `${rel} must skip the first scans under budget`);
      assert(src.includes('(loops.pass1Calls - loops.failedChunks)'), `${rel} must not count unwritten chunks as calls`);
      assert(src.includes('__runDeadlineAt'), `${rel} must cap a call by the run budget`);
      // 75 s: a 300-word chunk with the full framework prompt measured over
      // 60 s, so every chunk of a 732-word run died on the old deadline.
      assert(src.includes('opts.fast ? 30000 : 90000'), `${rel} must allow 90 s for a real Mimo rewrite`);
      assert(src.includes('const CONCURRENCY = 8'), `${rel} must send every chunk out in one wave`);
      assert(src.includes('groupBlocksForRewrite'), `${rel} must group small paragraphs into fewer calls`);
      assert(src.includes('chunkErrors'), `${rel} must report why a chunk stayed unrewritten`);
      assert(src.includes('chunk rewrite failed, splitting it'), `${rel} must halve a chunk before giving up on it`);
    }
    // A backslash written in build_worker.js must survive the template literal.
    // The v48 call-log line shipped with /s+/ and an undefined timer name, and
    // every chunk of a long run failed with "callStart is not defined".
    for (const rel of ['worker.js', 'engine/humanizer.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('callStartedAt'), `${rel} must time a call at function scope`);
      assert(!/content\.split\(\/s\+\/\)/.test(src), `${rel} lost a regex escape in the call log`);
      assert(src.includes('content.split(/\\s+/)'), `${rel} must split words on whitespace`);
      assert(src.includes('softLeft() > 40000'), `${rel} must not start a 30 s pass without room for it`);
      assert(src.includes('const softLeft = () =>'), `${rel} must cap the polish passes on their own clock`);
    }
    for (const rel of ['build_worker.js', 'worker.js', 'engine/server.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      // 240 s, not 85 s: an HTTP Worker has no wall-clock limit while the
      // client stays connected, and a 732-word run measured 86 s with chunks
      // still aborted at the old budget.
      assert(src.includes('timeBudgetMs: 240000'), `${rel} must give a long document room to finish`);
      assert(src.includes('code: err.code || null'), `${rel} must return the abort reason to the caller`);
    }
    // Mimo setup: official host and model only, and HTTP errors are named.
    const engSrc = fs.readFileSync(path.join(root, 'engine/humanizer.js'), 'utf8');
    assert(engSrc.includes("base === 'https://api.xiaomimimo.com/v1'"), 'engine must accept only the official Mimo host');
    assert(engSrc.includes('mimo-v2.6-flash'), 'engine must default to mimo-v2.6-flash');
    assert(engSrc.includes('LLM call failed ('), 'engine must name an HTTP error instead of Empty content');
    const html = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    assert(html.includes('were not rewritten'), 'UI must tell the user when a run is partial');
    assert(fs.readFileSync(path.join(root, 'worker.js'), 'utf8').includes('were not rewritten'), 'compiled worker must carry the partial-run warning');
  });

  await test('Test 22: QuillBot local score calibrated on live 0% controls (v49)', () => {
    // Wikipedia human prose: live QuillBot says 0% AI. It has no contractions,
    // no short punch sentences, a low length CV, and repeats "In" naturally.
    const wiki = `Since 2002, bots have been allowed to run on Wikipedia but must be approved and supervised by a human. A bot created in 2002, rambot, transformed census data into short new articles about towns in the United States; the vast majority of town, city, and county articles were started by it. The 2007 ClueBot relied on simple heuristics to identify likely vandalism, while its 2010 successor, ClueBot NG, uses machine learning through an artificial neural network.

In 2022, the public release of ChatGPT inspired more experimentation with AI and writing Wikipedia articles. Another editor who experimented with this early version of ChatGPT said that ChatGPT's overview of "Weaponized incompetence" was decent, but that the citations were fabricated. Miguel García, a former Wikimedia member from Spain, said in 2024 that when ChatGPT was originally launched, the number of AI-generated articles on the site peaked. He added that the rate of AI articles has now stabilized due to the community's efforts to combat it.`;
    const wikiRisk = scoreQuillbotRisk(wiki);
    assert(wikiRisk.score < 25, `Wikipedia prose must be clean (got ${wikiRisk.score}: ${wikiRisk.reasons.join(' | ')})`);
    assert(!wikiRisk.reasons.some(r => /contractions|short punch|sentence variation/i.test(r)), 'absence of chatty markers must not count as risk');
    assert(wikiRisk.formulaHits === 0 && wikiRisk.phraseWeight === 0, 'Wikipedia prose has no AI phrase evidence');
    assert(wikiRisk.groundedFacts >= 5, 'Wikipedia prose is grounded in facts, got ' + wikiRisk.groundedFacts);

    // The user's rewritten GEO text: live QuillBot says 0% AI (tool said 52%).
    const geo = `Generative Engine Optimization, or GEO, means shaping digital content so AI models like ChatGPT, Gemini, Perplexity, and Google AI Overviews pick it, blend it, and cite it in their answers. Traditional SEO chases blue-link rankings with keywords and backlinks, but GEO chases a spot inside the AI reply itself.

People are trading clicks for plain questions, so getting seen now depends on how fast a large language model can pull your facts and trust them. These engines judge writing by clear meaning, recognized entities, and agreement across many sites, not by how often a keyword shows up.`;
    const geoRisk = scoreQuillbotRisk(geo);
    assert(geoRisk.score < 25, `GEO passage must be clean (got ${geoRisk.score}: ${geoRisk.reasons.join(' | ')})`);

    // AI slop with formulaic patterns and stock transitions must still flag.
    const slop = `In today's fast-paced digital landscape, artificial intelligence plays a pivotal role in modern industries. Furthermore, the technology fosters unprecedented innovation across multiple sectors. It is worth noting that this rapid evolution stands as a testament to human ingenuity. Moreover, researchers delve into novel architectures to seamlessly optimize performance. In conclusion, adoption surged by 42% in 2025.`;
    const slopRisk = scoreQuillbotRisk(slop);
    assert(slopRisk.score >= 60, `AI slop must score high (got ${slopRisk.score}: ${slopRisk.reasons.join(' | ')})`);
    assert(slopRisk.formulaHits >= 5, 'AI slop must count formula hits, got ' + slopRisk.formulaHits);

    // Calibration ships in every artifact and VERSION_LOG v49 exists.
    const root = path.join(__dirname, '..');
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('formulaHits'), `${rel} must count AI formula hits in the gauge`);
      assert(src.includes('groundedFacts'), `${rel} must report grounded facts in the gauge`);
      assert(src.includes('only present AI evidence counts as risk'), `${rel} must carry the positive-evidence rule`);
    }
    assert(/version: 'v49'/.test(fs.readFileSync(path.join(root, 'engine/store.js'), 'utf8')), 'store.js must carry VERSION_LOG v49');
    assert(/version: 'v49'/.test(fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8')), 'build_worker.js must carry VERSION_LOG v49');
    assert(/version: 'v49'/.test(fs.readFileSync(path.join(root, 'worker.js'), 'utf8')), 'worker.js must carry VERSION_LOG v49');
  });

  await test('Test 23: Model/provider details are admin-only (v50)', () => {
    const store = require('./store.js');
    const root = path.join(__dirname, '..');

    // Every model/provider name is scrubbed on the public surface.
    const dirty = 'Deadline on mimo-v2.6-flash via PesatRouter at api.pesatrouter.com and api.xiaomimimo.com (MIMO_API_KEY / PESATROUTER_API_KEY)';
    const clean = store.sanitizeModelInfo(dirty);
    assert(!/mimo|pesat|xiaomi/i.test(clean), 'sanitizeModelInfo must remove every model/provider name: ' + clean);
    assert(clean.includes('rewrite engine'), 'sanitized text should stay readable');

    // Public version log is scrubbed and includes v50.
    const pub = store.publicVersionLog(store.VERSION_LOG);
    assert(pub.some(v => v.version === 'v50'), 'public version log must include v50');
    for (const v of pub) {
      assert(!/mimo|pesatrouter|xiaomimimo/i.test(v.note), `public version note leaks model info (${v.version}): ${v.note}`);
    }
    // Admin-only helper still exposes the real configuration.
    const info = store.getModelInfo({ MIMO_API_KEY: 'k' });
    assert(info.activeChain[0].provider === 'Mimo', 'admin model info must expose the primary provider');
    assert(info.activeChain[0].models.includes('mimo-v2.6-flash'), 'admin model info must expose the real model');

    // Admin key is never hardcoded.
    for (const rel of ['engine/server.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(!src.includes("!== 'ADMIN'"), `${rel} must not hardcode the ADMIN key`);
      assert(src.includes('ADMIN_KEY') || src.includes('adminConfig('), `${rel} must read the admin key from configuration`);
      assert(src.includes('checkAdmin'), `${rel} must gate admin routes`);
      assert(src.includes('publicVersionLog'), `${rel} must scrub the public version log`);
    }

    // Public UI files never mention the model or provider.
    for (const rel of ['engine/index.html', 'engine/auth.html', 'engine/landing.html', 'engine/dashboard.html']) {
      const html = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(!/mimo|pesatrouter|xiaomimimo/i.test(html), `${rel} must not expose model/provider names`);
    }

    // Worker serves dedicated auth pages and admin overview/coupons endpoints.
    const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    assert(worker.includes('AUTH_CONTENT'), 'worker must embed the auth page');
    assert(worker.includes("pathname === '/login'") && worker.includes("pathname === '/register'"), 'worker must serve login/register pages');
    assert(worker.includes('/api/admin/overview') && worker.includes('/api/admin/coupons'), 'worker must expose admin endpoints');
    assert(serverHasAdminGate(root), 'server must gate admin endpoints');
  });

  await test('Test 24: Coupons, credits, and feedback intake (v50)', async () => {
    const store = require('./store.js');
    const root = path.join(__dirname, '..');
    const mem = new Map();
    const fakeStore = {
      async get(k, fb) { return mem.has(k) ? mem.get(k) : fb; },
      async put(k, v) { mem.set(k, v); },
      async del(k) { mem.delete(k); }
    };

    assert(store.normalizeCouponCode(' beta-friends ') === 'BETA-FRIENDS', 'coupon codes are normalized');
    assert(store.validateCouponCode('BETA-FRIENDS') === true, 'valid coupon code accepted');
    assert(store.validateCouponCode('AB') === false, 'short coupon code rejected');
    assert(store.validateCouponCode('bad code!') === false, 'invalid coupon characters rejected');

    // Fresh credit records start at zero so registration grants exactly 50.
    const fresh = await store.ensureCredits(fakeStore, 'u_new');
    assert(fresh.balance === 0, 'fresh credit balance must start at zero');
    const afterReg = await store.addCredits(fakeStore, 'u_new', store.FREE_CREDITS, 'register');
    assert(afterReg.balance === 50, 'registration must grant exactly 50 credits');

    // One redemption per user.
    const first = await store.redeemCoupon(fakeStore, 'u1', 'beta-friends');
    assert(first.status === 200 && first.body.added === 100 && first.body.credits === 100, 'first coupon redemption succeeds');
    const second = await store.redeemCoupon(fakeStore, 'u1', 'BETA-FRIENDS');
    assert(second.status === 409, 'same account cannot redeem a coupon twice');
    const other = await store.redeemCoupon(fakeStore, 'u2', 'BETA-FRIENDS');
    assert(other.status === 200, 'another account can redeem the same coupon');
    const invalid = await store.redeemCoupon(fakeStore, 'u2', 'NOPE-NOPE');
    assert(invalid.status === 404, 'unknown coupon is rejected');

    // Admin-created custom coupon with a total use cap.
    const bad = await store.createCoupon(fakeStore, { code: 'WAVE2', credits: 0 });
    assert(bad.status === 400, 'coupon with zero credits is rejected');
    const created = await store.createCoupon(fakeStore, { code: 'wave2', credits: 25, label: 'Wave 2', maxUses: 2 });
    assert(created.status === 200 && created.body.coupon.code === 'WAVE2', 'admin can create a custom coupon');
    const dup = await store.createCoupon(fakeStore, { code: 'WAVE2', credits: 25 });
    assert(dup.status === 409, 'duplicate coupon code is rejected');
    assert((await store.redeemCoupon(fakeStore, 'u3', 'WAVE2')).status === 200, 'custom coupon redeem 1');
    assert((await store.redeemCoupon(fakeStore, 'u4', 'WAVE2')).status === 200, 'custom coupon redeem 2');
    const capped = await store.redeemCoupon(fakeStore, 'u5', 'WAVE2');
    assert(capped.status === 410, 'coupon stops at maxUses');
    const listed = await store.listCoupons(fakeStore);
    const wave = listed.find(c => c.code === 'WAVE2');
    assert(wave && wave.uses === 2 && wave.source === 'custom', 'coupon list reports uses and source');

    // Admin config + constant-time compare.
    const cfg = store.adminConfig({ ADMIN_KEY: 's3cret', ADMIN_EMAILS: 'Admin@Example.com, second@example.com' });
    assert(cfg.adminKey === 's3cret' && cfg.adminEmails.length === 2 && cfg.adminEmails[0] === 'admin@example.com', 'adminConfig parses env');
    const cfgAlt = store.adminConfig({ ADMIN_KEY: 'primary-pass', ADMIN_KEYS: 'alt-one, alt-two', ADMIN_ALT_KEY: 'alt-three' });
    assert.deepStrictEqual(cfgAlt.adminKeys, ['primary-pass', 'alt-one', 'alt-two', 'alt-three'], 'adminConfig keeps primary + alternative keys');
    assert(cfgAlt.adminKey === 'primary-pass', 'primary admin key remains first');
    for (const rel of ['engine/server.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('adminKeys.some'), `${rel} must accept the primary and alternative admin keys`);
    }
    assert(store.safeEqualStr('abc', 'abc') === true && store.safeEqualStr('abc', 'abd') === false && store.safeEqualStr('', '') === false, 'safeEqualStr compares safely');

    // Auth page + feedback intake + server parity.
    const authHtml = fs.readFileSync(path.join(root, 'engine/auth.html'), 'utf8');
    assert(authHtml.includes('id="loginForm"') && authHtml.includes('id="registerForm"'), 'auth page has login and register forms');
    assert(authHtml.includes("post('/login'") && authHtml.includes("post('/register'"), 'auth page posts to login/register');
    const html = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    assert(html.includes('id="bugType"') && html.includes("value=\"feature\""), 'feedback modal offers bug and feature types');
    assert(!html.includes('AIHUMAN-FREE100'), 'UI must not hardcode a coupon code in placeholder');
    assert(html.includes('id="adminModal"') && html.includes('/admin/overview'), 'UI has an admin-gated panel');
    for (const rel of ['engine/server.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes("kind = String(type || 'bug')") || src.includes("const kind = String(type || 'bug')"), `${rel} must accept feature requests`);
      assert(src.includes("type: kind"), `${rel} must store the feedback type`);
      assert(src.includes('/api/admin/overview'), `${rel} must expose admin overview`);
    }
    // Worker and server mirror the same key route points.
    const serverSrc = fs.readFileSync(path.join(root, 'engine/server.js'), 'utf8');
    const workerSrc = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    for (const needle of ['redeemCoupon', 'listCoupons', 'createCoupon', 'sanitizeModelInfo', 'publicVersionLog', 'getModelInfo']) {
      assert(serverSrc.includes(needle), `server must use ${needle}`);
      assert(workerSrc.includes(needle), `worker must use ${needle}`);
    }
    assert(serverSrc.includes("req.url === '/login'") && serverSrc.includes("req.url === '/register'"), 'server serves auth pages');
  });

  await test('Test 25: UX auth boundary — landing, protected studio, dashboard (v51)', async () => {
    const root = path.join(__dirname, '..');
    const landing = fs.readFileSync(path.join(root, 'engine/landing.html'), 'utf8');
    const dashboard = fs.readFileSync(path.join(root, 'engine/dashboard.html'), 'utf8');
    const studio = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    const serverSrc = fs.readFileSync(path.join(root, 'engine/server.js'), 'utf8');
    const workerSrc = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    const builderSrc = fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8');

    // Landing is public marketing only — it must not embed the studio tool.
    assert(landing.includes('Create free account') && landing.includes('/login') && landing.includes('/register'), 'landing page links to auth');
    assert(!landing.includes('btnAutoLoop') && !landing.includes('analyze-heatmap'), 'landing page must not contain the studio tool');
    assert(landing.includes('/app') && landing.includes('/dashboard'), 'landing points logged-in users to studio/dashboard');
    assert(!/mimo|pesatrouter|xiaomimimo/i.test(landing) && !/mimo|pesatrouter|xiaomimimo/i.test(dashboard), 'public pages must not expose model/provider names');

    // Studio has no inline login/register modals anymore; auth lives on its own page.
    assert(!studio.includes('id="loginModal"') && !studio.includes('id="registerModal"'), 'studio must not embed login/register modals');
    assert(studio.includes('/dashboard') && studio.includes('id="navDashboard"'), 'studio links to the dashboard');
    assert(studio.includes('btnAutoLoop') && studio.includes('analyze-heatmap'), 'studio keeps the tool');
    assert(dashboard.includes('id="creditBalance"') && dashboard.includes('id="historyList"') && dashboard.includes('id="couponCode"'), 'dashboard shows credits, history and coupon redemption');
    assert(dashboard.includes('id="fbType"') && dashboard.includes('/reports'), 'dashboard includes feedback intake');

    // Server + worker gate the studio page, dashboard and analyze-heatmap behind login.
    for (const [name, src] of [['server', serverSrc], ['worker', workerSrc], ['builder', builderSrc]]) {
      assert(src.includes('/humanizer/app') && src.includes("'/app'"), `${name} serves the studio at /app`);
      assert(src.includes('dashboard'), `${name} serves the dashboard`);
      assert(src.includes('LANDING') && src.includes('DASHBOARD'), `${name} embeds landing and dashboard pages`);
      assert(/login\?next=/.test(src), `${name} redirects guests to login with a next param`);
      assert(src.includes('Please log in to use the studio.'), `${name} gates studio APIs behind login`);
    }
    assert(workerSrc.includes('LANDING_CONTENT') && workerSrc.includes('DASHBOARD_CONTENT'), 'worker embeds landing and dashboard content');
    assert(serverSrc.includes('LANDING_HTML_PATH') && serverSrc.includes('DASHBOARD_HTML_PATH'), 'server serves landing/dashboard files');

    // Dark mode default with light toggle persisted per browser (v52).
    for (const [name, src] of [['landing', landing], ['auth', fs.readFileSync(path.join(root, 'engine/auth.html'), 'utf8')], ['studio', studio], ['dashboard', dashboard]]) {
      assert(src.includes("localStorage.getItem('humanizer_theme')") && src.includes("localStorage.setItem('humanizer_theme'"), `${name} persists the theme choice`);
      assert(src.includes("id=\"themeToggle\"") && src.includes('data-theme'), `${name} has a dark/light toggle`);
      assert(src.includes('color-scheme: dark') && src.includes(':root[data-theme="light"]'), `${name} defaults to dark and supports light`);
    }
  });

  await test('Test 26: UX clarity and floating AI assistant (v53)', async () => {
    const root = path.join(__dirname, '..');
    const studio = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    const dashboard = fs.readFileSync(path.join(root, 'engine/dashboard.html'), 'utf8');
    const assistantJs = fs.readFileSync(path.join(root, 'engine/assistant.js'), 'utf8');
    const agentSrc = fs.readFileSync(path.join(root, 'engine/agent.js'), 'utf8');
    const serverSrc = fs.readFileSync(path.join(root, 'engine/server.js'), 'utf8');
    const workerSrc = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    const builderSrc = fs.readFileSync(path.join(root, 'build_worker.js'), 'utf8');

    // 1) All 10 detector checks are always visible (no dropdown).
    assert(!studio.includes('<details'), 'studio must not hide detector checks in a dropdown');
    for (const id of ['det_turnitin', 'det_zerogpt', 'det_gptzero', 'det_copyleaks', 'det_writer', 'det_originality', 'det_synthid', 'det_chatgpt_wm', 'det_claude_det', 'det_quillbot']) {
      assert(studio.includes('id="' + id + '"'), `studio must show ${id} badge`);
    }
    assert(studio.includes('All detector checks') && studio.includes('id="checksCount">10<'), 'studio labels the full detector list with a count of 10');

    // 2) Two-step flow: Scan first, then Humanize appears, plus a combo shortcut.
    assert(studio.includes('id="btnScanOriginal"') && studio.includes('id="btnAutoLoop"') && studio.includes('id="btnScanAndHumanize"'), 'studio offers Scan, Humanize, and Scan & Humanize');
    assert(studio.includes('Scan &amp; Humanize'), 'combo button is labeled Scan & Humanize');
    assert(studio.includes('function setScanFlow') && studio.includes("setScanFlow('scanned')") && studio.includes('scannedText'), 'studio tracks scan state for the two-step flow');
    assert(/btnHumanize\.style\.display = 'none'/.test(studio) && /btnHumanize\.style\.display = ''/.test(studio), 'Humanize button toggles on after scan');

    // 3) Writing style replaced by a plain detector-bypass selector.
    assert(!/Writing style/i.test(studio), 'Writing style control is removed');
    assert(studio.includes('Detector to bypass') && studio.includes('id="mode"'), 'studio exposes a detector bypass selector');
    for (const label of ['Bypass all detectors', 'Bypass Turnitin', 'Bypass ZeroGPT', 'Bypass Turnitin + ZeroGPT']) {
      assert(studio.includes(label), `bypass selector includes "${label}"`);
    }
    assert(studio.includes('<option value="balance" selected>'), 'balance mode is the selected default');

    // 4) Floating assistant is wired into studio + dashboard and served by server + worker.
    assert(studio.includes('<script src="assistant.js" defer></script>'), 'studio loads the floating assistant script');
    assert(dashboard.includes('<script src="assistant.js" defer></script>'), 'dashboard loads the floating assistant script');
    assert(assistantJs.includes("position: fixed") && assistantJs.includes('right: 18px') && assistantJs.includes('bottom: 18px'), 'assistant FAB is fixed to the bottom-right');
    assert(assistantJs.includes('Report a bug') && assistantJs.includes('Request a feature'), 'assistant offers bug + feature actions');
    assert(!/mimo|pesatrouter|xiaomimimo/i.test(assistantJs), 'assistant widget must not expose model/provider names');
    for (const [name, src] of [['server', serverSrc], ['builder', builderSrc], ['worker', workerSrc]]) {
      assert(src.includes('/assistant.js') && src.includes('/humanizer/assistant.js'), `${name} serves the assistant script for both path prefixes`);
      assert(src.includes('/api/chat/session') && src.includes('/api/chat/message') && src.includes('/api/chat/confirm') && src.includes('/api/chat/session/reset'), `${name} exposes the assistant chat routes`);
    }
    assert(workerSrc.includes('ASSISTANT_JS') && workerSrc.includes('createWorkerChatAgent'), 'worker embeds the assistant and agent');
    assert(agentSrc.includes("const CHAT_TOOLS = ['create_ticket', 'list_my_tickets', 'get_my_ticket'];"), 'agent tool whitelist is fixed');

    // 5) Agent behavior: strict JSON, pending confirmation, ownership, reset.
    const { createChatAgent, parseAssistantJson, normalizeAssistantAction } = require('./agent.js');
    const parsed = parseAssistantJson('```json\n{"reply":"Hi","action":null}\n```');
    assert(parsed && parsed.reply === 'Hi' && parsed.action === null, 'agent parses fenced JSON replies');
    const norm = normalizeAssistantAction({ tool: 'list_my_tickets', args: {} });
    assert(norm && norm.tool === 'list_my_tickets', 'agent normalizes action objects');

    const mem = new Map();
    const fakeStore = {
      async get(k, fb) { return mem.has(k) ? mem.get(k) : fb; },
      async put(k, v) { mem.set(k, v); },
      async del(k) { mem.delete(k); }
    };
    const llmQueue = [
      JSON.stringify({ reply: 'I can prepare that.', action: { tool: 'create_ticket', args: { type: 'feature', description: 'Add a CSV export button to the dashboard history table.' } } }),
      JSON.stringify({ reply: 'Here are your reports.', action: { tool: 'list_my_tickets', args: {} } }),
      JSON.stringify({ reply: 'Let me look.', action: { tool: 'get_my_ticket', args: { ticket_id: 'r_other' } } }),
      JSON.stringify({ reply: 'Sure.', action: { tool: 'delete_all_users', args: {} } })
    ];
    let seq = 0;
    const agent = createChatAgent({
      store: fakeStore,
      callLLM: async () => llmQueue.shift(),
      isEnabled: async () => true,
      sanitize: v => String(v),
      randomToken: n => (++seq).toString(16).padStart((n || 8) * 2, '0')
    });
    const u1 = { id: 'u1', email: 'u1@example.com' };
    const u2 = { id: 'u2', email: 'u2@example.com' };

    const initial = await agent.session(u1);
    assert(initial.status === 200 && initial.body.enabled === true && initial.body.session === null && initial.body.messages.length === 0, 'fresh session starts empty');

    const msg = await agent.message(u1, { text: 'Please add a CSV export button to the dashboard history table.' });
    assert(msg.status === 200 && msg.body.pending_action && msg.body.pending_action.tool === 'create_ticket', 'create_ticket becomes a pending action');
    assert(msg.body.pending_action.summary.includes('Submit feature request'), 'pending action summarizes the feature request');
    assert(!(await fakeStore.get('report-idx', [])).length, 'nothing is stored before confirmation');

    const deny = await agent.confirm(u2, { pending_action_id: msg.body.pending_action.id, confirm: true });
    assert(deny.status === 404, 'another user cannot confirm the pending action');
    const accepted = await agent.confirm(u1, { pending_action_id: msg.body.pending_action.id, confirm: true });
    assert(accepted.status === 200 && accepted.body.ok_result === true && accepted.body.result.type === 'feature', 'owner confirmation submits the ticket');
    const idx = await fakeStore.get('report-idx', []);
    assert(idx.length === 1, 'confirmed ticket is added to the report index');
    const stored = await fakeStore.get('report:' + accepted.body.result.id, null);
    assert(stored && stored.type === 'feature' && stored.userId === 'u1' && stored.email === 'u1@example.com' && stored.status === 'open', 'confirmed ticket stores type, owner, and email');
    assert(stored.title.length >= 3 && stored.description.includes('CSV export'), 'ticket title and description are populated');
    const replay = await agent.confirm(u1, { pending_action_id: msg.body.pending_action.id, confirm: true });
    assert(replay.status === 400, 'pending action cannot be confirmed twice');

    await fakeStore.put('report:r_other', { id: 'r_other', type: 'bug', title: 'Other user bug', description: 'Private report details here.', userId: 'u2', email: 'u2@example.com', status: 'open' });
    await fakeStore.put('report-idx', idx.concat(['r_other']));

    const listed = await agent.message(u1, { text: 'Show my reports' });
    assert(listed.status === 200 && listed.body.action_result && listed.body.action_result.ok === true, 'list_my_tickets runs immediately');
    assert(listed.body.action_result.result.tickets.length === 1 && listed.body.action_result.result.tickets[0].id === accepted.body.result.id, 'list_my_tickets only returns the user own tickets');

    const other = await agent.message(u1, { text: 'Show ticket r_other' });
    assert(other.body.action_result && other.body.action_result.ok === false && /not found/i.test(other.body.action_result.error), 'get_my_ticket rejects reports owned by other users');

    const unknown = await agent.message(u1, { text: 'Delete everything' });
    assert(unknown.body.action_result && unknown.body.action_result.ok === false && /can't run that action/i.test(unknown.body.action_result.error), 'unknown tool actions are rejected');

    const reset = await agent.reset(u1);
    assert(reset.status === 200 && reset.body.ok === true, 'reset succeeds');
    const afterReset = await agent.session(u1);
    assert(afterReset.body.session === null && afterReset.body.messages.length === 0, 'reset clears the open session');

    const failingAgent = createChatAgent({
      store: fakeStore,
      callLLM: async () => { throw new Error('LLM call failed (402): insufficient balance upstream'); },
      isEnabled: async () => true,
      sanitize: v => String(v),
      randomToken: n => (++seq).toString(16).padStart((n || 8) * 2, '0')
    });
    const failed = await failingAgent.message(u1, { text: 'Hello' });
    assert(failed.status === 502 && failed.body.ok === false, 'upstream LLM failure returns 502');
    assert(/temporarily unavailable/i.test(failed.body.error) && !/402|insufficient/i.test(failed.body.error), 'assistant hides raw provider errors from the user');
    assert(workerSrc.includes('fallbackEnv'), 'worker assistant falls back to the backup provider when the primary fails');

    // Chat routes must require login.
    for (const src of [serverSrc, workerSrc]) {
      assert(src.includes('Please log in to use the assistant.'), 'chat endpoints require a signed-in user');
      assert(src.includes("mode || 'balance'"), 'server and worker default to balance mode');
    }
    assert(!/academic_turnitin'/.test(serverSrc) && !/academic_turnitin'/.test(workerSrc.slice(workerSrc.lastIndexOf("mode || '"))), 'no stale academic_turnitin default remains');
  });

  await test('Test 27: admin usage + logs and loop-waste fixes (v54)', async () => {
    const root = path.join(__dirname, '..');
    const store = require('./store.js');

    // 1. Admin-only routes exist in server, builder and compiled worker.
    for (const rel of ['engine/server.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('/api/admin/usage'), `${rel} exposes the admin usage endpoint`);
      assert(src.includes('/api/admin/logs'), `${rel} exposes the admin logs endpoint`);
      assert(src.includes('recordUsage'), `${rel} records usage events`);
      assert(src.includes('creditsRefunded'), `${rel} logs refunded credits on a failed run`);
    }
    for (const rel of ['engine/store.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('function recordUsage'), `${rel} defines recordUsage`);
      assert(src.includes('function listUsageLogs'), `${rel} defines listUsageLogs`);
      assert(src.includes('function usageSummary'), `${rel} defines usageSummary`);
    }
    const serverSrc = fs.readFileSync(path.join(root, 'engine/server.js'), 'utf8');
    const usageBlock = serverSrc.slice(serverSrc.indexOf("adminPath === '/api/admin/usage'") - 200);
    assert(usageBlock.includes('checkAdmin(req)'), 'admin usage route is gated by checkAdmin');
    const workerSrc = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
    const workerUsage = workerSrc.slice(workerSrc.indexOf("pathname === '/api/admin/usage'") - 200);
    assert(workerUsage.includes('checkAdmin(env, request)'), 'worker admin usage route is gated by checkAdmin');

    // 2. recordUsage updates totals, per-user usage, and the log index.
    const mem = new Map();
    const fakeStore = {
      async get(k, fb) { return mem.has(k) ? mem.get(k) : fb; },
      async put(k, v) { mem.set(k, v); },
      async del(k) { mem.delete(k); }
    };
    await store.recordUsage(fakeStore, { type: 'auto-loop', ok: true, userId: 'u1', email: 'u1@example.com', inputWords: 100, outputWords: 95, llmCalls: 3, creditsCharged: 10 });
    await store.recordUsage(fakeStore, { type: 'auto-loop', ok: false, userId: 'u1', email: 'u1@example.com', inputWords: 50, llmCalls: 0, creditsCharged: 10, creditsRefunded: 10, error: 'failed' });
    await store.recordUsage(fakeStore, { type: 'chat', ok: true, userId: 'u2', email: 'u2@example.com', llmCalls: 1 });
    const summary = await store.usageSummary(fakeStore);
    assert.strictEqual(summary.totals.runs, 2, 'two rewrite runs counted');
    assert.strictEqual(summary.totals.okRuns, 1, 'ok runs counted');
    assert.strictEqual(summary.totals.failedRuns, 1, 'failed runs counted');
    assert.strictEqual(summary.totals.credits, 10, 'refunded credits are not counted as spent');
    assert.strictEqual(summary.totals.llmCalls, 4, 'model calls summed');
    assert.strictEqual(summary.totals.chatMessages, 1, 'chat messages counted');
    assert.strictEqual(summary.users.length, 2, 'per-user usage tracked');
    assert.strictEqual(summary.users[0].userId, 'u1', 'heavy user is listed first');
    const logs = await store.listUsageLogs(fakeStore, 10, 'auto-loop');
    assert.strictEqual(logs.length, 2, 'log list filters by type and stays newest-first');
    assert(logs[0].ok === false && logs[0].error === 'failed', 'failed run is logged with its error');

    // 3. Loop-waste fixes: in-flight lock, env passed to sentence repair, budgeted retries.
    const html = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    assert(html.includes('var humanizeBusy = false;') && html.includes('if (humanizeBusy)'), 'studio locks a second paid rewrite while one is running');
    assert(html.includes('adminUsage') && html.includes('adminLogs') && html.includes('loadAdminUsage'), 'admin panel renders usage and logs');
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes("repairZeroGptSentences(text, batch, mode, env)"), `${rel} passes env to the sentence repair (worker had no keys before)`);
      assert(/repairZeroGptSentences\(text, sentences, mode = 'universal', env = \{\}\)/.test(src), `${rel} repair accepts env`);
      assert(src.includes('Run budget reached before chunk retry'), `${rel} does not start a chunk retry without budget`);
      assert(src.includes('loops.pass1Retries += halves.length'), `${rel} counts every split retry call`);
    }
    // 4. Version log v54 in store, builder, and compiled worker.
    for (const rel of ['engine/store.js', 'build_worker.js', 'worker.js']) {
      assert(/version: 'v54'/.test(fs.readFileSync(path.join(root, rel), 'utf8')), `${rel} carries VERSION_LOG v54`);
    }
    assert(!/mimo|pesatrouter|xiaomimimo/i.test(JSON.parse(JSON.stringify(store.publicVersionLog(store.VERSION_LOG))).filter(v => v.version === 'v54')[0].note), 'v54 public note has no model names');
  });

  await test('Test 28: LLM token usage + USD cost estimate (v55)', async () => {
    const root = path.join(__dirname, '..');
    const store = require('./store.js');
    const humanizer = require('./humanizer.js');

    // 1. Price + cost math for the MiMo Flash overseas list price (USD / 1M tokens).
    assert.deepStrictEqual(humanizer.llmPriceFor('mimo-v2.6-flash'), { input: 0.14, cached: 0.0028, output: 0.28 }, 'flash price table matches the Xiaomi USD list price');
    assert.strictEqual(humanizer.llmPriceFor('xiaomi/mimo-v2.6-flash').input, 0.14, 'provider-prefixed model id resolves');
    const s1 = humanizer.createLLMUsageSink();
    humanizer.addLLMCallUsage(s1, 'mimo-v2.6-flash', 1e6, 1e6, 0);
    assert.strictEqual(s1.costUsd, 0.42, '1M input + 1M output flash = $0.42');
    const s2 = humanizer.createLLMUsageSink();
    humanizer.addLLMCallUsage(s2, 'mimo-v2.6-flash', 1e6, 0, 1e6);
    assert.strictEqual(s2.costUsd, 0.0028, 'cached input is billed at the cache-hit price');
    const s3 = humanizer.createLLMUsageSink();
    humanizer.addLLMCallUsage(s3, 'pesat-pro', 1000, 500, 0);
    assert.strictEqual(s3.costUsd, 0, 'unknown model adds no guessed cost');
    assert.strictEqual(s3.unpricedCalls, 1, 'unknown model is flagged as unpriced');
    assert.strictEqual(s1.calls, 1, 'call count is tracked');

    // 2. All artifacts capture usage and cost.
    for (const rel of ['engine/humanizer.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('function llmPriceFor') && src.includes('function addLLMCallUsage') && src.includes('function createLLMUsageSink'), `${rel} has the cost helpers`);
      assert(src.includes('su.prompt_tokens') && src.includes('su.completion_tokens'), `${rel} reads token usage from the model reply`);
    }
    for (const rel of ['engine/server.js', 'build_worker.js', 'worker.js']) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(src.includes('costUsd: usageSink.costUsd') || src.includes('costUsd: chatUsageSink.costUsd') || src.includes('costUsd: sentenceUsageSink.costUsd'), `${rel} logs cost on usage records`);
      assert(src.includes('promptTokens'), `${rel} logs token counts`);
    }

    // 3. recordUsage sums tokens and cost into totals and per-user usage.
    const mem = new Map();
    const fakeStore = {
      async get(k, fb) { return mem.has(k) ? mem.get(k) : fb; },
      async put(k, v) { mem.set(k, v); },
      async del(k) { mem.delete(k); }
    };
    await store.recordUsage(fakeStore, { type: 'auto-loop', ok: true, userId: 'u1', email: 'u1@example.com', llmCalls: 2, promptTokens: 1000, completionTokens: 500, cachedTokens: 200, costUsd: 0.000252 });
    await store.recordUsage(fakeStore, { type: 'chat', ok: true, userId: 'u1', email: 'u1@example.com', llmCalls: 1, promptTokens: 100, completionTokens: 50, cachedTokens: 0, costUsd: 0.000028 });
    const summary = await store.usageSummary(fakeStore);
    assert.strictEqual(summary.totals.promptTokens, 1100, 'total prompt tokens summed');
    assert.strictEqual(summary.totals.completionTokens, 550, 'total completion tokens summed');
    assert.strictEqual(summary.totals.cachedTokens, 200, 'total cached tokens summed');
    assert.strictEqual(summary.totals.costUsd, 0.00028, 'total cost summed across record types');
    const u1 = summary.users.find(u => u.userId === 'u1');
    assert.strictEqual(u1.costUsd, 0.00028, 'per-user cost summed');
    const logs = await store.listUsageLogs(fakeStore, 10);
    assert.strictEqual(logs[0].costUsd, 0.000028, 'log keeps the per-event cost');

    // 4. Admin UI shows USD cost; v55 is public and scrubbed.
    const html = fs.readFileSync(path.join(root, 'engine/index.html'), 'utf8');
    assert(html.includes('fmtUsd') && html.includes('estimated model cost (USD)'), 'admin usage panel shows USD cost');
    for (const rel of ['engine/store.js', 'build_worker.js', 'worker.js']) {
      assert(/version: 'v55'/.test(fs.readFileSync(path.join(root, rel), 'utf8')), `${rel} carries VERSION_LOG v55`);
    }
    assert(!/mimo|pesatrouter|xiaomimimo/i.test(store.publicVersionLog(store.VERSION_LOG).filter(v => v.version === 'v55')[0].note), 'v55 public note has no model names');
  });

  console.log('\nALL DETERMINISTIC UNIT TESTS PASSED.');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
