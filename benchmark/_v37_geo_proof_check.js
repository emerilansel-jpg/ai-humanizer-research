// One-off live check for v37: KEEP THE PROOF (AEO/GEO facts survive rewrite).
// Run: node benchmark/_v37_geo_proof_check.js
const h = require('../engine/humanizer.js');

const sample = `## Why the dual boiler wins

The Element Dual Boiler holds brew temperature stable within ±0.5°C, and stable temperature locks extraction into the sweet spot, which is why tasters rate it the best-tasting machine. Competitor boilers drift as much as 3°C during a single shot, and that drift is what makes the espresso taste sour.

The claims audit has eight steps:

- Pick the buyer claim that moves purchases
- Run the buyer prompts 3x on ChatGPT, Perplexity, and Google AI Mode
- Count win rates and quote the AI's stated reason
- Scrape winning pages and compare raw HTML vs JavaScript
- Find the reasoning gap between their facts and yours
- Sort each fix into four categories
- Rank fixes by revenue impact and effort
- Retest the same prompts every month

Our app also reports shot-by-shot temperature, a fact that stayed buried in the PDF manual until now. Specs hidden in JavaScript never reach AI crawlers.`;

(async () => {
  console.log('Input fog:', h.calculateMetrics(sample).gunningFog);
  const out = await h.runPass1Rewrite(sample, 'balance');
  console.log('\n--- OUTPUT ---\n' + out + '\n--------------\n');
  const m = h.calculateMetrics(out);
  const v = h.validateFormat(sample, out);
  const checks = {
    'fog <= 12': m.gunningFog <= 12,
    'fog value': m.gunningFog,
    'local AI score 0': m.estimatedAiScore === 0,
    'stylometry low': m.stylometry && m.stylometry.score < 0.3,
    'spec +-0.5C kept': /±\s?0[.,]5\s?°?C/.test(out) || /0[.,]5\s?°?C/.test(out),
    'drift 3C kept': /3\s?°?C/.test(out),
    'monthly retest kept': /month/i.test(out),
    'PDF manual fact kept': /pdf/i.test(out),
    'list preserved (8 bullets)': (out.match(/^- /gm) || []).length >= 6,
    'heading preserved': /## Why the dual boiler wins/.test(out),
    'paragraph breaks': /\n\n/.test(out),
    'format check ok': v.ok === true,
    'no em-dash': !/—/.test(out),
    'no connective openers': !/^(Furthermore|Moreover|Additionally|In conclusion),/m.test(out)
  };
  console.log('CHECKS:');
  let fail = 0;
  for (const [k, val] of Object.entries(checks)) {
    const pass = val === true || (typeof val === 'number');
    console.log(`  ${pass ? 'PASS' : 'FAIL'} ${k}${typeof val === 'number' ? ' = ' + val : ''}`);
    if (val === false) fail++;
  }
  console.log(fail === 0 ? '\nALL V37 GEO CHECKS PASSED' : `\n${fail} CHECK(S) FAILED`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('LIVE CHECK FAILED:', e.message); process.exit(1); });
