// One-off live check for v36: 8th-grade readability + format preservation.
// Run: node benchmark/_v36_readability_check.js
const h = require('../engine/humanizer.js');

const sample = `## Weekly Study Plan

In today's rapidly evolving educational landscape, students increasingly leverage digital learning platforms to optimize their study workflows. Furthermore, adaptive algorithms foster personalized learning by continuously tracking individual student metrics and dynamically tailoring curricular materials. It is worth noting that these computational frameworks serve as a cornerstone for contemporary pedagogical methodology, thereby ensuring that students receive targeted feedback in real time.

The plan has three parts:

- Review notes for 20 minutes
- Do practice problems
- Write a short summary

Moreover, the integration of generative AI delves into novel paradigms of research and critical inquiry, paving the way for unprecedented intellectual breakthroughs. In conclusion, while algorithmic assessment presents certain ethical dilemmas regarding data privacy and academic integrity, its capacity to revolutionize pedagogical paradigms stands as an enduring testament to the power of human ingenuity.`;

(async () => {
  console.log('Input metrics:', JSON.stringify(h.calculateMetrics(sample), null, 2));
  const out = await h.runPass1Rewrite(sample, 'balance');
  console.log('\n--- OUTPUT ---\n' + out + '\n--------------\n');
  const m = h.calculateMetrics(out);
  console.log('Output metrics:', JSON.stringify(m, null, 2));
  const v = h.validateFormat(sample, out);
  console.log('Format check:', JSON.stringify(v, null, 2));
  const fog = m.gunningFog;
  console.log(`\nFOG: input vs output — see metrics above. Target: output fog <= input fog and near 8-12.`);
  console.log(fog <= 12 ? `PASS fog (${fog})` : `WARN fog (${fog}) above 12`);
  console.log(/## Weekly Study Plan/.test(out) ? 'PASS heading preserved' : 'FAIL heading lost');
  console.log(/- Review notes for 20 minutes/.test(out) ? 'PASS list preserved' : 'FAIL list lost');
  console.log(/\n\n/.test(out) ? 'PASS paragraph breaks present' : 'FAIL no paragraph breaks');
})().catch(e => { console.error('LIVE CHECK FAILED:', e.message); process.exit(1); });
