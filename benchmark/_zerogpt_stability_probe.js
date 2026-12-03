const { scanZeroGptLive } = require('../engine/humanizer.js');

const sample100 = `The rapid growth of remote work has changed how teams communicate and manage projects. Many companies now rely on digital tools to coordinate tasks, share files, and track progress across different time zones. While this flexibility can improve productivity, it also creates challenges for collaboration and employee well-being. Managers must set clear expectations, encourage regular check-ins, and support healthy boundaries between work and personal life. When organizations invest in communication and trust, remote teams can perform effectively while maintaining a sustainable work culture.`;

const sample300 = `The rapid growth of remote work has changed how teams communicate and manage projects across industries. Many companies now rely on digital tools to coordinate tasks, share files, and track progress across different time zones. While this flexibility can improve productivity and reduce commuting time, it also creates challenges for collaboration, accountability, and employee well-being. Managers must set clear expectations, encourage regular check-ins, and support healthy boundaries between work and personal life. Without intentional communication, remote teams can experience misunderstandings, isolation, and uneven workloads.

Technology plays a central role in making distributed work possible, but tools alone are not enough. Organizations need shared norms for meetings, documentation, and response times so employees understand how decisions are made. Written communication becomes especially important because it creates a record that team members can revisit when they are working asynchronously. At the same time, leaders should avoid excessive monitoring, which can damage trust and reduce motivation. A balanced approach combines transparent processes with autonomy, allowing people to manage their schedules while remaining aligned with team goals.

Employee well-being is another critical factor in remote work success. The convenience of working from home can blur the line between professional and personal responsibilities, leading to longer hours and burnout. Companies can address this risk by promoting reasonable workloads, encouraging breaks, and respecting time off. Training managers to recognize signs of stress and to offer support can make a significant difference. When organizations invest in communication, trust, and sustainable practices, remote teams can perform effectively while maintaining a healthy work culture over the long term.`;

async function probe(label, text, runs=5) {
  const results = [];
  for (let i=0; i<runs; i++) {
    try {
      const r = await scanZeroGptLive(text);
      results.push({
        run: i+1,
        ok: !r.scanFailed,
        scanFailed: !!r.scanFailed,
        isHuman: r.isHuman ?? null,
        fakePercentage: r.fakePercentage ?? null,
        feedback: r.feedback ?? null,
        error: r.error || null
      });
      console.log(`[${label}] run ${i+1}/${runs}:`, JSON.stringify(results[results.length-1]));
    } catch (e) {
      results.push({run:i+1, ok:false, scanFailed:true, isHuman:null, fakePercentage:null, feedback:null, error:String(e.message||e)});
      console.log(`[${label}] run ${i+1}/${runs} ERROR:`, e.message||e);
    }
    // small delay to avoid hammering
    await new Promise(r => setTimeout(r, 1500));
  }
  const ok = results.filter(r=>r.ok && typeof r.fakePercentage==='number');
  const vals = ok.map(r=>r.fakePercentage);
  const mean = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : null;
  const min = vals.length ? Math.min(...vals) : null;
  const max = vals.length ? Math.max(...vals) : null;
  const variance = vals.length ? vals.reduce((a,b)=>a+Math.pow(b-mean,2),0)/vals.length : null;
  const stddev = variance==null?null:Math.sqrt(variance);
  return {label, words: text.trim().split(/\s+/).length, runs, okCount: ok.length, values: vals, mean, min, max, stddev, results};
}

(async () => {
  console.log('=== ZeroGPT stability probe ===');
  const r100 = await probe('100w-humanlike', sample100, 5);
  const r300 = await probe('300w-humanlike', sample300, 5);
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify({r100: {...r100, results: undefined}, r300: {...r300, results: undefined}}, null, 2));
  console.log('\n=== FULL RESULTS ===');
  console.log(JSON.stringify({r100, r300}, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
