// Deterministic unit tests - no LLM, no external network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  mechanicalClean,
  calculateMetrics,
  checkFidelity,
  countSyllables,
  analyzeSentences,
  validateFormat,
  getPurposeReadabilityInstruction
} = require('./humanizer.js');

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

  console.log('\nALL DETERMINISTIC UNIT TESTS PASSED.');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
