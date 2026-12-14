// v39 live check: run the real auto-loop on the Copyleaks/QuillBot failing sample,
// then report the voice metrics and the detectors' reaction.
const h = require('../engine/humanizer.js');
const fs = require('fs');

const sample = `## Weekly Study Plan

In today's rapidly evolving educational landscape, students increasingly leverage digital learning platforms to optimize their study workflows. Furthermore, adaptive algorithms foster personalized learning by continuously tracking individual student metrics and dynamically tailoring curricular materials. It is worth noting that these computational frameworks serve as a cornerstone for contemporary pedagogical methodology, thereby ensuring that students receive targeted feedback in real time.

The plan has three parts:

- Review notes for 20 minutes
- Do practice problems
- Write a short summary

Moreover, the integration of generative AI delves into novel paradigms of research and critical inquiry, paving the way for unprecedented intellectual breakthroughs. In conclusion, while algorithmic assessment presents certain ethical dilemmas regarding data privacy and academic integrity, its capacity to revolutionize pedagogical paradigms stands as an enduring testament to the power of human ingenuity.`;

(async () => {
  const t0 = Date.now();
  const res = await h.autoLoopHumanize(sample, 'balance', (p) => {
    if (p && p.phase) process.stdout.write('.');
  });
  process.stdout.write('\n');

  const out = res.rewritten || '';
  fs.writeFileSync('benchmark/_v39_output_live.txt', out);

  console.log('--- OUTPUT ---');
  console.log(out);
  console.log('--- RESULT FIELDS ---');
  console.log(JSON.stringify({
    voiceRepair: res.voiceRepair,
    numberRepair: res.numberRepair,
    fidelity: res.fidelity,
    metrics: res.metrics && {
      gunningFog: res.metrics.gunningFog,
      estimatedAiScore: res.metrics.estimatedAiScore,
      stylometry: res.metrics.stylometry,
      voice: res.metrics.voice
    },
    formatIssues: res.formatIssues,
    zeroGptScore: res.evaluation && res.evaluation.zeroGptScore,
    zgPassed: res.evaluation && res.evaluation.detectors && res.evaluation.detectors.zerogpt && res.evaluation.detectors.zerogpt.passed,
    seconds: Math.round((Date.now() - t0) / 100) / 10
  }, null, 2));

  const v = h.computeVoiceMarkers(out);
  console.log('--- INDEPENDENT VOICE MARKERS ---');
  console.log(JSON.stringify(v, null, 2));
})().catch(e => { console.error('FAILED:', e); process.exit(1); });
