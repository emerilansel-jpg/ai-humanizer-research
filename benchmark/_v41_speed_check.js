// v41 check: wall-clock speed, QuillBot-style cadence gauge, token budget.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

// Load the live keys from wrangler.toml [vars] (never printed).
const toml = fs.readFileSync(path.join(root, 'wrangler.toml'), 'utf8');
for (const line of toml.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*"([^"]*)"/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const h = require(path.join(root, 'engine', 'humanizer.js'));

const SHORT = `Artificial intelligence is transforming the way modern businesses operate. Many companies now leverage machine learning algorithms to analyze vast amounts of data and gain valuable insights into consumer behaviour. This technology enables organizations to streamline their operations, reduce costs, and improve overall efficiency. Furthermore, AI-powered chatbots are increasingly being utilized in customer service to provide instant responses to common inquiries. These tools help businesses maintain high levels of customer satisfaction while simultaneously reducing the workload on human agents. In conclusion, the adoption of AI represents a significant shift in how companies approach their daily operations, and its importance cannot be overstated.`;

const LONG = `Online learning has changed a lot over the past decade. Universities now run most of their courses through digital platforms, and students expect to find lecture recordings, reading lists, and quizzes in one place. This shift has made education more flexible, but it has also created new problems that nobody fully expected.

One major issue is attention. A recorded lecture can be paused, replayed, or watched at double speed, which sounds helpful until you realise how little of it stays in memory. Studies of video learning suggest that students who watch at normal speed and take handwritten notes remember more than students who race through the material twice. The convenience is real, but it is not free.

Assessment is the second problem. Take-home exams were meant to test understanding rather than recall. In practice, they often test how fast a student can search for the right answer. Some departments responded by moving back to in-person tests, while others redesigned their questions to ask for reasoning instead of facts. Neither fix is perfect, and the debate continues.

Teachers feel the change most sharply. Preparing a good online course takes far longer than preparing a lecture, because every explanation has to stand on its own without a room full of puzzled faces to give feedback. Grading also takes longer when answers arrive as screenshots, PDFs, and badly formatted documents. Many instructors say the extra hours are the hardest part of the job now.

None of this means online learning is a failure. It reaches students who could never attend a campus, and it allows working adults to study around a job. The real lesson is that the tools only help when the course is designed around how people actually learn, not around what the software makes easy.`;

function words(t) { return t.split(/\s+/).filter(Boolean).length; }

async function run(label, text) {
  const before = h.scoreQuillbotRisk(text);
  const t0 = Date.now();
  const phases = [];
  const res = await h.autoLoopHumanize(text, 'balance', (p) => {
    const last = phases[phases.length - 1];
    if (!last || last.phase !== p.phase) phases.push({ phase: p.phase, at: Date.now() - t0 });
  }, { timeBudgetMs: 120000 });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const after = res.evaluation.detectors.quillbot.detail;
  console.log('\n=== ' + label + ' ===');
  console.log('input words: ' + words(text) + ' | output words: ' + words(res.rewritten));
  console.log('wall clock: ' + secs + ' s');
  console.log('phases: ' + phases.map(p => p.phase + '@' + (p.at / 1000).toFixed(1) + 's').join(' -> '));
  console.log('sentence repair calls: ' + res.retryTries);
  console.log('quillbot risk: ' + before.score + ' -> ' + after.score +
    ' (cv ' + before.cv + ' -> ' + after.cv + ', openers ' + before.openerRepeatRatio + ' -> ' + after.openerRepeatRatio + ')');
  console.log('rhythm pass: ' + JSON.stringify(res.uniformityRepair));
  console.log('voice pass: ' + JSON.stringify({ attempted: res.voiceRepair.attempted, applied: res.voiceRepair.applied, reason: res.voiceRepair.reason }));
  console.log('number repair: ' + JSON.stringify({ attempted: res.numberRepair.attempted, applied: res.numberRepair.applied }));
  console.log('fidelity numbers preserved: ' + res.fidelity.numbersPreserved);
  console.log('format issues: ' + (res.formatIssues.length ? res.formatIssues.join('; ') : 'none'));
  console.log('local AI estimate: ' + res.metrics.estimatedAiScore + '% | stylometry: ' + res.metrics.stylometry.score);
  console.log('--- output head ---\n' + res.rewritten.slice(0, 600));
}

const LONG900 = LONG + '\n\n' + LONG.replace(/Online learning/g, 'Remote study').replace(/Students/g, 'Learners');

(async () => {
  const only = process.argv[2] || 'both';
  const cases = [['150-word sample', SHORT], ['300-word sample', LONG], ['900-word sample', LONG900]];
  for (const [label, text] of cases) {
    if (only !== 'both' && !label.startsWith(only)) continue;
    await run(label, text);
  }
})().catch(e => { console.error('FAILED: ' + e.message); process.exit(1); });
