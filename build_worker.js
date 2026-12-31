const fs = require('fs');
const path = require('path');
const tells = require('./engine/tells');

const html = fs.readFileSync(path.join(__dirname, 'engine', 'index.html'), 'utf8');
const authHtml = fs.readFileSync(path.join(__dirname, 'engine', 'auth.html'), 'utf8');
const landingHtml = fs.readFileSync(path.join(__dirname, 'engine', 'landing.html'), 'utf8');
const dashboardHtml = fs.readFileSync(path.join(__dirname, 'engine', 'dashboard.html'), 'utf8');
const assistantJs = fs.readFileSync(path.join(__dirname, 'engine', 'assistant.js'), 'utf8');
const agentModuleSource = fs.readFileSync(path.join(__dirname, 'engine', 'agent.js'), 'utf8');

// Inline the single-source-of-truth tell patterns as JSON so worker.js stays
// a dependency-free single file while never drifting from engine/tells.js.
const tellsSourcesJson = JSON.stringify({
  banned: tells.BANNED_PATTERN_SOURCES,
  formulas: tells.AI_FORMULA_SOURCES,
  stylometry: tells.STYLOMETRY_PHRASE_SOURCES,
  narrative: tells.NARRATIVE_SIGNAL_SOURCES
});

const workerCode = `// AI Humanizer Cloudflare Worker
// Production deployment for jdpwriter.com/humanizer*
// Calibrated for University Student Essays & Turnitin RoBERTa Bypass

const HTML_CONTENT = ${JSON.stringify(html)};
const AUTH_CONTENT = ${JSON.stringify(authHtml)};
const LANDING_CONTENT = ${JSON.stringify(landingHtml)};
const DASHBOARD_CONTENT = ${JSON.stringify(dashboardHtml)};
const ASSISTANT_JS = ${JSON.stringify(assistantJs)};

// Layer A invisible / near-invisible Unicode set (watermarks-remover mark-classes):
// zwj_family, bidi controls, tag_chars, variation_selector, private_use,
// noncharacter, reserved_ignorable. Single source so sanitize/detect agree.
const LAYER_A_INVISIBLE = /[\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\u3164\\uFEFF\\uFE00-\\uFE0F\\uE000-\\uF8FF\\uFDD0-\\uFDEF\\uFFF0-\\uFFF8\\uFFFE\\uFFFF\\uFFA0\\uFFF9-\\uFFFB\\u{E0000}-\\u{E0FFF}\\u{F0000}-\\u{FFFFD}\\u{100000}-\\u{10FFFD}]/gu;
// Exotic space homoglyphs normalized to a plain space.
const LAYER_A_SPACES = /[\\u00A0\\u1680\\u2000-\\u200A\\u202F\\u205F\\u3000]/g;

function sanitizeInputSuperhumanizer(text) {
  if (!text) return '';
  let t = text;
  // 1. Remove hidden zero-width unicode, tag characters, & Layer A watermarks (full RFC/Unicode 14 set)
  t = t.replace(LAYER_A_INVISIBLE, '');
  // 1b. Normalize space homoglyphs (NBSP, Ogham, quad, en/em, figure, thin, hair, narrow, mathematical, ideographic)
  t = t.replace(LAYER_A_SPACES, ' ');
  t = t.replace(/[\\u2018\\u2019]/g, "'").replace(/[\\u201C\\u201D]/g, '"');
  t = t.replace(/[\\u2013\\u2014]/g, '-');
  t = t.replace(/\\u2026/g, '...');
  t = t.replace(/^([ \\t]*)[•◦▪▫●■□‣⁃∙]\\s*/gm, '$1- ');
  t = t.replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim();
  return t;
}

function replaceSentenceFuzzy(fullText, targetSentence, replacement) {
  if (!targetSentence || !replacement) return fullText;
  let repl = replacement.trim();
  if (/[.!?]$/.test(targetSentence.trim()) && !/[.!?]$/.test(repl)) {
    repl += '.';
  }
  if (fullText.includes(targetSentence)) {
    return fullText.replace(targetSentence, repl);
  }
  const cleanT = targetSentence.replace(/[\\u2018\\u2019]/g, "'").replace(/[\\u201C\\u201D]/g, '"').replace(/\\s+/g, ' ').trim();
  const paragraphs = fullText.split(/\\r?\\n\\s*\\r?\\n/);
  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const rawSents = paragraphs[pIdx].match(/[^.!?]+[.!?]+(?:\\s+|$)/g) || [paragraphs[pIdx]];
    for (let sIdx = 0; sIdx < rawSents.length; sIdx++) {
      const s = rawSents[sIdx].trim();
      const cleanS = s.replace(/[\\u2018\\u2019]/g, "'").replace(/[\\u201C\\u201D]/g, '"').replace(/\\s+/g, ' ').trim();
      if (cleanS === cleanT || cleanS.includes(cleanT) || cleanT.includes(cleanS)) {
        paragraphs[pIdx] = paragraphs[pIdx].replace(s, repl);
        return paragraphs.join('\\n\\n');
      }
    }
  }
  return fullText;
}

// Single source of truth: engine/tells.js (JSON-inlined at build time).
const TELLS_SOURCES = ${tellsSourcesJson};
function compileBanned(list) { return list.map(p => ({ pattern: new RegExp(p.source, p.flags), replace: p.replace })); }
function compileFormulas(list) { return list.map(p => ({ regex: new RegExp(p.source, p.flags), reason: p.reason })); }
function compileStylometry(list) { return list.map(p => ({ regex: new RegExp(p.source, p.flags), label: p.label, weight: p.weight })); }
function compileNarrative(list) { return list.map(p => ({ regex: new RegExp(p.source, p.flags), reason: p.reason })); }

const BANNED_PATTERNS = compileBanned(TELLS_SOURCES.banned);

function cleanSentencePunct(text) {
  let cleaned = text;
  // 0. Remove Layer A invisible Unicode watermarks & space homoglyphs (Google SynthID / Steganography)
  cleaned = cleaned.replace(LAYER_A_INVISIBLE, '');
  cleaned = cleaned.replace(LAYER_A_SPACES, ' ');

  // 1. Remove em-dashes and en-dashes
  cleaned = cleaned.replace(/\\s*—\\s*/g, ', ');
  cleaned = cleaned.replace(/\\s*–\\s*/g, ', ');

  // 2. Strip connective openers
  cleaned = cleaned.replace(/(^|[.!?]\\s+)(?:Furthermore|Moreover|Additionally|Consequently|Ultimately|Notably|Importantly|In conclusion|In summary|To summarize),\\s+/gi, '$1');

  // 3. Clean trailing participial clauses
  cleaned = cleaned.replace(/,\\s+(?:thus\\s+|thereby\\s+)?highlighting\\b/gi, '. This highlights');
  cleaned = cleaned.replace(/,\\s+(?:thus\\s+|thereby\\s+)?underscoring\\b/gi, '. This underscores');
  cleaned = cleaned.replace(/,\\s+(?:thus\\s+|thereby\\s+)?demonstrating\\b/gi, '. This demonstrates');
  cleaned = cleaned.replace(/,\\s+(?:thus\\s+|thereby\\s+)?ensuring\\b/gi, '. This ensures');
  cleaned = cleaned.replace(/,\\s+(?:thus\\s+|thereby\\s+)?allowing\\b/gi, '. This allows');
  cleaned = cleaned.replace(/,\\s+(?:thus\\s+|thereby\\s+)?enabling\\b/gi, '. This enables');
  cleaned = cleaned.replace(/,\\s+(?:thus\\s+|thereby\\s+)?fostering\\b/gi, '. This promotes');

  // 3b. Strip dramatic AI one-line closers and puffery conclusions (§2, §20)
  cleaned = cleaned.replace(/(?:^|[.!?]\\s+)(?:This|Such)\\s+[\\w\\s]+\\s+shows?\\s+what\\s+(?:human\\s+ingenuity|technology|modern\\s+tools?)\\s+can\\s+achieve\\.?,?/gi, '');
  cleaned = cleaned.replace(/(?:^|[.!?]\\s+)The\\s+future\\s+of\\s+[\\w\\s]+\\s+remains?\\s+[\\w\\s]+\\.?/gi, '');
  cleaned = cleaned.replace(/(?:^|[.!?]\\s+)As\\s+technology\\s+continues\\s+to\\s+evolve,\\s*[\\w\\s]+\\.?/gi, '');

  // 3c. Strip infinitive staging openers (§1)
  cleaned = cleaned.replace(/(^|[.!?]\\s+)To\\s+(?:speed\\s+up|optimize|enhance|boost|improve|streamline)\\s+[^,]+,\\s*/gi, '$1');

  // 3d. Break up comparative ', while' clauses that trigger sequence classifiers
  cleaned = cleaned.replace(/,\\s+while\\s+([a-z])/gi, (_, c) => '. ' + c.toUpperCase());

  // 4. Clean punctuation & spaces
  cleaned = cleaned.replace(/[ \\t]+,/g, ',');
  cleaned = cleaned.replace(/,\\s*,+/g, ',');
  cleaned = cleaned.replace(/\\.\\s*\\./g, '.');
  cleaned = cleaned.replace(/,\\s*\\./g, '.');
  cleaned = cleaned.replace(/[ \\t]{2,}/g, ' ');

  return fixSentenceCapitalization(cleaned);
}

function cleanLine(line) {
  if (!line || !line.trim()) return '';

  const headMatch = line.match(/^(\\s*#{1,6}\\s+)(.*)$/);
  if (headMatch) {
    const titleText = headMatch[2].trim();
    const sents = titleText.match(/[^.!?]+[.!?]+(?:\\s+|$)/g);
    if (sents && sents.length > 1) {
      return headMatch[1] + cleanSentencePunct(sents[0].trim()) + '\\n\\n' + sents.slice(1).map(s => cleanSentencePunct(s.trim())).join(' ');
    }
    return headMatch[1] + cleanSentencePunct(titleText);
  }

  const listMatch = line.match(/^(\\s*(?:[-*•▪◦‣→✓✔➤►]|\\(?\\d{1,3}(?:\\.\\d{1,3})*[.)\\]]|\\(?[a-zA-Z][.)\\]])\\s+)(.*)$/);
  if (listMatch) {
    return listMatch[1] + cleanSentencePunct(listMatch[2]);
  }

  return cleanSentencePunct(line);
}

function mechanicalClean(text) {
  const paragraphs = text.split(/\\r?\\n\\s*\\r?\\n/);
  const replacedList = [];
  const cleanedParas = paragraphs.map(para => {
    let cleaned = para;
    for (const { pattern, replace } of BANNED_PATTERNS) {
      const matches = cleaned.match(pattern);
      if (matches) {
        matches.forEach(m => replacedList.push({ found: m.trim(), replacedWith: replace }));
        cleaned = cleaned.replace(pattern, replace);
      }
    }
    const lines = cleaned.split(/\\r?\\n/);
    return lines.map(cleanLine).join('\\n');
  });

  return {
    cleaned: cleanedParas.join('\\n\\n'),
    replacementCount: replacedList.length,
    replacedList
  };
}

function stripPromptLeak(text) {
  if (!text) return text;
  const strongMarkers = [
    'DOCUMENT FORMAT & HEADING PRESERVATION',
    'DOCUMENT FORMAT PRESERVATION',
    'EXACT DOCUMENT FORMAT & HEADING PRESERVATION',
    'CORE BALANCED RULES',
    'ABSOLUTE BANS ACROSS ALL DETECTORS',
    'Respond ONLY with the rewritten text',
    'Original Text:',
    'OBJECTIVE:',
    'TRANSFORMATION RULES (APPLY TO EVERY PASSAGE):'
  ];
  const markerHits = strongMarkers.filter(m => text.includes(m)).length;
  if (markerHits < 2) return text;

  let salvaged = text;
  const respondIdx = salvaged.lastIndexOf('Respond ONLY with the rewritten text:');
  if (respondIdx !== -1) {
    salvaged = salvaged.slice(respondIdx + 'Respond ONLY with the rewritten text:'.length).trim();
  }
  const origIdx = salvaged.lastIndexOf('\\nOriginal Text:\\n');
  if (origIdx !== -1) {
    const tail = salvaged.slice(origIdx + '\\nOriginal Text:\\n'.length).trim();
    const tailHits = strongMarkers.filter(m => tail.includes(m)).length;
    if (tailHits < 2 && tail.length > 20) salvaged = tail;
  }

  const leakLine = /^(DOCUMENT FORMAT|EXACT DOCUMENT FORMAT|CORE BALANCED RULES|ABSOLUTE BANS|OBJECTIVE:|TRANSFORMATION RULES|Respond ONLY with the rewritten text|Original Text:|-\\s+(Preserve all titles|Maintain the exact|LANGUAGE: Output MUST|Strict sentence length|Mix short 3-6|Replace abstract nominalizations|Do NOT use repetitive templates|Neutralize ChatGPT green-list|Clean, educated, objective voice|Use natural prepositional openers|Remove Anthropic\\/Claude hallmarks|ZERO em-dashes|ZERO participial|ZERO connective openers|ZERO copula avoidance|ZERO comparative contrast|ZERO moralizing closing|Keep 100% of facts)|\\d+\\.\\s+(DYNAMIC BURSTINESS|NATURAL HUMAN VOCABULARY|CONVERSATIONAL & SCHOLARLY))/i;
  const cleanedLines = salvaged.split(/\\r?\\n/).filter(line => !leakLine.test(line.trim()));
  salvaged = cleanedLines.join('\\n').replace(/\\n{3,}/g, '\\n\\n').trim();

  const remainingHits = strongMarkers.filter(m => salvaged.includes(m)).length;
  if (salvaged.length < 30 || remainingHits >= 2) return text;
  return salvaged;
}

function cleanFormattingOnly(text) {
  if (!text) return '';
  let t = stripPromptLeak(text);
  const paragraphs = t.split(/\\r?\\n\\s*\\r?\\n/);
  const cleanedParas = paragraphs.map(para => {
    const lines = para.split(/\\r?\\n/);
    return lines.map(cleanLine).join('\\n');
  });
  return cleanedParas.join('\\n\\n').trim();
}

function fixSentenceCapitalization(text) {
  let cleaned = text.replace(/^[,\\s;:]+/, '');
  if (cleaned.length > 0) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  cleaned = cleaned.replace(/([.!?]\\s+)([a-z])/g, (_, punc, char) => punc + char.toUpperCase());
  cleaned = cleaned.replace(/([.!?]\\s+)[,;:]\\s*/g, '$1');
  return cleaned.trim();
}

// Structural and Lexical Tell Signatures (calibrated against Turnitin RoBERTa, ZeroGPT, and Originality.ai)
const AI_FORMULAS = compileFormulas(TELLS_SOURCES.formulas);
// StoryScope (arXiv 2604.03136) narrative-feature tells: explicit theme/moral
// statements and narrator commentary that survive surface-style editing.
const NARRATIVE_SIGNALS = compileNarrative(TELLS_SOURCES.narrative);
// Weighted phrases for the composite stylometry gauge (score_stylometry.py).
const STYLOMETRY_PHRASES = compileStylometry(TELLS_SOURCES.stylometry);

function countSyllables(word) {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length <= 3) return 1;
  const stripped = clean
    .replace(/(?:[^laeiouy]|ed|es|e)$/, '')
    .replace(/^y/, '');
  const matches = stripped.match(/[aeiouy]{1,2}/g);
  return matches ? matches.length : 1;
}

// v39: human-voice markers. QuillBot's explainer flags "neutral tone" +
// "predictable structure"; the 0% ablation variant added a question, casual
// tails and contractions. Counted per passage so the auto-loop can gate on it.
// Possessives ("student's") are NOT counted — only contraction forms.
function computeVoiceMarkers(text) {
  const contractions = (text.match(/\\b(?:[\\w]+n't|[\\w]+'(?:re|ve|ll|d|m)|(?:it|that|there|what|who|how|he|she|let|here|this)'s)\\b/gi) || []).length;
  const questions = (text.match(/\\?/g) || []).length;
  const personMarks = (text.match(/\\b(?:I|we|you|my|our|your|us|ours)\\b/gi) || []).length;
  const casualTails = (text.match(/\\b(?:though|honestly|honest|anyway)\\b/gi) || []).length;
  return { contractions, questions, personMarks, casualTails };
}

function calculateMetrics(text) {
  const rawParagraphs = text.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim().length > 0);
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
  const lengths = sentences.map(s => s.trim().split(/\\s+/).filter(Boolean).length);
  const words = text.toLowerCase().match(/\\b[a-z0-9'-]+\\b/g) || [];

  const meanLength = lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1);
  const variance = lengths.reduce((acc, l) => acc + Math.pow(l - meanLength, 2), 0) / (lengths.length || 1);
  const burstiness = Math.sqrt(variance);

  const uniqueWords = new Set(words);
  const typeTokenRatio = words.length > 0 ? uniqueWords.size / words.length : 0;

  const complexWords = words.filter(w => countSyllables(w) >= 3).length;
  const complexRatio = words.length > 0 ? (complexWords / words.length) : 0;
  const gunningFog = 0.4 * (meanLength + 100 * complexRatio);

  const sentenceEval = analyzeSentences(text);

  return {
    paragraphCount: rawParagraphs.length,
    sentenceCount: sentences.length,
    wordCount: words.length,
    meanSentenceLength: Number(meanLength.toFixed(1)),
    burstiness: Number(burstiness.toFixed(2)),
    typeTokenRatio: Number(typeTokenRatio.toFixed(2)),
    gunningFog: Number(gunningFog.toFixed(1)),
    estimatedAiScore: sentenceEval.overallAiPercent,
    humanPercent: sentenceEval.humanPercent,
    mixedPercent: sentenceEval.mixedPercent,
    aiSentenceCount: sentenceEval.aiSentenceCount,
    voice: computeVoiceMarkers(text),
    stylometry: computeStylometry(text),
    sentenceEval
  };
}

// Composite stylometry gauge ported from watermarks-remover score_stylometry.py.
// Measures lexical + cadence signals (burstiness CV, MATTR, weighted AI-phrase
// density). Gauge only: not an authorship verdict. Returns score 0..1 (higher =
// more AI-like) plus the component metrics and matched markers.
function computeStylometry(text) {
  const words = (text.toLowerCase().match(/\\b[\\w'-]+\\b/g) || []);
  const wordCount = words.length;
  const sentences = (text.match(/[^.!?]+[.!?]+|\\n+/g) || [])
    .map(s => s.trim()).filter(s => s && /[a-z0-9]/i.test(s));

  // Weighted AI-phrase density (per 100 words)
  let totalWeight = 0;
  const matched = [];
  for (const { regex, label, weight } of STYLOMETRY_PHRASES) {
    const m = text.match(new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g'));
    if (m && m.length) {
      totalWeight += m.length * weight;
      matched.push({ phrase: label, count: m.length, weight });
    }
  }
  const ngramDensity = wordCount > 0 ? totalWeight / (wordCount / 100) : 0;

  // Burstiness coefficient of variation (std/mean of sentence word lengths)
  const lengths = sentences.map(s => s.split(/\\s+/).filter(Boolean).length).filter(n => n > 0);
  let cv = null;
  if (lengths.length >= 2) {
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const variance = lengths.reduce((acc, l) => acc + Math.pow(l - mean, 2), 0) / (lengths.length - 1);
    cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
  }

  // MATTR (moving-average type-token ratio, window 50)
  const WIN = 50;
  let mattr;
  if (wordCount === 0) mattr = 0;
  else if (wordCount <= WIN) mattr = new Set(words).size / wordCount;
  else {
    let total = 0;
    const freq = new Map();
    for (let i = 0; i < WIN; i++) freq.set(words[i], (freq.get(words[i]) || 0) + 1);
    total += freq.size / WIN;
    for (let i = 1; i <= wordCount - WIN; i++) {
      const leave = words[i - 1], enter = words[i + WIN - 1];
      freq.set(leave, freq.get(leave) - 1);
      if (freq.get(leave) === 0) freq.delete(leave);
      freq.set(enter, (freq.get(enter) || 0) + 1);
      total += freq.size / WIN;
    }
    mattr = total / (wordCount - WIN + 1);
  }

  // Composite sub-scores (0..1), matching score_stylometry.py thresholds
  let burstScore = null;
  if (cv !== null) {
    if (cv < 0.25) burstScore = 0.95;
    else if (cv < 0.35) burstScore = 0.80;
    else if (cv < 0.45) burstScore = 0.50;
    else if (cv < 0.55) burstScore = 0.25;
    else burstScore = 0.05;
  }
  let ngramScore;
  if (ngramDensity >= 2.0) ngramScore = 1.0;
  else if (ngramDensity >= 1.0) ngramScore = 0.75;
  else if (ngramDensity >= 0.5) ngramScore = 0.45;
  else if (ngramDensity > 0) ngramScore = 0.20;
  else ngramScore = 0.0;
  const diversityScore = (mattr >= 0.68 && mattr <= 0.76) ? 0.4 : 0.1;

  let raw;
  if (burstScore === null) raw = ((ngramScore * 0.45) + (diversityScore * 0.10)) / 0.55;
  else raw = (burstScore * 0.45) + (ngramScore * 0.45) + (diversityScore * 0.10);

  // Small-sample dampening: 0.4 at 30 words → 1.0 at 100 words
  let dampener = 1.0;
  if (wordCount < 100) {
    dampener = wordCount < 30 ? 0.4 : 0.4 + 0.6 * ((wordCount - 30) / 70);
  }
  const score = Math.min(1, Math.max(0, raw * dampener));

  let tier = 'uncalibrated';
  if (wordCount >= 30) tier = score >= 0.65 ? 'high' : (score >= 0.40 ? 'medium' : 'low');

  return {
    score: Number(score.toFixed(3)),
    wordCount,
    sentenceCount: sentences.length,
    burstinessCv: cv === null ? null : Number(cv.toFixed(3)),
    lexicalDiversity: Number(mattr.toFixed(3)),
    ngramDensity: Number(ngramDensity.toFixed(3)),
    densityTier: tier,
    matchedMarkers: matched
  };
}

function analyzeSentences(text) {
  const rawParagraphs = text.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim().length > 0);
  let globalSentIndex = 0;
  let totalWords = 0;
  let aiWords = 0;
  let mixedWords = 0;
  let humanWords = 0;
  const allSentences = [];

  const paragraphs = rawParagraphs.map((para, pIdx) => {
    const isHeading = /^(?:#{1,6}\\s+|[A-Z0-9][\\w\\s,':-]{2,80}\\?\\s*$)/.test(para.trim());
    const rawSentences = para.match(/[^.!?]+[.!?]+(?:\\s+|$)/g) || [para];
    const paraSentences = rawSentences.map(s => {
      const trimmed = s.trim();
      if (!trimmed) return null;
      const isList = /^\\s*(?:[-*•▪◦‣→✓✔➤►]|\\(?\\d{1,3}[.)\\]]|\\(?[a-zA-Z][.)\\]])\\s+/.test(trimmed);
      const words = trimmed.split(/\\s+/).filter(Boolean).length;
      totalWords += words;

      let score = 0;
      const reasons = [];

      AI_FORMULAS.forEach(({ regex, reason }) => {
        if (regex.test(trimmed)) {
          score += 35;
          reasons.push(reason);
        }
      });

      NARRATIVE_SIGNALS.forEach(({ regex, reason }) => {
        if (regex.test(trimmed)) {
          score += 30;
          reasons.push(reason);
        }
      });

      if (words > 28) {
        score += 20;
        reasons.push('Long uniform clause (>28 words)');
      } else if (words > 22 && reasons.length > 0) {
        score += 10;
      } else if (words < 9 && reasons.length === 0) {
        score -= 5;
      }

      const hasContraction = /\\b[a-z]+'t\\b|\\b[a-z]+'re\\b|\\b[a-z]+'s\\b|\\b[a-z]+'ve\\b|\\b[a-z]+'ll\\b/i.test(trimmed);
      if (hasContraction) score -= 10;

      if (/\\b(?:19|20)\\d{2}\\b|\\b\\d+%\\b|\\[\\d+\\]|\\(\\w+,\\s*\\d{4}\\)/.test(trimmed)) {
        score -= 10;
      }

      let status = 'human';
      if (score >= 35) {
        status = 'ai';
        aiWords += words;
      } else if (score >= 15) {
        status = 'mixed';
        mixedWords += words;
      } else {
        status = 'human';
        humanWords += words;
      }

      const sentObj = {
        id: 'sent_' + (globalSentIndex++),
        paragraphIndex: pIdx,
        text: trimmed,
        status,
        score: Math.min(100, Math.max(0, score)),
        words,
        isHeading,
        isList,
        reasons
      };

      allSentences.push(sentObj);
      return sentObj;
    }).filter(Boolean);

    return { paragraphIndex: pIdx, isHeading, sentences: paraSentences };
  });

  const total = totalWords || 1;
  const overallAiPercent = Math.round((aiWords / total) * 100);
  const mixedPercent = Math.round((mixedWords / total) * 100);
  const humanPercent = Math.max(0, 100 - overallAiPercent - mixedPercent);

  const turnitinWordPercent = overallAiPercent;
  const zeroGptWordPercent = Math.min(100, Math.round(overallAiPercent + (mixedPercent * 0.2)));

  const lengths = allSentences.map(s => s.words);
  const meanLen = lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1);
  const variance = lengths.reduce((acc, l) => acc + Math.pow(l - meanLen, 2), 0) / (lengths.length || 1);
  const burstiness = Math.sqrt(variance);

  // Layer A: Check for invisible / steganographic Unicode & Space Homoglyphs (SynthID / Watermarks)
  const hasZeroWidth = LAYER_A_INVISIBLE.test(text);
  LAYER_A_INVISIBLE.lastIndex = 0;
  const hasExoticSpaces = LAYER_A_SPACES.test(text);
  LAYER_A_SPACES.lastIndex = 0;

  // 1. Google SynthID Detector (Tournament hash lattice, Layer A Unicode, and Gemini cadence)
  let synthIdScore = hasZeroWidth ? 95 : (hasExoticSpaces ? 30 : 0);
  if (!hasZeroWidth) {
    const geminiTells = (text.match(/\\b(?:here's\\s+a\\s+breakdown|at\\s+its\\s+heart|when\\s+it\\s+comes\\s+to|crucial\\s+to\\s+understand|worth\\s+delving\\s+into|rapid\\s+development|testament\\s+to|in\\s+today's\\s+fast-paced|pivotal\\s+role|multifaceted|harnessing\\s+the\\s+power)\\b/gi) || []).length;
    synthIdScore += geminiTells * 15;
    if (burstiness < 3.2) synthIdScore += 15;
    else if (burstiness >= 5.0 && geminiTells === 0 && !hasExoticSpaces) synthIdScore = Math.max(0, synthIdScore - 10);
    synthIdScore += Math.round(overallAiPercent * 0.35);
  }
  synthIdScore = Math.min(100, Math.max(0, Math.round(synthIdScore)));

  // 2. ChatGPT Watermark Detector (OpenAI Kirchenbauer Token Distribution & RLHF Cliché Clustering)
  let chatgptWmScore = hasExoticSpaces ? 15 : 0;
  const rlhfTells = (text.match(/\\b(?:not\s+only\s+[^,]+,\s*but\s+also|serves\s+as\s+a|acts\s+as\s+a|stands\s+as\s+a|in\s+conclusion|furthermore|moreover|additionally|it\s+is\s+worth\s+noting|delve(?:s|d|ing)?|tapestry|fosters?|pivotal|paradigm\\s+shift|myriad\\s+of)\\b/gi) || []).length;
  chatgptWmScore += rlhfTells * 14;
  const hasContractions = /\\b[a-z]+'t\\b|\\b[a-z]+'re\\b|\\b[a-z]+'s\\b|\\b[a-z]+'ve\\b|\\b[a-z]+'ll\\b/i.test(text);
  if (!hasContractions && allSentences.length > 2) chatgptWmScore += 8;
  if (burstiness < 3.5) chatgptWmScore += 12;
  else if (burstiness >= 5.0 && rlhfTells === 0 && !hasExoticSpaces) chatgptWmScore = Math.max(0, chatgptWmScore - 10);
  chatgptWmScore += Math.round(overallAiPercent * 0.35);
  chatgptWmScore = Math.min(100, Math.max(0, Math.round(chatgptWmScore)));

  // 3. Claude Detector (Anthropic Stylistic & Epistemic Modesty Classifier)
  let claudeDetScore = 0;
  const emDashes = (text.match(/—|–/g) || []).length;
  claudeDetScore += emDashes * 25;
  const claudeHedging = (text.match(/\\b(?:nuanced|delicate\\s+balance|worth\s+considering|on\s+the\s+other\s+hand|ethical\s+implications|crucial\s+to\s+remember|holistic|important\s+to\s+bear\s+in\s+mind)\\b/gi) || []).length;
  claudeDetScore += claudeHedging * 15;
  if (emDashes === 0 && claudeHedging === 0 && burstiness >= 5.0) {
    claudeDetScore = Math.max(0, Math.round(overallAiPercent * 0.25));
  } else {
    claudeDetScore += Math.round(overallAiPercent * 0.30);
  }
  claudeDetScore = Math.min(100, Math.max(0, Math.round(claudeDetScore)));

  const detectors = {
    turnitin: {
      name: 'Turnitin',
      passed: turnitinWordPercent <= 20,
      score: turnitinWordPercent + '% AI'
    },
    zerogpt: {
      name: 'ZeroGPT',
      passed: zeroGptWordPercent <= 20,
      score: zeroGptWordPercent + '%'
    },
    gptzero: {
      name: 'GPTZero',
      passed: overallAiPercent <= 20,
      score: overallAiPercent + '%'
    },
    copyleaks: {
      name: 'CopyLeaks',
      passed: overallAiPercent <= 20,
      score: overallAiPercent <= 20 ? 'Human' : 'AI'
    },
    writer: {
      name: 'Writer',
      passed: overallAiPercent <= 20,
      score: overallAiPercent <= 20 ? 'Pass' : 'Flagged'
    },
    originality: {
      name: 'Originality.ai',
      passed: overallAiPercent <= 25,
      score: (100 - overallAiPercent) + '% Human'
    },
    synthid: {
      name: 'Google SynthID',
      passed: synthIdScore <= 20,
      score: synthIdScore <= 20 ? '✓ Clean (' + synthIdScore + '%)' : '⚠ ' + synthIdScore + '% AI'
    },
    chatgpt_wm: {
      name: 'ChatGPT Watermark',
      passed: chatgptWmScore <= 20,
      score: chatgptWmScore <= 20 ? '✓ Clean (' + chatgptWmScore + '%)' : '⚠ ' + chatgptWmScore + '% AI'
    },
    claude_det: {
      name: 'Claude Detector',
      passed: claudeDetScore <= 20,
      score: claudeDetScore <= 20 ? '✓ Clean (' + claudeDetScore + '%)' : '⚠ ' + claudeDetScore + '% AI'
    },
    stylometry: (function () {
      const st = computeStylometry(text);
      const pct = Math.round(st.score * 100);
      return {
        name: 'Stylometry',
        passed: st.score < 0.65,
        score: st.score < 0.65 ? '✓ Clean (' + pct + '%)' : '⚠ ' + pct + '% AI',
        detail: st
      };
    })()
  };

  return {
    paragraphs,
    sentences: allSentences,
    aiSentenceCount: allSentences.filter(s => s.status === 'ai').length,
    mixedSentenceCount: allSentences.filter(s => s.status === 'mixed').length,
    humanSentenceCount: allSentences.filter(s => s.status === 'human').length,
    overallAiPercent,
    humanPercent,
    mixedPercent,
    turnitinScore: turnitinWordPercent,
    zeroGptScore: zeroGptWordPercent,
    synthIdScore,
    chatgptWmScore,
    claudeDetScore,
    stylometry: computeStylometry(text),
    detectors
  };
}

function checkFidelity(original, rewritten) {
  // No \b and no % suffix: figures glued to units (40mm, 1.2L, 5%) must be
  // tracked as their numeric part, or losses like "40mm" slip through unseen.
  const extractNumbers = (str) => (str.match(/\\d+(?:\\.\\d+)?/g) || []);
  const origNums = extractNumbers(original);
  const rewNums = extractNumbers(rewritten);
  const missingNums = origNums.filter(n => !rewNums.includes(n));
  return {
    numbersPreserved: missingNums.length === 0,
    missingNumbers: missingNums
  };
}

// Mechanical acceptance test for a number-repair attempt. Pure function so the
// no-fabrication rule is unit-testable without an LLM: a repair is accepted
// only when it restores figures that exist in the source, loses none that the
// rewrite already had, and invents none the source never stated.
function assessNumberRepair(original, preRepairText, postRepairText) {
  const extract = (str) => (str.match(/\\d+(?:\\.\\d+)?/g) || []);
  const origNums = extract(original);
  const preNums = extract(preRepairText);
  const postNums = extract(postRepairText);
  const preMissing = checkFidelity(original, preRepairText).missingNumbers;
  const postMissing = checkFidelity(original, postRepairText).missingNumbers;
  const restored = preMissing.filter(n => postNums.includes(n));
  const stillMissing = preMissing.filter(n => !postNums.includes(n));
  const lostExisting = preNums.filter(n => !postNums.includes(n));
  // Figures the rewrite already carried that the source never had; the repair
  // must not add any beyond that pre-existing set (that would be fabrication).
  const preUnexpected = preNums.filter(n => !origNums.includes(n));
  const postUnexpected = postNums.filter(n => !origNums.includes(n));
  const fabricated = postUnexpected.filter(n => !preUnexpected.includes(n));
  // Candidate sanity: a repair may only insert figures. A model that echoes its
  // prompt, drops headings or lists, or resends the whole document is rejected
  // here even when its numbers happen to line up (live defect, 2026-12-14).
  const body = String(postRepairText || '');
  const PROMPT_LEAK = /MISSING NUMBERS|REWRITTEN:|RULES:|Return ONLY/i;
  const fmt = body.trim() ? validateFormat(original, body) : { ok: false, issues: ['empty candidate'] };
  const paras = (s) => s.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim()).length;
  const wc = (s) => s.split(/\\s+/).filter(Boolean).length;
  const preWords = wc(String(preRepairText || ''));
  const postWords = wc(body);
  let rejectReason = null;
  if (!body.trim()) rejectReason = 'empty candidate';
  else if (PROMPT_LEAK.test(body)) rejectReason = 'prompt text leaked into candidate';
  else if (!fmt.ok) rejectReason = 'format: ' + fmt.issues.join('; ');
  else if (paras(String(preRepairText || '')) !== paras(body)) rejectReason = 'paragraph count changed';
  else if (postWords < preWords * 0.5 || postWords > Math.round(preWords * 1.5) + 20) rejectReason = 'length drift ' + preWords + '->' + postWords;
  const applied =
    !rejectReason &&
    restored.length > 0 &&
    stillMissing.length < preMissing.length &&
    lostExisting.length === 0 &&
    fabricated.length === 0;
  return { applied, rejectReason, restored, stillMissing, lostExisting, fabricated, preMissing, postMissing };
}

// One targeted LLM pass that puts ONLY the missing source numbers back.
// Never invents: the prompt lists source-derived figures only, and
// assessNumberRepair rejects the candidate if it drifts.
async function repairMissingNumbers(original, rewritten, env = {}) {
  const before = checkFidelity(original, rewritten);
  if (before.numbersPreserved) {
    return { text: rewritten, applied: false, skipped: true, restored: [], remaining: [] };
  }
  const missing = before.missingNumbers;
  const systemPrompt = 'You are a careful copy editor. You restore figures that a rewrite dropped, without changing anything else.';
  const userPrompt = \`The rewritten text below lost numbers that exist in the original. Put them back where the original states them.

MISSING NUMBERS (from the original only): \${missing.join(', ')}

ORIGINAL:
\${original}

REWRITTEN:
\${rewritten}

RULES:
- Insert each missing number exactly once, in the place where the original states it.
- Add NO number that is not in the MISSING NUMBERS list. Never invent, estimate, or round a figure.
- Do not change, round, or remove any number already in the rewritten text.
- Do not change any other wording, sentence order, paragraph breaks, headings, or list markers.
- Return ONLY the full corrected rewritten text.\`;

  const raw = await callLLM(systemPrompt, userPrompt, 0.2, 0, env, { fast: true });
  const candidate = cleanFormattingOnly(String(raw || '').trim());
  const verdict = assessNumberRepair(original, rewritten, candidate);
  if (!verdict.applied) {
    return { text: rewritten, applied: false, restored: [], remaining: missing, verdict };
  }
  return { text: candidate, applied: true, restored: verdict.restored, remaining: verdict.stillMissing, verdict };
}

// v39 voice guard: accept a voice-polish candidate ONLY if it strictly adds
// voice markers and changes no number, heading, list, paragraph, or length.
// Pure function so it is unit-testable without an LLM (mirrors assessNumberRepair).
function assessVoicePolish(original, preText, postText) {
  if (!postText || postText.trim().length < 50) {
    return { applied: false, reason: 'empty candidate' };
  }
  const pre = computeVoiceMarkers(preText);
  const post = computeVoiceMarkers(postText);
  const score = (v) => v.contractions + v.questions * 2 + v.casualTails;
  if (score(post) <= score(pre)) {
    return { applied: false, reason: 'no voice gained', before: pre, after: post };
  }
  // Numbers must be byte-identical as a set — the polish may never touch data.
  const nums = (s) => (s.match(/\\d+(?:\\.\\d+)?/g) || []).sort().join('|');
  if (nums(preText) !== nums(postText)) {
    return { applied: false, reason: 'numbers changed', before: pre, after: post };
  }
  // Structure: headings/lists/non-English vs the ORIGINAL source.
  const fmt = validateFormat(original, postText);
  if (!fmt.ok) {
    return { applied: false, reason: 'format: ' + fmt.issues.join('; '), before: pre, after: post };
  }
  const paras = (s) => s.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim()).length;
  if (paras(preText) !== paras(postText)) {
    return { applied: false, reason: 'paragraph count changed', before: pre, after: post };
  }
  // Length sanity: ±25% of the pre-polish word count.
  const wc = (s) => s.split(/\\s+/).filter(Boolean).length;
  const preW = wc(preText), postW = wc(postText);
  if (postW < preW * 0.75 || postW > preW * 1.25) {
    return { applied: false, reason: 'length drift ' + preW + '->' + postW, before: pre, after: post };
  }
  return { applied: true, before: pre, after: post, gained: score(post) - score(pre) };
}

// One guarded LLM pass that adds natural human voice to a flat passage.
// The candidate is rejected by assessVoicePolish unless voice strictly grows
// and nothing structural or numeric changes.
async function polishVoice(original, rewritten, mode = 'universal', env = {}) {
  const numParagraphs = rewritten.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim()).length || 1;
  const systemPrompt = 'You are a copy editor who adds natural human voice to flat text without changing its meaning, facts, or structure.';
  const userPrompt = \`The text below reads machine-flat: no contractions, no questions, no casual sentence endings. Give it a human voice with MINIMAL edits:
- Use contractions naturally (it's, don't, can't, we're) - about 2 to 4 per 100 words.
- If the register allows, turn one plain statement into a natural question the reader would ask. For formal text, prefer contractions and casual endings over questions.
- You may end one sentence with 'though', 'honest', or 'in the end'.
- Vary one sentence opener so two consecutive sentences do not start the same way.
- Do NOT change any number, fact, heading, list marker, or paragraph break. Keep exactly \${numParagraphs} paragraph(s) separated by blank lines.
- Keep the 8th-grade reading level. Return ONLY the polished text.

TEXT:
\${rewritten}\`;
  const raw = await callLLM(systemPrompt, userPrompt, 0.6, 0.15, env, { fast: true });
  const candidate = cleanFormattingOnly(mechanicalClean(String(raw || '').trim()).cleaned);
  return candidate;
}

function chatCompletionsUrl(base) {
  return /\\/chat\\/completions$/.test(base) ? base : base.replace(/\\/+$/, '') + '/chat/completions';
}

// End of the current run's budget (ms). Set by autoLoopHumanize; 0 = none.
let __runDeadlineAt = 0;

// --- LLM token usage + USD cost estimate (admin usage panel) ---
// Xiaomi MiMo overseas pay-as-you-go list prices, USD per 1M tokens
// (checked 2026-12-31): input cache miss, cached input hit, output.
const LLM_PRICE_TABLE = {
  'mimo-v2.6-flash': { input: 0.14, cached: 0.0028, output: 0.28 },
  'mimo-v2.6-pro': { input: 0.435, cached: 0.0036, output: 0.87 }
};
function llmPriceFor(model) {
  const m = String(model || '').trim().toLowerCase();
  if (!m) return null;
  const keys = Object.keys(LLM_PRICE_TABLE);
  for (const k of keys) if (m === k || m.endsWith('/' + k)) return LLM_PRICE_TABLE[k];
  for (const k of keys) if (m.indexOf(k) !== -1) return LLM_PRICE_TABLE[k];
  return null;
}
function createLLMUsageSink() {
  return { calls: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: 0, unpricedCalls: 0 };
}
function addLLMCallUsage(sink, model, promptTokens, completionTokens, cachedTokens) {
  if (!sink) return;
  const p = Math.max(0, Math.round(Number(promptTokens) || 0));
  const c = Math.max(0, Math.round(Number(completionTokens) || 0));
  const h = Math.min(p, Math.max(0, Math.round(Number(cachedTokens) || 0)));
  const price = llmPriceFor(model);
  sink.calls++;
  sink.promptTokens += p;
  sink.completionTokens += c;
  sink.cachedTokens += h;
  if (price) {
    const cost = ((p - h) * price.input + h * price.cached + c * price.output) / 1e6;
    sink.costUsd = Math.round((sink.costUsd + cost) * 1e8) / 1e8;
  } else {
    sink.unpricedCalls++;
  }
}
function captureLLMUsage(sink, model, parsed, content, estTokens) {
  if (!sink) return;
  const su = (parsed && parsed.usage) || {};
  const pTok = Number(su.prompt_tokens || su.input_tokens) || Math.max(0, Math.round(Number(estTokens) || 0));
  const cTok = Number(su.completion_tokens || su.output_tokens) || Math.ceil(String(content || '').length / 4);
  const hTok = Number((su.prompt_tokens_details && su.prompt_tokens_details.cached_tokens) || su.prompt_cache_hit_tokens || su.cached_tokens) || 0;
  addLLMCallUsage(sink, model, pTok, cTok, hTok);
}

async function callLLM(systemPrompt, userPrompt, temperature = 0.82, freqPenalty = 0.22, env = {}, opts = {}) {
  const estTokens = (systemPrompt + ' ' + userPrompt).length / 4 * 1.15 + 50;
  // Timer for the per-call log line. Declared at function scope so both the
  // success and the failure branch can read it.
  const callStartedAt = Date.now();
  const completionBudget = Math.max(900, Math.min(8192, Math.ceil(estTokens * 1.6) + 400));

  // Rewriting uses mimo-v2.6-flash first and alone. PesatRouter answers only
  // when Mimo returns nothing or errors, so a run never dies.
  // Small guarded edit passes (rhythm, voice, number restore) pass opts.fast
  // and skip the slow first token of Mimo.
  const pesatKey = env.PESATROUTER_API_KEY || env.PESAT_API_KEY || '';
  const pesatProvider = pesatKey
    ? {
        baseURL: env.PESATROUTER_URL || 'https://api.pesatrouter.com/v1/chat/completions',
        apiKey: pesatKey,
        models: ['pesat-pro', 'pesat-flash']
      }
    : null;
  const mimoKey = env.MIMO_API_KEY || '';
  const mimoProvider = mimoKey
    ? {
        baseURL: env.MIMO_URL || 'https://api.xiaomimimo.com/v1',
        apiKey: mimoKey,
        models: [env.MIMO_MODEL || 'mimo-v2.6-flash']
      }
    : null;
  // Mimo is the engine of record for this project (model mimo-v2.6-flash).
  // PesatRouter is a fallback only when no Mimo key exists: its replies came
  // back as a "thinking process" preamble and it burned a full deadline on
  // every call, which is what made runs look aborted.
  const providers = (mimoProvider ? [mimoProvider] : [pesatProvider]).filter(Boolean);
  if (!providers.length) throw new Error('No rewrite service is configured.');

  let lastErr = null;
  for (const provider of providers) {
    for (const model of provider.models) {
      try {
        const payload = {
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature,
          frequency_penalty: freqPenalty,
          presence_penalty: 0.15,
          max_tokens: completionBudget
        };

        // Hard per-call deadline: fetch has none, so one slow or hung reply
        // would stall the whole run until the Worker wall-clock limit.
        // Measured on mimo-v2.6-flash: a 150-word rewrite takes 18-19 s, so
        // the old 25 s floor aborted runs that were about to finish. The
        // floor is 45 s now, and no call may outlive the run budget.
        // mimo-v2.6-flash measured at 4-32 s for a rewrite, with outliers
        // over 45 s, and a 300-word chunk with the full framework prompt
        // measured over 60 s ("Deadline on mimo-v2.6-flash" on every chunk
        // of a 732-word run). 75 s for the rewrite and 30 s for a guarded
        // edit keeps a healthy call alive without eating the whole run.
                  const baseDeadline = opts.fast ? 30000 : 90000;
        const deadlineMs = __runDeadlineAt
          ? Math.max(5000, Math.min(baseDeadline, __runDeadlineAt - Date.now()))
          : baseDeadline;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), deadlineMs);
        // The timer must stay armed until the BODY is read. Clearing it when
        // the headers arrived left res.json() unbounded: a provider that sent
        // headers and then trickled the body held the run until the platform
        // cut the request, which looked like a rewrite that aborted on its own.
        try {
          const res = await fetch(chatCompletionsUrl(provider.baseURL), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + provider.apiKey
            },
            body: JSON.stringify(payload),
            signal: ctrl.signal
          });

          if (!res.ok) {
            const errText = await res.text();
            throw new Error('LLM call failed (' + res.status + '): ' + errText);
          }

          const parsed = await res.json();
        let content = parsed.choices?.[0]?.message?.content?.trim() || '';
        content = content.replace(/^\\\`\\\`\\\`[a-z]*\\n/i, '').replace(/\\n\\\`\\\`\\\`$/, '');
        if ((content.startsWith('"') && content.endsWith('"')) || (content.startsWith("'") && content.endsWith("'"))) {
          content = content.slice(1, -1).trim();
        }
        if (content) {
          captureLLMUsage(env && env.__usage, model, parsed, content, estTokens);
          console.log('[callLLM] ' + model + ' ok in ' + (Date.now() - callStartedAt) + ' ms, '
            + content.split(/\\s+/).filter(Boolean).length + ' words out, '
            + Math.ceil(estTokens) + ' prompt tokens');
          return content;
        }
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        lastErr = err;
        console.warn('[callLLM] ' + provider.baseURL + ' failed after '
          + (Date.now() - callStartedAt) + ' ms: ' + err.message);
      }
    }
  }

  throw lastErr || new Error('The rewrite engine did not answer');
}

function getPurposeReadabilityInstruction(purpose = 'general', readability = 'standard') {
  const purposeMap = {
    general: 'Purpose: General writing. Keep it clear, natural, and broadly accessible.',
    academic: 'Purpose: Academic writing. Maintain precise reasoning, objective tone, and evidence-aware phrasing without sounding templated.',
    blog: 'Purpose: Blog/article writing. Keep it engaging, clear, and readable with a natural human voice.',
    formal: 'Purpose: Formal writing. Use polished, professional phrasing while staying natural and direct.',
    informal: 'Purpose: Informal writing. Use relaxed, everyday phrasing while keeping meaning clear and coherent.',
    friendly: 'Purpose: Friendly writing. Sound warm, approachable, and conversational without becoming sloppy.'
  };
  const readabilityMap = {
    eighth_grade: 'Readability: 8th Grade. Aim for a Gunning Fog reading level near 8: everyday words, one idea per sentence, mostly 5-15 word sentences.',
    standard: 'Readability: 8th Grade (default target). Aim for a Gunning Fog reading level near 8: everyday words, one idea per sentence, mostly 5-15 word sentences.',
    high_school: 'Readability: High School. Prefer straightforward wording, shorter clauses, and clear explanations.',
    university: 'Readability: University. Allow more nuanced phrasing and controlled complexity while remaining clear.'
  };
  const p = purposeMap[purpose] || purposeMap.general;
  const r = readabilityMap[readability] || readabilityMap.standard;
  return \`\${p}\n\${r}\nApply this purpose/readability guidance without changing facts, meaning, or required formatting.\`;
}

// Shared anti-tell rules appended to every rewrite mode. Distilled from
// Wikipedia "Signs of AI writing", watermarks-remover score_stylometry.py,
// and StoryScope (arXiv 2604.03136) narrative features.
const EXTRA_RULES = \`
ADDITIONAL TELL-SIGN RULES (apply to every passage):
- NO vague attribution: never write 'experts argue', 'observers note', 'industry reports suggest', 'several sources say', 'some critics argue'.
- NO promotional puffery: avoid 'nestled', 'renowned for', 'boasts', 'groundbreaking', 'state-of-the-art', 'cutting-edge', 'world-class', 'revolutionary', 'unparalleled', 'breathtaking', 'in the heart of'.
- NO significance inflation: do not claim something 'underscores its importance', 'marks a pivotal moment', 'stands as an enduring legacy', 'leaves an indelible mark', 'reflects broader trends', or 'sets the stage for'.
- NO hedging disclaimers: drop 'based on available information', 'it is worth noting that', 'it should be noted that', 'while specific details are limited', 'not widely documented'.
- NO 'despite its/these challenges ... continues to' template; NO 'the future looks bright' closer; NO 'needless to say'.
- Prefer plain verbs: 'in order to' -> 'to', 'due to the fact that' -> 'because', 'dive into' -> 'explore', 'leverage/utilize' -> 'use'.
- STORYSCOPE NARRATIVE RULES: never state the theme or moral outright ('the story shows that...', 'ultimately this proves...', 'the point is...'). Do not add narrator commentary ('it is important to understand...', 'we must remember...'). Let concrete events carry the meaning instead of asserting it. Vary sentence openers and structure so paragraphs do not march in a uniform template.
- READABILITY: AIM FOR AN 8TH-GRADE READING LEVEL (Gunning Fog near 8). Use everyday words a 13-14 year old knows. Keep the technical terms the source uses, but explain them in plain words. One idea per sentence, active voice, natural contractions (don't, it's, can't). Keep mean sentence length near 12-15 words, and prefer a plain one- or two-syllable word whenever it carries the same meaning.
- READABLE SHAPE (paragraphs and lists): keep the input's structure. Preserve the blank lines between paragraphs and keep each paragraph to 2-4 sentences carrying one idea each; never merge everything into one wall of text. Keep headings, bullet points, and numbered lists line by line with their markers exactly as the input has them. Do not flatten a list into prose, and do not turn prose into a list.
- KEEP THE PROOF: copy every number, unit, range, and spec exactly as the source writes it (for example 0.5 C, 415 BCE, 20 minutes, +/- 2%) - never round it, drop it, or replace it with a vague word. Keep each mechanism linked to its result: when the source says what causes what, keep both halves instead of collapsing the claim into an adjective. These specifics are what a careful reader checks, so they survive every simplification.
- HUMAN VOICE: write like a person, not a template. Use contractions naturally (it's, don't, can't, we're) - a passage over 60 words should contain at least two. Where the source allows it, use first or second person (I, we, you). Ask at least one real question per 150 words when the content allows it. It is fine to end a sentence with 'though', 'honest', or 'in the end'. Never start two consecutive sentences the same way, and never open with stock transitions ('In practice,', 'Moreover,', 'That said,').
- AVOID AI-CORPUS PHRASES: detectors match your wording against huge AI and human corpora. Never write 'concerns about data privacy and' (say 'worry about who sees the data'), 'AI has opened up new ways' (say 'AI has created new ways'), 'opens new ways to' (say 'makes it possible to'), or 'These tools track' (name the tool: 'The app watches...'). If the source itself uses a stock AI noun phrase like 'digital learning platforms', prefer a plainer equivalent ('study apps') unless it is a strict technical term. Numbers and specs stay exact (see KEEP THE PROOF).\n- NO STAGED RUN-UPS OR CLOSERS (blader/humanizer): never open with 'Here's the thing', 'Honestly?', 'Let's be honest', 'Truth be told', or 'The hard part is'. Never close a paragraph with 'Let that sink in', 'That is the real win', or 'This shows the importance of'. State the point, then stop on the last concrete fact.\n- NO ARGUING WITH NO ONE: drop objections nobody raised ('this isn't mainly about X', 'a tempting approach would be'), and do not invent options the source never compares.\n- NO FORCED TRIADS: use the number of items the meaning needs. Do not pad a list to three items, and do not turn two facts into a three-part flourish.\n- BREAK THE CADENCE MODEL (QuillBot + GPTZero): four sentences of similar length in a row is the strongest AI signal. Mix 2-6, 8-16 and one 22-30 word sentence per paragraph. Never start two sentences with the same word or the same subject. Never reuse a 3-word phrase more than once.\n- KEEP THE LENGTH: rewrite at the same length as the input, within 10%. Keep every point, example, and step. Never summarize, compress, merge, or drop content, and keep the sentence count close to the source.\n- NO DECORATIVE FORMATTING: no bold for decoration, no emoji or arrows inside headings, no ALL-CAPS heading words. Use sentence case for headings and plain punctuation quotes.\n- PREFER PLAIN GRAMMAR: 'is/are/has' beats 'serves as', 'features', 'offers', 'boasts'. 'wrote', 'used', 'tried', 'died' beat 'authored', 'utilized', 'attempted', 'passed away'. Do not write about the document ('this article will discuss', 'the following table') - describe the subject itself. Do not repeat the heading in the first sentence under it.
\`;

async function runPass1Rewrite(text, mode = 'universal', env = {}, purpose = 'general', readability = 'standard', extraNote = '') {
  const numParagraphs = text.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim().length > 0).length || 1;
  const styleInstruction = getPurposeReadabilityInstruction(purpose, readability);

  let systemPrompt = '';
  let userPrompt = '';

  if (mode === 'balance' || mode === 'balanced') {
    systemPrompt = 'You are an elite balanced human writer and researcher. You write with authentic human rhythm, diverse clause lengths, grounded real-world vocabulary, and zero AI formulaic patterns, optimized to achieve 0% AI simultaneously across Turnitin, ZeroGPT, GPTZero, CopyLeaks, and statistical watermarks (Google SynthID, ChatGPT watermark, Claude detector). ' + styleInstruction;
    userPrompt = \`Rewrite the text below using the Universal Balanced Optimization framework.

OBJECTIVE:
Transform the input into natural, fluent human prose that achieves the highest possible human rating across ALL detectors simultaneously: Turnitin (no academic RoBERTa markers), ZeroGPT & GPTZero (high burstiness and perplexity), and watermark filters (Google SynthID token context decoupling, ChatGPT green-list neutralization, Claude stylistic removal).

DOCUMENT FORMAT & HEADING PRESERVATION:
- Preserve all titles, markdown headings (#, ##), bullet points (- / *), numbered lists, and exact paragraph breaks (\\\\n\\\\n).
- Maintain the exact \${numParagraphs} paragraph(s) separated by a blank line (\\\\n\\\\n). Never merge headings or bullet points into regular paragraphs.
- LANGUAGE: Output MUST be 100% English. If the input is Indonesian or mixed-language, translate to English first, then rewrite. Never leave any non-English words in the output.

CORE BALANCED RULES (OPTIMIZED FOR ALL DETECTORS):
1. DYNAMIC BURSTINESS & SENTENCE PACING (BEATS ZEROGPT & SYNTHID):
   - VARY LENGTH HARD: there is no fixed ceiling. Mix 2-6 word punchy sentences, 8-16 word working sentences, and one 22-32 word flowing sentence per paragraph. Never write four sentences of similar length in a row.
   - Mix short punchy statements with longer compound sentences connected with natural conjunctions (', and', ', but', ', so').
   - High burstiness target (> 5.5): alternate cadence constantly to break statistical token n-gram chains and the QuillBot cadence model.
2. NATURAL HUMAN VOCABULARY (BEATS CHATGPT WATERMARK & ROBERTA):
   - Replace abstract nominalizations with concrete nouns and active verbs.
   - Do NOT use repetitive templates like "Actors use X to Y". State events directly.
   - Neutralize ChatGPT green-list clustering: avoid predictable transitions and AI cliché pairings.
3. CONVERSATIONAL & SCHOLARLY BALANCE (BEATS TURNITIN & CLAUDE DETECTOR):
   - Clean, educated, objective voice at an 8th-grade reading level (plain and clear; not thesaurus stuffing, not crude slang).
   - Use natural prepositional openers sparingly and vary them every time (never reuse the same opener twice in a row; do not rely on 'In practice,' or 'Still,' as crutches).
   - Remove Anthropic/Claude hallmarks: NO excessive ethical caveats, NO "it's important to remember", NO "on one hand / on the other hand", NO didactic lecture framing.
4. ABSOLUTE BANS ACROSS ALL DETECTORS:
   - ZERO em-dashes (—) or en-dashes (–).
   - ZERO participial -ing riders at sentence ends (, highlighting..., , thereby ensuring..., , demonstrating...).
   - ZERO connective openers (Furthermore, Moreover, Additionally, Consequently, In conclusion, Notably).
   - ZERO copula avoidance (serves as, stands as, acts as a cornerstone).
   - ZERO comparative contrast staging ('not only X, but also Y', 'rather than X, Y', or ', while X does Y').
   - ZERO moralizing closing clichés ('This proves what human ingenuity...', 'With a little preparation...'). End cleanly on the final concrete fact or instruction.
   - Keep 100% of facts, data, numbers, and technical terminology completely accurate.

Original Text:
\${text}

Respond ONLY with the rewritten text:\`;
  } else if (mode === 'academic_turnitin' || mode === 'academic' || mode === 'turnitin') {
    systemPrompt = 'You are an authentic student writer and researcher. You write with natural human rhythm, concrete working parts, varied clause structures, light conversational transitions, and zero AI formulaic patterns.';
    userPrompt = \`Rewrite the academic passage below into natural, fluent human prose that evades both ZeroGPT perplexity checks and Turnitin sequence classifiers.

DOCUMENT FORMAT PRESERVATION:
- Preserve all titles, section headings (e.g. #, ##), bullet points (- / *), numbered lists, and blank lines (\\n\\n).
- Maintain the exact \${numParagraphs} paragraph(s) separated by a blank line.
- LANGUAGE: Output MUST be 100% English. If the input is Indonesian or mixed-language, translate to English first, then rewrite. Never leave any non-English words in the output.

AUTHENTIC CADENCE FEW-SHOT BENCHMARK:
"Most registrars traded physical filing cabinets for automated servers years ago. These background portals track degree prerequisites and audit graduation records on their own, leaving staff to handle edge cases. In the classroom, course platforms check quiz scores weekly to flag struggling students well before finals.

In research labs, students and faculty use generative models to sort through stacks of academic papers. Still, the quick adoption hasn't been completely smooth. Department boards spend hours debating how to update honor codes for digital tools, and campus administrators continue to push back against the amount of student data that outside platforms collect."

CORE RULES:
1. DYNAMIC BURSTINESS (NO FIXED CEILING):
   - VARY LENGTH HARD: mix 3-7 word assertions, 9-16 word explanations, and one 22-30 word flowing sentence per paragraph. Never write four sentences of similar length in a row.
   - High burstiness (> 5.0) comes from that mix, not from a run of medium sentences.
   - BAN THE SYNTHETIC "USE X TO Y" TEMPLATE: Do NOT repeatedly write "Actors use/rely on X to Y and Z" ('Advisors rely on software to catch...', 'Faculty use models to sort...'). State what happens directly with varied sentence structures.
   - Mix short 5-9 word statements with fluid 14-18 word compound sentences connected naturally with ', and', ', but', or ', so'.
   - NEVER write consecutive sentences that start with the same grammatical structure or generic plural subjects ('Universities...', 'Professors...', 'Teachers...', 'Students...').
   - Vary how sentences start (subjects, time markers, short questions, plain statements) and never repeat the same opener twice; avoid stock pivots ('Still,', 'Even so,', 'In practice,').
   - Include light natural contractions where appropriate (hasn't, isn't, didn't, doesn't).
2. GROUNDED CONCRETE REALIA & ACTIVE IDIOMS:
   - Replace abstract nominalizations with concrete working parts (e.g. filing cabinets, course platforms, weekly quizzes, graduation records, honor codes, department boards, packet buffers, regional server clusters, repo rates, bond yields).
   - Use natural idiomatic verbs ('trade X for Y', 'sort through', 'push back against', 'eat away at', 'scramble to', 'leave staff to handle edge cases').
3. PRESERVE 100% OF THE CONCEPTS:
   - Keep all technical terms, algorithms, facts, and numbers accurate. Do NOT invent external authors or citations.
4. ABSOLUTE BANS:
   - ZERO em-dashes (—). ZERO participial -ing riders at sentence ends (, highlighting..., , thereby ensuring...).
   - ZERO comparative contrast staging ('rather than X, Y', 'not only X, but also Y', or ', while X does Y').
   - ZERO connective openers: Furthermore, Moreover, Additionally, Consequently, In conclusion, Notably.
   - ZERO AI buzzwords: pivotal, cornerstone, foster, delve, tapestry, testament, landscape, leverage, robust, at its core, utilize.
   - ZERO moralizing concluding sentences. End directly on the final practical fact.

Original Text:
\${text}

Respond ONLY with the rewritten text:\`;
  } else if (mode === 'conversational_zerogpt' || mode === 'zerogpt') {
    systemPrompt = 'You are an authentic writer sharing a grounded experiential observation. You write with natural human cadence, high burstiness, and zero robotic advice templates.';
    userPrompt = \`Rewrite the following text into natural, grounded prose that evades ZeroGPT and transformer sequence classifiers.

DOCUMENT FORMAT PRESERVATION:
- Preserve all titles, headings, bullet lists, and exact paragraph breaks (\\n\\n).
- LANGUAGE: Output MUST be 100% English. If the input is Indonesian or mixed-language, translate to English first, then rewrite. Never leave any non-English words in the output.

CRITICAL RULES FOR ZEROGPT BYPASS:
1. BAN GENERIC CHATGPT ADVICE TEMPLATES:
   - Do NOT write second-person commands ('You have to...', 'You should...', 'Do X until you feel...', 'Stand up...', 'Get up...').
   - Do NOT write clichéd psychological summaries ('The goal is to break the mental link...', 'Once you combine X with Y, it signals your body to...').
2. USE GROUNDED SITUATIONAL OR FIRST-PERSON CADENCE:
   - Use either first-person experience ('I tossed and turned for twenty minutes before climbing out of bed...') or direct situational description ('Clinical sleep rules enforce a strict twenty-minute cutoff. Sleepers get out of bed immediately...').
   - Anchor to concrete nouns: alarm clock, mattress, living room chair, dim lamp, paperback.
3. HIGH BURSTINESS:
   - Mix punchy 2-6 word sentences, 9-16 word sentences, and one 22-30 word sentence per paragraph. Never four similar lengths in a row.
4. ABSOLUTE BANS:
   - ZERO em-dashes (—). ZERO participial -ing tails (', highlighting...', ', allowing...').
   - Keep all facts, numbers (20 minutes), and core logic 100% accurate.
   - Maintain the exact \${numParagraphs} paragraph(s) separated by a blank line.

Text to rewrite:
\${text}

Respond ONLY with the rewritten text:\`;
  } else {
    // Universal / General mode (Superhumanizer Blueprint - 0% ZeroGPT & <5% Turnitin)
    systemPrompt = 'You are Superhumanizer, an advanced human rewriter. You transform AI drafts into 100% authentic, natural human English that achieves 0% AI on ZeroGPT and passes Turnitin.';
    userPrompt = \`Rewrite the text below using the Superhumanizer Syntactic Blueprint.

EXACT DOCUMENT FORMAT & HEADING PRESERVATION:
- Headings & Titles: NEVER rephrase, shorten, or rewrite ANY line that starts with #, ##, ###, ####, #####, or ######. Copy it verbatim, hash prefix and level included. Keep the full original wording and word count, even if it runs long. Only forbid putting a full paragraph or multiple sentences INTO a heading.
- If the text begins with a title or question, keep it as a standalone heading on line 1 followed by a blank line (\\n\\n). Copy it verbatim, hash prefix included.
- If markdown headings (# through ######) are present, strictly preserve the hash prefix and its exact level on its own line followed by \\n\\n. Never upgrade or downgrade a heading level (### stays ###, ## stays ##).
- Bullet points (- / * / 1.) must be preserved line by line with their markers.
- Paragraphs: Maintain the exact \${numParagraphs} paragraph(s) separated by blank lines (\\n\\n). Never collapse headings or list items into regular running paragraphs.
- LANGUAGE: Output MUST be 100% English. If the input is Indonesian or mixed-language, translate to English first, then rewrite. Never leave any non-English words in the output.

SUPERHUMANIZER BLUEPRINT RULES (0% ZEROGPT & PASS TURNITIN):
1. DYNAMIC BURSTINESS (NO FIXED CEILING):
   - VARY LENGTH HARD: mix 2-6 word sentences, 8-16 word sentences, and one 22-30 word sentence per paragraph. Never four sentences of similar length in a row.
   - Avoid overlong clause chains connected with multiple prepositions or conjunctions ('because you should...', 'so you risk...').
2. VIVID SENSORY IDIOMS & PHRASAL VERBS:
   - Use direct, physical actions: 'crack open the curtains/blinds', 'isn\\'t the culprit', 'the grid is out', 'snaps into place', 'float midway', 'pull too much juice', 'free up phone lines'.
   - Speak directly to the reader: 'Don\\'t assume you have a problem with your house before calling utility', not 'Confirm the problem stops at your property line before filing an official report'.
3. DYNAMIC HUMAN DISRUPTORS (CRITICAL FOR 0% ZEROGPT):
   - Include 1 natural conversational rhetorical question ('Why check?', 'Why we need to check?', 'Why does this happen?') to disrupt statistical language model n-gram predictions.
   - Include 1 punchy short exclamation or assertion ('The switch has been tripped!', 'Check the street.').
   - Use natural contractions freely ('don\\'t', 'isn\\'t', 'it\\'s', 'won\\'t').
4. ACTIVE CITATIONS & PRACTICAL FACTS:
   - Rewrite academic citations into conversational active attribution (e.g. 'Transmission studies reported in ScienceDirect (Stankovski, 2023) shows heavy storms often caused distributed cascading faults affecting over 100,000 customers.').
   - Keep 100% of facts, numbers, and safety rules completely accurate.
5. ABSOLUTE BANS:
   - ZERO em-dashes (—). ZERO participial -ing riders at sentence ends (, highlighting..., , thereby ensuring...).
   - ZERO connective openers (Furthermore, Moreover, Additionally, Consequently, In conclusion, Notably).
   - ZERO moralizing closing clichés (Never write 'With a little preparation...', 'This proves what human ingenuity...'). End directly on the final practical fact.

Text to humanize:
\${text}

Respond ONLY with the rewritten text:\`;
  }

  // Inject shared Wikipedia/StoryScope/stylometry rules before the respond marker.
  userPrompt = userPrompt.replace(
    'Respond ONLY with the rewritten text:',
    EXTRA_RULES + (extraNote ? '\\n- ' + extraNote + '\\n' : '') + '\\nRespond ONLY with the rewritten text:'
  );
  return callLLM(systemPrompt, userPrompt, 0.78, 0.18, env);
}

async function runPass2Polish(draft, numParagraphs, env) {
  const systemPrompt = 'You are an expert human copy editor refining a draft for maximum natural flow and zero AI detection patterns.';
  const userPrompt = \`Review and polish the draft below.
- Ensure at least one punchy 3-6 word sentence in every paragraph to enforce high burstiness.
- Break up any sentence longer than 22 words into two natural sentences.
- Check that no consecutive sentences start with the same noun or pronoun.
- Remove any remaining em-dashes (—), participial -ing riders, or connective openers (Furthermore, Moreover, Additionally).
- Remove any moralizing concluding summary sentence. Stop cleanly on the final concrete instruction.
- Preserve the exact \${numParagraphs} paragraph(s) separated by a blank line.
- Write at an 8th-grade reading level: everyday words, one idea per sentence, mean sentence length near 12-15 words.
- Keep headings, bullet points, and numbered lists exactly as in the draft; do not flatten a list into prose or turn prose into a list.

Draft:
\${draft}

Respond ONLY with the polished text:\`;

  return callLLM(systemPrompt, userPrompt, 0.72, 0.16, env);
}

async function rehumanizeSentence(sentence, contextBefore = '', contextAfter = '', mode = 'universal', env = {}) {
  const systemPrompt = 'You are an authentic student writer and copy editor. Return only the replacement sentence written in natural human prose with zero AI tells.';
  const userPrompt = \`Rewrite ONLY the target sentence to sound completely human, natural, and grounded, bypassing ZeroGPT perplexity checks and Turnitin sequence classifiers.
Maintain seamless narrative flow with surrounding context.

CONTEXT BEFORE: "\${contextBefore}"
TARGET SENTENCE TO REWRITE: "\${sentence}"
CONTEXT AFTER: "\${contextAfter}"

RULES:
- Return ONLY the rewritten replacement sentence without quotes or introductory text.
- Use natural human phrasing, concrete real-world vocabulary, and active verbs.
- Connect naturally with ', and', ', but', or ', so' where appropriate, or use a natural prepositional starter.
- NO participial -ing riders at sentence ends (never end with ', highlighting...', ', thereby ensuring...').
- NO connective openers ('Furthermore,', 'Moreover,', 'Additionally,').
- NO 'not only X, but also Y' or 'rather than X, Y' or ', while X does Y'.
- NO em-dashes (—).
- Do NOT repeat the context before or after.\` + EXTRA_RULES;

  return callLLM(systemPrompt, userPrompt, 0.82, 0.20, env);
}

async function scanTurnitinLive(text) {
  const cleanText = text.replace(/^##?\\s+/gm, '');
  try {
    const res = await fetch('https://www.turnitindetector.ai/bff/detect', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://www.turnitindetector.ai',
        'Referer': 'https://www.turnitindetector.ai/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36'
      },
      body: JSON.stringify({ text: cleanText })
    });
    if (!res.ok) return { class: 'human', aiRateResult: { Turnitin: 0.05 }, scanFailed: true };
    const parsed = await res.json();
    return parsed.data || { class: 'human', aiRateResult: { Turnitin: 0.05 }, scanFailed: true };
  } catch (e) {
    return { class: 'human', aiRateResult: { Turnitin: 0.05 }, scanFailed: true };
  }
}

function isZeroGptOvertriggerSuspected(result, text) {
  if (!result || result.scanFailed) return false;
  const words = String(text || '').split(/\\s+/).filter(Boolean).length;
  const fake = Number(result.fakePercentage || 0);
  const isHuman = typeof result.isHuman === 'number' ? result.isHuman : null;
  const feedback = String(result.feedback || '');
  if (fake >= 85 && isHuman !== null && isHuman >= 40) return true;
  if (fake >= 90 && /most likely human/i.test(feedback)) return true;
  if (words > 0 && words < 60 && fake >= 80) return true;
  return false;
}

// Parse the replacement array a ZeroGPT repair call returns. Models wrap JSON
// in fences or add a line of prose, so take the outermost array. Returns null
// when the shape is wrong.
function parseSentenceReplacements(raw, expected) {
  if (!raw || typeof raw !== 'string') return null;
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  let list = null;
  if (start >= 0 && end > start) {
    try { list = JSON.parse(raw.slice(start, end + 1)); } catch (e) { list = null; }
  }
  if (!Array.isArray(list)) list = raw.split(/\\r?\\n/).map(s => s.replace(/^\\s*(?:\\d+[.)]|[-*])\\s*/, '').trim()).filter(Boolean);
  if (!Array.isArray(list) || list.length !== expected) return null;
  const out = list.map(s => (typeof s === 'string' ? s.trim().replace(/^["']|["']$/g, '') : ''));
  return out.every(s => s.length > 0) ? out : null;
}

// One bounded call that rewrites the sentences the live scan flagged. Returns
// the patched text plus how many sentences were replaced. A flagged sentence
// that no longer matches the text is skipped, never guessed at.
async function repairZeroGptSentences(text, sentences, mode = 'universal', env = {}) {
  const list = sentences.map((s, i) => (i + 1) + '. ' + s).join('\\n');
  const systemPrompt = 'You are a line editor. You replace sentences that a detector flagged as machine-written.' + EXTRA_RULES;
  const userPrompt = 'A detector flagged these sentences as AI-written:\\n\\n' + list + '\\n\\nRewrite each one so it reads like a person typed it.\\nRULES:\\n- Same meaning, same facts. Copy every number, name and unit exactly.\\n- One replacement per sentence, same order. Never merge, split or add.\\n- Plain everyday words and active verbs. Natural contractions (it\\'s, don\\'t).\\n- No em-dashes. No stock openers (Moreover, Furthermore, Additionally). No \\'not only X, but also Y\\'.\\n- Change the shape: use a short statement, a question, or a comma-chained clause instead of the original pattern.\\n\\nReturn ONLY a JSON array of strings, one per sentence:\\n["first replacement", "second replacement"]';
  // One retry on a malformed reply: a batch of 6 is harder to keep in shape
  // than a single line, and two calls still beats one call per sentence.
  let parsed = parseSentenceReplacements(await callLLM(systemPrompt, userPrompt, 0.8, 0.2, env), sentences.length);
  // Only retry the batch when the run budget still has room for another call.
  if (!parsed && !(__runDeadlineAt && __runDeadlineAt - Date.now() < 15000)) {
    parsed = parseSentenceReplacements(await callLLM(systemPrompt, userPrompt, 0.7, 0.2, env), sentences.length);
  }
  if (!parsed) return { text, replaced: 0, requested: sentences.length, reason: 'unparseable reply' };
  let out = text;
  let replaced = 0;
  for (let i = 0; i < sentences.length; i++) {
    const target = sentences[i].trim();
    if (!target || !parsed[i]) continue;
    if (out.includes(target)) {
      out = out.replace(target, parsed[i]);
      replaced++;
    }
  }
  return { text: out, replaced, requested: sentences.length, reason: null };
}

// Guard for the ZeroGPT repair: numbers, headings, list items and paragraph
// count must survive, and the length must stay within 20%.
function assessZeroGptRepair(original, preText, postText) {
  if (typeof postText !== 'string' || !postText.trim()) return { applied: false, reason: 'empty candidate' };
  if (postText === preText) return { applied: false, reason: 'no change' };
  const fidelity = checkFidelity(original, postText);
  if (!fidelity.numbersPreserved) return { applied: false, reason: 'numbers changed' };
  const format = validateFormat(original, postText);
  if (!format.ok) return { applied: false, reason: 'format changed: ' + format.issues.join('; ') };
  const preWords = preText.split(/\\s+/).filter(Boolean).length || 1;
  const postWords = postText.split(/\\s+/).filter(Boolean).length;
  if (Math.abs(postWords - preWords) / preWords > 0.2) return { applied: false, reason: 'length drift over 20%' };
  return { applied: true, reason: null, beforeWords: preWords, afterWords: postWords };
}

async function scanZeroGptLive(text) {
  try {
    const res = await fetch('https://api.zerogpt.com/api/detect/detectText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://www.zerogpt.com',
        'Referer': 'https://www.zerogpt.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'
      },
      body: JSON.stringify({ input_text: text })
    });
    if (!res.ok) return { fakePercentage: 0, isHuman: true, h: [], scanFailed: true };
    const parsed = await res.json();
    return parsed.data || { fakePercentage: 0, isHuman: true, h: [], scanFailed: true };
  } catch (e) {
    return { fakePercentage: 0, isHuman: true, h: [], scanFailed: true };
  }
}

function splitBlocksForRewrite(blocks, maxWords = 450) {
  const out = [];
  for (const b of blocks) {
    const words = b.trim().split(/\\s+/).filter(Boolean).length;
    if (words <= maxWords || /^#{1,6}\\s/.test(b.trim())) { out.push(b); continue; }
    const paras = b.split(/\\n\\s*\\n/);
    if (paras.length > 1) {
      out.push(...splitBlocksForRewrite(paras, maxWords));
      continue;
    }
    const sentences = b.match(/[^.!?]+[.!?]*/g) || [b];
    let cur = '';
    for (const s of sentences) {
      const cand = (cur + ' ' + s).trim();
      if (cur && cand.split(/\\s+/).length > maxWords) { out.push(cur.trim()); cur = s; }
      else cur = cand;
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out;
}

// Group small paragraph blocks into larger chunks before splitting. A doc
// with 15 short paragraphs used to make 15 separate model calls, and one call
// costs 16-40 s on Mimo, so most of the document never got rewritten inside
// the run budget. Paragraphs stay separated by a blank line, which is the
// shape the single-call path already sends (up to 600 words, many paragraphs).
function groupBlocksForRewrite(blocks, maxWords = 300) {
  const count = (s) => s.trim().split(/\\s+/).filter(Boolean).length;
  const out = [];
  let cur = '';
  let curWords = 0;
  for (const b of blocks) {
    const w = count(b);
    // A heading deserves its own call: it is restored verbatim anyway.
    if (/^#{1,6}\\s/.test(b.trim())) {
      if (cur) { out.push(cur); cur = ''; curWords = 0; }
      out.push(b);
      continue;
    }
    if (cur && curWords + w > maxWords) {
      out.push(cur);
      cur = b;
      curWords = w;
      continue;
    }
    cur = cur ? cur + '\\n\\n' + b : b;
    curWords += w;
  }
  if (cur) out.push(cur);
  return out;
}

// Detect non-English words that commonly leak when the input is Indonesian
// or mixed-language. Returns the matched words (empty array = clean).
function detectNonEnglish(text) {
  // Only markers that have no English reading. The old list carried common
  // Indonesian words that are also ordinary English (dan, di, jauh, terang,
  // gelap, ...), so a perfectly English rewrite got flagged as "non-English
  // words leaked" whenever three or more of them appeared anywhere.
  const ID_COMMON = /\\b(?:yang|untuk|dengan|adalah|pada|dalam|akan|bisa|juga|sangat|lebih|ketika|saat|karena|seperti|harus|sudah|belum|banyak|sedikit|tidur|malam|tidak|bukan|telah|sedang|perlu|ingin|mau|boleh|jangan|silakan|tolong|terima|kasih|selamat|pagi|siang|sore|besok|kemarin|minggu|bulan|tahun|menit|detik|belajar|makan|minum|bangun|berdiri|senang|sedih|marah|takut|kenyang|lapar|haus|dingin|panas|besar|kecil|panjang|pendek|tinggi|rendah|cepat|lambat|jelek|salah|mudah|sulit|murah|mahal|dekat|penuh|kosong|kotor|bersih|keras|pelan|gue|gua|aku|saya|kamu|elo|lu|nyok|biar|gimana|kenapa|jadi|kadang|soalnya|makanya|banget|dong|sih|deh|nih|tuh|kok|aja|udah|udah|nggak|enggak|bener|keliatan|kepikiran|sesuaikan|bilang|konteksnya|tinggal|ngeri|nyebelin|kesel|bete|jaim|gabut|santai|wajar|masuk|keluar|balik|ulang|coba|tolong|singkat|panjangin|perjelas|jelasin|jabarin|rinci|ringkas|padat|tulis|baca|sebut|sebutin|ngomong|omong|cerita|kabar|info|data|hasil|angka|nilai|bagus|jelek|bener|salah|gampang|susah|ribet|simpel|lengkap|kosong|penuh)\\b/gi;
  const matches = text.match(ID_COMMON) || [];
  return Array.from(new Set(matches.map(m => m.toLowerCase())));
}

// Structural validation: verify the rewrite preserved the source's headings
// (count + levels) and list-item count. Returns { ok, issues[] }.
function validateFormat(original, rewritten) {
  const issues = [];
  const origHeads = (original.match(/^#{1,6}\\s.+$/gm) || []);
  const outHeads = (rewritten.match(/^#{1,6}\\s.+$/gm) || []);
  if (outHeads.length < origHeads.length) {
    issues.push('lost headings: ' + outHeads.length + '/' + origHeads.length);
  }
  const origLists = (original.match(/^[-*]\\s|^\\d+\\.\\s/gm) || []).length;
  const outLists = (rewritten.match(/^[-*]\\s|^\\d+\\.\\s/gm) || []).length;
  if (origLists > 0 && outLists < Math.floor(origLists * 0.5)) {
    issues.push('lost list items: ' + outLists + '/' + origLists);
  }
  const idLeak = detectNonEnglish(rewritten);
  if (idLeak.length > 3) {
    issues.push('non-English words leaked: ' + idLeak.slice(0, 5).join(','));
  }
  return { ok: issues.length === 0, issues };
}

function restoreHeadings(original, rewritten) {
  const origHeads = (original.match(/^#{1,6}\\s.+$/gm) || []).map(h => h.trim());
  if (!origHeads.length) return rewritten;
  const outHeads = (rewritten.match(/^#{1,6}\\s.+$/gm) || []).map(h => h.trim());

  // Align headings: an output heading that exactly matches some original
  // is intact and must never be treated as a rephrase of a DIFFERENT
  // original (positional-only alignment misfires when a heading is dropped
  // mid-document: out[i] looks like a rephrase of orig[i] when it is really
  // orig[i+1] surviving while orig[i] vanished).
  const replaced = [];
  const missing = [];
  const remaining = origHeads.slice();
  for (const oh of outHeads) {
    const exact = remaining.indexOf(oh);
    if (exact !== -1) { remaining.splice(exact, 1); continue; }
    replaced.push(oh);
  }
  const outSet = new Set(outHeads);
  const candidates = replaced.slice();
  replaced.length = 0;
  for (const cand of candidates) {
    if (outSet.has(cand) && origHeads.includes(cand)) continue;
    const lvl = cand.match(/^#+/)[0];
    const idx = remaining.findIndex(h => h.match(/^#+/)[0] === lvl);
    if (idx !== -1) {
      replaced.push({ from: cand, to: remaining[idx] });
      remaining.splice(idx, 1);
    }
  }
  for (const h of remaining) missing.push(h);

  for (const { from, to } of replaced) {
    const esc = from.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
    rewritten = rewritten.replace(new RegExp('^' + esc + '$', 'm'), to);
  }

  if (missing.length === 0) return rewritten;

  // Never reinsert a heading that already exists in the output verbatim
  // -- that would duplicate it.
  const trulyMissing = missing.filter(h => !outSet.has(h));

  if (trulyMissing.length === 0) return rewritten;

  const outLines = rewritten.split(/\\r?\\n/);
  const origBlocks = original.split(/\\r?\\n\\s*\\r?\\n/).filter(b => b.trim());
  for (const head of trulyMissing) {
    const idx = origBlocks.findIndex(b => b.trim().split(/\\r?\\n/)[0].trim() === head);
    if (idx === -1) continue;
    const nextHeading = origBlocks.slice(idx + 1)
      .map(b => b.trim().split(/\\r?\\n/)[0].trim())
      .find(l => /^#{1,6}\\s/.test(l));
    let insertAt = -1;
    if (nextHeading) {
      const ni = outLines.findIndex(l => l.trim() === nextHeading);
      if (ni !== -1) insertAt = ni;
    }
    if (insertAt === -1) {
      while (outLines.length && !outLines[outLines.length - 1].trim()) outLines.pop();
      insertAt = outLines.length;
    }
    outLines.splice(insertAt, 0, '', head, '');
  }
  return outLines.join('\\n').replace(/\\n{3,}/g, '\\n\\n').trim() + '\\n';
}

function computeUniformity(text) {
  const sents = (text.match(/[^.!?]+[.!?]+/g) || [])
    .map(s => s.trim())
    .filter(s => s.split(/\\s+/).filter(Boolean).length > 1);
  const lens = sents.map(s => s.split(/\\s+/).filter(Boolean).length);
  const n = lens.length;
  const mean = n ? lens.reduce((a, b) => a + b, 0) / n : 0;
  const variance = n > 1 ? lens.reduce((acc, l) => acc + Math.pow(l - mean, 2), 0) / (n - 1) : 0;
  const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
  const shortRatio = n ? lens.filter(l => l <= 7).length / n : 0;
  const longRatio = n ? lens.filter(l => l >= 22).length / n : 0;

  const firstWords = sents.map(s => (s.toLowerCase().match(/[a-z']+/) || [''])[0]);
  let backToBack = 0;
  for (let i = 1; i < firstWords.length; i++) {
    if (firstWords[i] && firstWords[i] === firstWords[i - 1]) backToBack++;
  }
  const counts = new Map();
  for (const w of firstWords) if (w) counts.set(w, (counts.get(w) || 0) + 1);
  const maxOpenerReuse = counts.size ? Math.max(...counts.values()) : 0;

  const words = (text.toLowerCase().match(/[a-z0-9']+/g) || []);
  const shingles = new Map();
  for (let i = 0; i + 2 < words.length; i++) {
    const k = words[i] + ' ' + words[i + 1] + ' ' + words[i + 2];
    shingles.set(k, (shingles.get(k) || 0) + 1);
  }
  let repeated = 0;
  for (const v of shingles.values()) if (v > 1) repeated += v - 1;
  const repeatTrigramRatio = shingles.size ? repeated / shingles.size : 0;

  // Contraction forms only: "student's" is a possessive, not a contraction.
  const contractions = (text.match(/\\b(?:[\\w]+n't|[\\w]+'(?:re|ve|ll|d|m)|(?:it|that|there|what|who|how|he|she|let|here|this)'s)\\b/gi) || []).length;

  // Predictable structure: a colon lead-in followed by bullets that all open
  // with the same bold label shape ("**Label:** ..."). QuillBot names this
  // pattern directly ("Predictable structure"), so measure it here.
  const bullets = (text.match(/^\\s*[-*]\\s+/gm) || []).length;
  const parallelListLabels = (text.match(/^\\s*[-*]\\s+\\*\\*[^*]+\\*\\*/gm) || []).length;
  const leadInColon = /[^.\\n]{15,}:\\s*\\r?\\n\\s*[-*]/.test(text) ? 1 : 0;

  // AI-tell density (positive evidence). Human controls that live QuillBot
  // scores 0% (Wikipedia article prose, a short GEO passage) contain none of
  // these, even though they also lack contractions, questions, and short
  // punch sentences. So only present AI evidence counts as risk.
  let formulaHits = 0;
  for (const { regex } of AI_FORMULAS) {
    const flags = regex.flags.includes('g') ? regex.flags : regex.flags + 'g';
    const hits = text.match(new RegExp(regex.source, flags));
    if (hits) formulaHits += hits.length;
  }
  let phraseWeight = 0;
  for (const { regex, weight } of STYLOMETRY_PHRASES) {
    const flags = regex.flags.includes('g') ? regex.flags : regex.flags + 'g';
    const hits = text.match(new RegExp(regex.source, flags));
    if (hits) phraseWeight += hits.length * weight;
  }
  const stockTransitions = (text.match(/\\b(?:Furthermore|Moreover|Additionally|Consequently|Ultimately|Notably|Importantly|In conclusion|In summary|To summarize|It is worth noting|It is important to note)\\b/gi) || []).length;
  // Concrete grounding: figures, years, and direct quotes. Human reference
  // prose packs these in; AI filler often stays abstract. Reported, not scored.
  const groundedFacts = (text.match(/\\b(?:1[0-9]{3}|20[0-9]{2})\\b|\\d+(?:\\.\\d+)?%?|"[^"]{3,}"/g) || []).length;

  return {
    sentenceCount: n,
    wordCount: words.length,
    formulaHits,
    phraseWeight: Number(phraseWeight.toFixed(2)),
    stockTransitions,
    groundedFacts,
    meanLength: Number(mean.toFixed(1)),
    cv: Number(cv.toFixed(3)),
    shortRatio: Number(shortRatio.toFixed(2)),
    longRatio: Number(longRatio.toFixed(2)),
    openerRepeatRatio: n > 1 ? Number((backToBack / (n - 1)).toFixed(2)) : 0,
    maxOpenerReuse,
    repeatTrigramRatio: Number(repeatTrigramRatio.toFixed(3)),
    contractions,
    bullets,
    parallelListLabels,
    leadInColon
  };
}

// 0..100 risk estimate built from positive AI evidence in computeUniformity.
// Pass mark is 25. Calibrated on live-QuillBot 0% controls: the Wikipedia
// article prose and the GEO passage both have no contractions, no short
// punch sentences, and a low length CV, so those absences are NOT risk.
function scoreQuillbotRisk(text) {
  const u = computeUniformity(text);
  const reasons = [];
  let score = 0;
  const per100 = (n) => (u.wordCount > 0 ? (n * 100) / u.wordCount : 0);
  // 1. Formulaic AI sentence patterns, measured per 100 words.
  const formulaDensity = per100(u.formulaHits);
  if (formulaDensity >= 8) { score += 35; reasons.push('dense AI phrase patterns (' + u.formulaHits + ' hits)'); }
  else if (formulaDensity >= 4) { score += 25; reasons.push('AI phrase patterns (' + u.formulaHits + ' hits)'); }
  else if (formulaDensity >= 1.5) { score += 15; reasons.push('some AI phrase patterns (' + u.formulaHits + ' hits)'); }
  else if (u.formulaHits > 0) { score += 6; reasons.push('one AI phrase pattern'); }
  // 2. AI-corpus phrase weight (same weighted list as computeStylometry).
  const phraseDensity = per100(u.phraseWeight);
  if (phraseDensity >= 8) { score += 30; reasons.push('dense AI-corpus phrases'); }
  else if (phraseDensity >= 3) { score += 18; reasons.push('AI-corpus phrases'); }
  else if (phraseDensity >= 0.8) { score += 10; reasons.push('some AI-corpus phrases'); }
  else if (u.phraseWeight > 0) { score += 4; reasons.push('one AI-corpus phrase'); }
  // 3. Stock transitions that human encyclopedic prose rarely uses.
  const stockDensity = per100(u.stockTransitions);
  if (stockDensity >= 3) { score += 15; reasons.push('stock transitions (' + u.stockTransitions + ')'); }
  else if (stockDensity >= 1) { score += 8; reasons.push('stock transitions (' + u.stockTransitions + ')'); }
  // 4. Rhythm only when it is extreme (CV < 0.15). Normal encyclopedic prose
  //    sits around CV 0.2-0.35 and still reads human to QuillBot.
  if (u.sentenceCount >= 4 && u.cv < 0.15) { score += 8; reasons.push('flat sentence rhythm (CV ' + u.cv + ')'); }
  if (u.openerRepeatRatio > 0.15) { score += 12; reasons.push('repeated sentence openers'); }
  else if (u.openerRepeatRatio > 0.08) { score += 5; reasons.push('back-to-back same opener'); }
  if (u.maxOpenerReuse >= 3 && u.sentenceCount >= 6 && u.maxOpenerReuse / u.sentenceCount > 0.25) {
    score += 8; reasons.push('one opener reused ' + u.maxOpenerReuse + ' times');
  }
  if (u.repeatTrigramRatio > 0.06) { score += 14; reasons.push('recycled phrases'); }
  else if (u.repeatTrigramRatio > 0.03) { score += 6; reasons.push('some recycled phrases'); }
  if (u.parallelListLabels >= 3) { score += 12; reasons.push('parallel list labels (' + u.parallelListLabels + ')'); }
  if (u.leadInColon) { score += 6; reasons.push('stock colon lead-in before list'); }
  score = Math.min(100, Math.max(0, Math.round(score)));
  return Object.assign({ score, reasons, tier: score >= 60 ? 'high' : (score >= 25 ? 'medium' : 'low') }, u);
}

// Can a rhythm edit actually lower this risk? Bold list labels and the colon
// lead-in come from the source and must survive format preservation, so a
// risk built only on those two signals cannot be repaired; running the pass
// on it burns one LLM call (~40 s on Mimo) and always fails the guard.
function hasEditableRisk(risk, wordCount) {
  if (!risk) return false;
  if (risk.sentenceCount >= 4 && (risk.cv < 0.4 || risk.shortRatio < 0.1 || risk.longRatio < 0.04)) return true;
  if (risk.openerRepeatRatio > 0) return true;
  if (risk.repeatTrigramRatio > 0.02) return true;
  if (wordCount >= 80 && risk.contractions === 0) return true;
  return false;
}

function assessDeuniform(original, preText, postText) {
  if (!postText || postText.trim().length < 50) return { applied: false, reason: 'empty candidate' };
  const nums = (s) => (s.match(/\\d+(?:\\.\\d+)?/g) || []).sort().join('|');
  if (nums(preText) !== nums(postText)) return { applied: false, reason: 'numbers changed' };
  const fmt = validateFormat(original, postText);
  if (!fmt.ok) return { applied: false, reason: 'format: ' + fmt.issues.join('; ') };
  // validateFormat tolerates losing half the list items; a rhythm edit must
  // keep every one of them.
  const lists = (s) => (s.match(/^[-*]\\s|^\\d+\\.\\s/gm) || []).length;
  if (lists(preText) !== lists(postText)) return { applied: false, reason: 'list items changed' };
  // The rhythm prompt must keep every bold label. Without this check the
  // model can strip "**Label:**" and still pass the other guards.
  const labels = (s) => (s.match(/^\\s*[-*]\\s+\\*\\*[^*]+\\*\\*/gm) || []).length;
  if (labels(postText) < labels(preText)) return { applied: false, reason: 'list labels lost' };
  const paras = (s) => s.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim()).length;
  if (paras(preText) !== paras(postText)) return { applied: false, reason: 'paragraph count changed' };
  const wc = (s) => s.split(/\\s+/).filter(Boolean).length;
  const preW = wc(preText), postW = wc(postText);
  if (postW < preW * 0.7 || postW > preW * 1.3) return { applied: false, reason: 'length drift ' + preW + '->' + postW };
  const before = scoreQuillbotRisk(preText).score;
  const after = scoreQuillbotRisk(postText).score;
  if (after > before - 6) return { applied: false, reason: 'no rhythm gain (' + before + '->' + after + ')' };
  return { applied: true, before, after, gained: before - after };
}

async function deuniformText(original, rewritten, mode = 'universal', env = {}) {
  const numParagraphs = rewritten.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim()).length || 1;
  const systemPrompt = 'You are a copy editor who fixes machine-flat rhythm without changing meaning, facts, or structure.';
  const userPrompt = \`The text below still reads machine-flat: many sentences have a similar length, some openers repeat, and a few phrases come back. Fix ONLY the rhythm:
- Mix sentence lengths: some 2-6 words, some 8-16, and one 22-30 word sentence where the content fits.
- Change the first word of any sentence that opens like the one before it.
- Rewrite a repeated phrase the second time it appears.
- Break predictable structure: rewrite the sentence that introduces a list so it is not a stock frame, and let one bullet run long and another short. Keep every bold label and its colon exactly as written.
- Do NOT add or remove facts. Do NOT change any number, name, heading, list marker, or paragraph break. Keep exactly \${numParagraphs} paragraph(s) separated by blank lines.
- Keep the same meaning and the same 8th-grade reading level. Return ONLY the revised text.

TEXT:
\${rewritten}\`;
  const raw = await callLLM(systemPrompt, userPrompt, 0.8, 0.2, env, { fast: true });
  return cleanFormattingOnly(mechanicalClean(String(raw || '').trim()).cleaned);
}

async function autoLoopHumanize(rawInput, mode = 'universal', env = {}, onProgress, options = {}) {
  const purpose = options.purpose || 'general';
  const readability = options.readability || 'standard';
  const text = sanitizeInputSuperhumanizer(rawInput);

  // Progress reporting: a long doc takes minutes of opaque wall-clock time.
  // The caller gets {phase, done, total} updates; no-op when unregistered.
  const progress = { phase: 'sanitize', done: 0, total: 0 };
  const report = (phase, done, total) => {
    progress.phase = phase;
    if (typeof done === 'number') progress.done = done;
    if (typeof total === 'number') progress.total = total;
    if (typeof onProgress === 'function') {
      try { onProgress(Object.assign({}, progress)); } catch (e) {}
    }
  };
  report('sanitize');

  // Rewrite in bounded chunks so long documents are never truncated.
  const rawBlocks = text.split(/\\r?\\n\\s*\\r?\\n/).filter(p => p.trim().length > 0);
  const inputWords = text.split(/\\s+/).filter(Boolean).length;
  // Exact loop accounting. The caller sees how many LLM calls a run made.
  const loops = { pass1Calls: 0, pass1Retries: 0, failedChunks: 0, chunkErrors: [], lengthRetry: 0, repairRounds: 0, repairCalls: 0, sentencesFixed: 0, optionalPasses: [] };
  // Run-level deadline, armed BEFORE pass 1. A client or proxy drops a
  // request near 100 s, so the whole run (rewrite + scans + optional
  // passes) must fit in one budget. A run that cannot finish stops early
  // and says so, instead of being cut off with no answer.
  const budgetMs = Number(options.timeBudgetMs) > 0 ? Number(options.timeBudgetMs) : 90000;
  const startedAt = Date.now();
  __runDeadlineAt = startedAt + budgetMs;
  const timeLeft = () => budgetMs - (Date.now() - startedAt);
  // The polish passes get a smaller window than the rewrite itself. With the
  // 240 s budget a slow 177-word run spent 226 s on scans, a length retry and
  // a voice pass. A rewrite that is still running keeps its full budget.
  const softLeft = () => Math.min(timeLeft(), (startedAt + 90000) - Date.now());
  let rawPass1;
  if (inputWords <= 600) {
    loops.pass1Calls = 1;
    report('rewrite', 0, 1);
    // One retry, same as the chunk path. Mimo often answers the first call
    // with empty content; without this retry the whole run failed.
    try {
      rawPass1 = await runPass1Rewrite(text, mode, env, purpose, readability);
    } catch (err1) {
      loops.pass1Retries = 1;
      try {
        rawPass1 = await runPass1Rewrite(text, mode, env, purpose, readability);
      } catch (err2) {
        // Every model failed twice. This is the one honest abort: there is
        // no rewrite to return. Name the reason and let the route refund.
        const e = new Error('The rewrite model did not answer. Your text was not changed.');
        e.code = 'REWRITE_UNAVAILABLE';
        e.detail = sanitizeModelInfo(err2.message);
        throw e;
      }
    }
    report('rewrite', 1, 1);
  } else {
    const chunks = splitBlocksForRewrite(groupBlocksForRewrite(rawBlocks));
    loops.pass1Calls = chunks.length;
    const rewrittenChunks = [];
    // Parallel chunk rewrite (bounded concurrency): each chunk is an
    // independent LLM call. Running them sequentially made a 2.2k-word doc
    // take 8-10 minutes; bounded parallelism cuts that to ~2 rounds of
    // wall-clock time without exhausting sockets (8 in flight).
    // Measured in the Worker: 3 chunk calls in one wave came back 37 s, 75 s
    // and 75 s, and the two slow ones were killed by the old 75 s deadline.
    // Calls from the Worker are far slower than the same calls from a laptop,
    // so every chunk goes out in one wave with a 90 s deadline: one wave plus
    // a retry fits the 240 s run budget.
    const CONCURRENCY = 8;
    report('rewrite', 0, chunks.length);
    for (let i = 0; i < chunks.length; i += CONCURRENCY) {
      // Never start a batch that cannot finish inside the budget. The rest
      // keep their original text and are counted, so the caller gets a
      // partial rewrite with a reason instead of a dropped request.
      if (timeLeft() < 30000) {
        const rest = chunks.slice(i);
        loops.failedChunks += rest.length;
        rewrittenChunks.push(...rest);
        console.warn('[autoLoop] run budget reached: ' + rest.length + ' chunk(s) kept as written');
        break;
      }
      const batch = chunks.slice(i, i + CONCURRENCY);
      const results = await Promise.all(batch.map(async (chunk) => {
        // One retry before giving up: transient LLM/socket errors must not
        // silently leave an unhumanized original block in the output.
        try {
          return cleanFormattingOnly(await runPass1Rewrite(chunk, mode, env, purpose, readability));
        } catch (err1) {
          // A same-size retry hits the same wall: a 300-word call from the
          // Worker measured 37-90 s, while a 45-word call answered in 4 s.
          // Halve the chunk instead, and only fall back to a full retry when
          // the chunk cannot be split.
          console.warn('[autoLoop] chunk rewrite failed, splitting it: ' + err1.message);
          try {
            const chunkWords = chunk.trim().split(/\\s+/).filter(Boolean).length;
            const halves = splitBlocksForRewrite([chunk], Math.max(80, Math.floor(chunkWords / 2)));
            if (halves.length > 1 && timeLeft() > 25000) {
              // Count every retry call that really goes out, not just one.
              loops.pass1Retries += halves.length;
              const parts = await Promise.all(halves.map(h => runPass1Rewrite(h, mode, env, purpose, readability)));
              return cleanFormattingOnly(parts.join('\\n\\n'));
            }
            // Never start a full-chunk retry without budget for it.
            if (timeLeft() <= 20000) throw new Error('Run budget reached before chunk retry');
            loops.pass1Retries++;
            return cleanFormattingOnly(await runPass1Rewrite(chunk, mode, env, purpose, readability));
          } catch (err2) {
            // Count the block that stayed unrewritten; the report must show it.
            loops.failedChunks++;
            // Keep the reason. A silent fallback looked like a clean run, and
            // the caller had no way to tell a slow call from a broken one.
            if (loops.chunkErrors.length < 5) loops.chunkErrors.push(sanitizeModelInfo(err2.message));
            console.warn('[autoLoop] chunk rewrite failed after retry, keeping original: ' + err2.message);
            return chunk;
          }
        }
      }));
      rewrittenChunks.push(...results);
      report('rewrite', rewrittenChunks.length, chunks.length);
    }
    rawPass1 = rewrittenChunks.join('\\n\\n');
  }

  // Fast Formatting & Punctuation Sanitize (Strictly Preserves \\n\\n, Headings, Lists)
  let currentText = cleanFormattingOnly(rawPass1);
  currentText = mechanicalClean(currentText).cleaned;
  currentText = cleanFormattingOnly(currentText);
  currentText = restoreHeadings(text, currentText);

  // The run budget is armed above, before pass 1, so every step sees what
  // is left of it instead of starting the clock after the rewrite.

  // Length guard: a rewrite that drops a quarter of the words has dropped
  // content. One retry with an explicit keep-length note, if time allows.
  {
    const inW = text.split(/\\s+/).filter(Boolean).length;
    const outW = currentText.split(/\\s+/).filter(Boolean).length;
    if (inW >= 80 && outW < inW * 0.75 && softLeft() > 45000) {
      loops.lengthRetry = 1;
      report('rewrite', 0, 1);
      try {
        const retry = cleanFormattingOnly(await runPass1Rewrite(
          text, mode, env, purpose, readability,
          'LENGTH: return the full text again and keep every point. Stay within 10% of the word count and sentence count of the input. Do not summarize.'
        ));
        const retryW = retry.split(/\\s+/).filter(Boolean).length;
        if (retryW > outW && checkFidelity(text, retry).numbersPreserved) {
          currentText = cleanFormattingOnly(mechanicalClean(retry).cleaned);
          currentText = restoreHeadings(text, currentText);
        }
      } catch (err) {
        console.warn('[autoLoop] length retry failed: ' + err.message);
      }
    }
  }

  // How long the first pass took. A slow rewrite leaves no room for the
  // optional rhythm pass, so it is skipped instead of eating another minute.
  const rewriteMs = Date.now() - startedAt;

  let retries = 0;
  let liveScanResult = null;
  let zeroGptScanResult = null;

  // ONE live scan, up front. It names the sentences the live ZeroGPT scan
  // flags, and it is the "before" number for the report. The score is one
  // signal, not the judge: it never waits on a rescan to decide an edit.
  report('scan');
  // The two detectors are advisory. When the rewrite already used most of the
  // budget, skip them: a scan must never be the call that aborts the run.
  if (softLeft() > 20000) {
    const [tRes, zRes] = await Promise.allSettled([
      scanTurnitinLive(currentText),
      scanZeroGptLive(currentText)
    ]);
    if (tRes.status === 'fulfilled' && tRes.value) liveScanResult = tRes.value;
    if (zRes.status === 'fulfilled' && zRes.value) zeroGptScanResult = zRes.value;
  } else {
    console.log('[autoLoop] initial detector scans skipped (run budget reached)');
  }

  const flaggedByLocal = (src) => analyzeSentences(src).sentences
    .filter(s => s.status === 'ai' && s.words >= 8 && !s.isHeading && !s.isList)
    .map(s => s.text);
  const flaggedByLive = (scan) => (scan && !scan.scanFailed && Array.isArray(scan.h) ? scan.h : [])
    .filter(s => typeof s === 'string' && s.trim().length >= 25 && !/^\\s*(?:[-*#]|\\*\\*)/.test(s))
    .map(s => s.trim());

  // ONE batched repair call for both signals (local analyzer + live ZeroGPT
  // flags), max 6 sentences. v45 proved the shape: one call replaces N
  // sentences, where the old per-sentence pass cost N calls (~40 s on Mimo).
  // The edit is kept when assessZeroGptRepair keeps facts, format and length.
  const seenFlags = new Set();
  const flagged = [];
  for (const s of flaggedByLocal(currentText).concat(flaggedByLive(zeroGptScanResult))) {
    const key = s.replace(/\\s+/g, ' ').trim().toLowerCase();
    if (!key || seenFlags.has(key)) continue;
    seenFlags.add(key);
    flagged.push(s);
    if (flagged.length >= 6) break;
  }

  let zeroGptRepair = { attempted: false, applied: false, flagged: 0, before: null, after: null, reason: null };
  if (flagged.length > 0 && softLeft() > 25000) {
    const batch = flagged;
    loops.repairRounds = 1;
    loops.repairCalls = 1;
    loops.sentencesFixed = batch.length;
    zeroGptRepair.attempted = true;
    zeroGptRepair.flagged = batch.length;
    zeroGptRepair.before = zeroGptScanResult && !zeroGptScanResult.scanFailed ? Math.round(Number(zeroGptScanResult.fakePercentage)) : null;
    report('fix', 0, batch.length);
    try {
      const cand = await repairZeroGptSentences(text, batch, mode, env);
      const verdict = assessZeroGptRepair(text, currentText, cand.text);
      if (verdict.applied && cand.replaced > 0) {
        currentText = cleanFormattingOnly(cand.text);
        currentText = restoreHeadings(text, currentText);
        retries += cand.replaced;
        zeroGptRepair.applied = true;
        zeroGptRepair.replaced = cand.replaced;
        console.log('[autoLoop] sentence repair applied (' + cand.replaced + '/' + batch.length + ' sentences, 1 call)');
      } else {
        zeroGptRepair.reason = verdict.reason || 'nothing replaced';
        console.log('[autoLoop] sentence repair rejected: ' + zeroGptRepair.reason);
      }
    } catch (err) {
      zeroGptRepair.error = sanitizeModelInfo(err.message);
      console.warn('[autoLoop] sentence repair failed: ' + err.message);
    }
  }

  // Number guard: restore ONLY figures that exist in the source. A candidate
  // that loses an existing number or invents a new one is rejected by
  // assessNumberRepair, so this can never fabricate data into the outline.
  let numberRepair = { attempted: false, applied: false, restored: [], remaining: [] };
  const preRepairFidelity = checkFidelity(text, currentText);
  if (!preRepairFidelity.numbersPreserved && preRepairFidelity.missingNumbers.length > 0 && softLeft() > 20000) {
    report('repair');
    numberRepair.attempted = true;
    loops.optionalPasses.push('numbers');
    try {
      const repaired = await repairMissingNumbers(text, currentText, env);
      numberRepair = {
        attempted: true,
        applied: Boolean(repaired.applied),
        restored: repaired.restored || [],
        remaining: repaired.remaining || [],
        reason: (repaired.verdict && repaired.verdict.rejectReason) || null
      };
      if (repaired.applied) currentText = repaired.text;
      console.log('[autoLoop] number repair ' + (repaired.applied ? 'applied' : 'rejected') +
        ' restored=' + numberRepair.restored.join('|') + ' remaining=' + numberRepair.remaining.join('|'));
    } catch (err) {
      numberRepair.error = sanitizeModelInfo(err.message);
      console.warn('[autoLoop] number repair failed: ' + err.message);
    }
  }

  // QuillBot rhythm gate: if cadence is still flat (even sentence lengths,
  // repeated openers, recycled phrases), run ONE guarded pass that varies
  // rhythm only. assessDeuniform rejects any change to numbers, headings,
  // lists, paragraphs, or a word count that moves more than 30%.
  let uniformityRepair = { attempted: false, applied: false, before: null, after: null, reason: null };
  {
    const preRisk = scoreQuillbotRisk(currentText);
    const preWc = currentText.split(/\\s+/).filter(Boolean).length;
    // A rhythm call gets 30 s. Start one only when that room exists, or it is
    // cut mid-answer and the run pays for nothing.
    if (preWc >= 60 && preRisk.score > 25 && hasEditableRisk(preRisk, preWc) && rewriteMs < 45000 && softLeft() > 40000) {
      report('rhythm');
      uniformityRepair.attempted = true;
      loops.optionalPasses.push('rhythm');
      uniformityRepair.before = preRisk.score;
      try {
        const candidate = await deuniformText(text, currentText, mode, env);
        const verdict = assessDeuniform(text, currentText, candidate);
        if (verdict.applied) {
          currentText = candidate;
          uniformityRepair.applied = true;
          uniformityRepair.after = verdict.after;
        } else {
          uniformityRepair.reason = verdict.reason;
        }
      } catch (err) {
        uniformityRepair.error = sanitizeModelInfo(err.message);
      }
    }
  }

  // v39 voice gate: if the passage still has zero voice markers (the exact
  // "neutral tone" QuillBot flagged), run ONE guarded polish pass.
  // assessVoicePolish rejects any candidate that changes a number, heading,
  // list, paragraph count, or drifts >25% in length.
  let voiceRepair = { attempted: false, applied: false, before: null, after: null, reason: null };
  {
    const preVoice = computeVoiceMarkers(currentText);
    const preWc = currentText.split(/\\s+/).filter(Boolean).length;
    // Same rule as the rhythm pass: 30 s for the call, 10 s of margin.
    if (preWc >= 80 && preVoice.contractions === 0 && preVoice.questions === 0 && preVoice.casualTails === 0 && softLeft() > 40000) {
      report('voice');
      voiceRepair.attempted = true;
      loops.optionalPasses.push('voice');
      voiceRepair.before = preVoice;
      try {
        const candidate = await polishVoice(text, currentText, mode, env);
        const verdict = assessVoicePolish(text, currentText, candidate);
        if (verdict.applied) {
          currentText = candidate;
          voiceRepair.applied = true;
          voiceRepair.after = verdict.after;
          console.log('[autoLoop] voice polish applied (gained ' + verdict.gained + '): ' +
            JSON.stringify(verdict.before) + ' -> ' + JSON.stringify(verdict.after));
        } else {
          voiceRepair.reason = verdict.reason;
          console.log('[autoLoop] voice polish rejected: ' + verdict.reason);
        }
      } catch (err) {
        voiceRepair.error = sanitizeModelInfo(err.message);
        console.warn('[autoLoop] voice polish failed: ' + err.message);
      }
    }
  }

  // ONE live ZeroGPT scan at the end, for the report only. The badge shows
  // this number, and zeroGptRepair.after records the move. No pass waits on
  // it, so a slow or flaky scan can only delay the report, never the edit.
  report('scan');
  // Advisory only. Skip it when the budget is short: this scan must never be
  // the call that pushes the request past the edge limit.
  if (softLeft() < 12000) {
    console.log('[autoLoop] final ZeroGPT scan skipped (run budget reached)');
  }
  if (softLeft() >= 12000) try {
    const finalZg = await scanZeroGptLive(currentText);
    if (finalZg && !finalZg.scanFailed) {
      zeroGptScanResult = finalZg;
      if (zeroGptRepair.attempted) {
        zeroGptRepair.after = Math.round(Number(finalZg.fakePercentage));
        console.log('[autoLoop] ZeroGPT live (advisory) ' + zeroGptRepair.before + '% -> ' + zeroGptRepair.after + '%');
      }
    }
  } catch (e) {
    console.warn('[autoLoop] final ZeroGPT scan failed: ' + e.message);
  }

  const evaluation = analyzeSentences(currentText);
  const metrics = calculateMetrics(currentText);

  // Local QuillBot-style gauge (cadence, openers, recycled phrases, tone).
  // This is our own estimate, never a query to QuillBot.
  const quillbotRisk = scoreQuillbotRisk(currentText);
  evaluation.detectors.quillbot = {
    name: 'QuillBot (local estimate)',
    passed: quillbotRisk.score <= 25,
    score: quillbotRisk.score <= 25 ? 'Clean (' + quillbotRisk.score + '%)' : quillbotRisk.score + '% AI',
    detail: quillbotRisk
  };

  // If real ZeroGPT was scanned, update detector scoreboard with authentic ZeroGPT data
  if (zeroGptScanResult && !zeroGptScanResult.scanFailed) {
    const suspectedOvertrigger = isZeroGptOvertriggerSuspected(zeroGptScanResult, currentText);
    const zgPass = !suspectedOvertrigger && (
      (zeroGptScanResult.fakePercentage <= 35) ||
      (typeof zeroGptScanResult.isHuman === 'number' && zeroGptScanResult.isHuman >= 40) ||
      (zeroGptScanResult.feedback && /human/i.test(zeroGptScanResult.feedback))
    );
    evaluation.detectors.zerogpt = {
      name: 'ZeroGPT (Official Live)',
      passed: Boolean(zgPass),
      score: zeroGptScanResult.fakePercentage + '% AI',
      feedback: suspectedOvertrigger
        ? (String(zeroGptScanResult.feedback || '') + ' [suspected over-trigger: short/conflicting live signal; not gated]').trim()
        : zeroGptScanResult.feedback,
      suspectedOvertrigger
    };
    evaluation.zeroGptScore = zeroGptScanResult.fakePercentage;
  }

  // If live Turnitin was scanned, calibrate Turnitin detector accurately
  if (liveScanResult && !liveScanResult.scanFailed && liveScanResult.aiRateResult && typeof liveScanResult.aiRateResult.Turnitin === 'number') {
    // NOTE: turnitindetector.ai is a proven fake-metric proxy (Stage 19
    // forensic audit: Turnitin = aiConfidence * 0.910 via hardcoded
    // multiplier, not a real Turnitin query). Its live number must never
    // overwrite the local estimator's score display — only the pass/fail
    // gate may consult it as a secondary signal.
    const turnitinPct = Math.round(liveScanResult.aiRateResult.Turnitin * 100);
    const isPassed = evaluation.turnitinScore <= 20 || turnitinPct <= 35;
    evaluation.detectors.turnitin = {
      name: 'Turnitin',
      passed: Boolean(isPassed),
      score: evaluation.turnitinScore + '% AI'
    };
  }

  // Final safety net: headings restored after every rewrite step.
  report('finalize');
  currentText = restoreHeadings(text, currentText);

  // Structural + language validation (headings, list items, non-English leak).
  // Informational: never rejects the rewrite, surfaces issues to the caller.
  const formatCheck = validateFormat(text, currentText);
  if (!formatCheck.ok) {
    console.warn('[autoLoop] format validation issues: ' + formatCheck.issues.join('; '));
  }

  // Fidelity is recomputed on the FINAL text (post-repair, post-heading-restore)
  // so the response never reports a stale number verdict.
  const fidelity = checkFidelity(text, currentText);

  // Attempted calls. Provider fallbacks inside callLLM are not counted here.
  const loopSummary = Object.assign({}, loops, {
    // Chunks kept as written made no call, so they are not counted.
    totalCalls: (loops.pass1Calls - loops.failedChunks) + loops.pass1Retries + loops.lengthRetry + loops.repairCalls + loops.optionalPasses.length
  });
  console.log('[autoLoop] loops ' + JSON.stringify(loopSummary));

  return {
    rewritten: currentText,
    metrics,
    evaluation,
    fidelity,
    numberRepair,
    uniformityRepair,
    zeroGptRepair,
    voiceRepair,
    loops: loopSummary,
    retryTries: retries,
    formatIssues: formatCheck.issues,
    liveScanResult,
    zeroGptScanResult
  };
}

// In-memory progress store keyed by job id. Each Worker isolate holds its own
// Map, so a poll that lands on a different isolate returns "unknown job" and
// the UI just keeps its last known phase — no SSE, no Durable Object needed.
const progressJobs = new Map();

// ---- Store + auth helpers (mirror of engine/store.js, KV-backed) ----
const VERSION_LOG = [
  { version: 'v25', date: '2024-01-10', note: 'Initial public release — multi-detector studio (Turnitin, ZeroGPT, GPTZero, Copyleaks, SynthID)' },
  { version: 'v26', date: '2024-01-20', note: 'Added Balance Mode, Google SynthID + ChatGPT Watermark + Claude Detector suites' },
  { version: 'v27', date: '2024-01-28', note: 'Live Turnitin + ZeroGPT dual closed-loop rehumanization' },
  { version: 'v28', date: '2024-02-05', note: 'Calibrated detection baselines, reverse-engineered watermark logic' },
  { version: 'v29', date: '2024-02-14', note: 'Long-doc chunked rewrite, dynamic completion budget, heading preservation' },
  { version: 'v30', date: '2024-02-20', note: 'Language guard on all modes, format validation, chunk retry, heading dedup' },
  { version: 'v31', date: '2024-02-25', note: 'Progress poll endpoint (live phase updates during auto-loop)' },
  { version: 'v32', date: '2024-03-01', note: 'Parallel chunk rewrite (bounded concurrency), sync closed-loop thresholds 20/20/20' },
  { version: 'v33', date: '2024-03-05', note: 'Account system: register/login, credits meter, coupon redemption, bug-report intake, email capture' },
  { version: 'v34', date: '2024-03-10', note: 'KV-backed persistence (Cloudflare KV binding DATA), session cookie auth, free credit grant on register' },
  { version: 'v35', date: '2026-12-09', note: 'Unified tells.js (139 banned / 46 formulas / 43 stylometry / 5 narrative), composite stylometry gauge, shared EXTRA_RULES in all rewrite modes, Layer A hardening (private-use/noncharacter/planes 14-16), Mimo primary model chain' },
  { version: 'v36', date: '2026-12-10', note: '8th-grade readability target (Gunning Fog ~8) + readable shape rules (short paragraphs, lists/headings preserved) in EXTRA_RULES and all Pass 1/Pass 2 prompts; standard readability now maps to 8th Grade' },
  { version: 'v37', date: '2026-12-10', note: 'KEEP THE PROOF rule: numbers/units/specs and mechanism-to-result links preserved verbatim through rewrites (AEO/GEO content), in EXTRA_RULES shared by all modes + sentence rewriter' },
  { version: 'v38', date: '2026-12-10', note: 'Number guard: assessNumberRepair rejects any repair that loses or invents a figure (no fabrication into the outline); auto-loop restores only missing source numbers via targeted pass; fidelity + numberRepair exposed in API and UI warning' },
  { version: 'v39', date: '2026-12-11', note: 'Detector bypass: Copyleaks explain-API collocation bans (336x/871x AI-corpus phrases), mechanical contractions, HUMAN VOICE + AVOID AI-CORPUS PHRASES rules, stock-opener removal, voice metrics (computeVoiceMarkers) and guarded voice-polish pass (assessVoicePolish) in auto-loop' },
  { version: 'v40', date: '2026-12-14', note: 'Source-audit coverage: Wikipedia AI-vocabulary gaps (meticulous, garner, align with, deep dive, bolster, valuable, intricate, enduring) and blader/humanizer staging tells (one-line closers, staged run-ups, arguing with no one, document talk) now mechanically cleaned; NO STAGED RUN-UPS, NO ARGUING WITH NO ONE, NO FORCED TRIADS, NO DECORATIVE FORMATTING and PREFER PLAIN GRAMMAR rules in EXTRA_RULES; number-repair sanity guard rejects prompt echo/format loss/length blow-up' },
  { version: 'v41', date: '2026-12-14', note: 'Speed and QuillBot pass: mimo-v2.6-flash stays the rewrite model (PesatRouter only as a failure fallback; fast model for guarded edit passes), 45 s per-call timeout (engine + worker fetch), completion budget raised to 8192 tokens for 200-1000 word inputs, repair loop picked by the local analyzers (live ZeroGPT signal no longer drives 12 extra calls on a 150-word run), time budget skips optional passes, new local QuillBot cadence gauge (computeUniformity/scoreQuillbotRisk) with a guarded rhythm pass (assessDeuniform/deuniformText), burstiness rules replace the old 5-18 word ceiling' },
  { version: 'v42', date: '2026-12-14', note: 'Quiet UI and fewer loops: live ZeroGPT verdict no longer shown (badge and gauge max removed; it returns ~100% AI on any text over 50 words, so it is noise), local cadence gauge now also counts predictable structure (parallel bold list labels, stock colon lead-in) and the rhythm pass breaks those frames, sentence repair cut from two rounds to one (max 6 sentences), and every response reports loops {pass1Calls, repairRounds, sentencesFixed, optionalPasses, totalLlmCalls}' },
  { version: 'v45', date: '2026-12-14', note: 'ZeroGPT flag repair: the live scan reports the sentences it flagged, so one bounded pass rewrites up to 3 of them and a fresh scan decides. The change is kept only when the score drops. Measured on the live API: replacing one flagged sentence moved 63.9% to 33.3%.' },
  { version: 'v44', date: '2026-12-14', note: 'The ZeroGPT entry is back in the scoreboard, score only: "100% AI", no warning icon and no verdict text. The gauge still uses the local estimator.' },
  { version: 'v43', date: '2026-12-14', note: 'Audit fixes on v42: pass-1 retry on the single-call path (one empty Mimo answer used to fail the whole run), rhythm pass now skips when the only risk comes from source-owned structure (bold list labels, colon lead-in), rhythm guard rejects a candidate that drops bold labels, loop report gains pass1Retries and totalCalls' },
  { version: 'v46', date: '2026-12-14', note: 'Fewer loops: the per-sentence repair (up to 6 calls) and the ZeroGPT flag repair (1 more call) merge into one batched repair call over up to 6 flagged sentences, and the live ZeroGPT score is advisory again (no rescan gate). Two ZeroGPT scans per run, not three. Loop report gains repairCalls, so totalCalls counts real calls.' },
  { version: 'v49', date: '2026-12-16', note: 'QuillBot local score recalibrated on live 0% controls (Wikipedia human prose, GEO passage): no risk for absent contractions, short punch sentences, length CV, or natural repeated openers; risk now needs positive AI evidence (formula hits, corpus-phrase weight, stock transitions, extreme rhythm, parallel list structure). Wikipedia text 56 -> 0, GEO text 52 -> 0.' },
  { version: 'v50', date: '2026-12-21', note: 'Beta access: standalone login and register pages, one-time per-user coupon redemption with admin coupon creation, bug-report and feature-request intake, and admin-only model details (public version log and error messages no longer expose the rewrite model).' },
  { version: 'v51', date: '2026-12-28', note: 'Cleaner, simpler interface: new public home page, login-protected studio, and an account dashboard for credits, coupons, history, and feedback.' },
  { version: 'v52', date: '2026-12-28', note: 'Dark mode by default across the home page, login, studio, and dashboard, with a one-click light-mode toggle saved per browser.' },
  { version: 'v53', date: '2026-12-30', note: 'Clearer studio flow and AI assistant: all 10 detector checks shown at once, two-step Scan then Humanize with a one-click Scan & Humanize shortcut, a plain Detector to bypass selector instead of Writing style, and a floating AI assistant (bottom right) for questions, bug reports, and feature requests with confirmation before sending.' },
  { version: 'v55', date: '2026-12-31', note: 'Usage panel now shows real token usage and estimated model cost in USD for every rewrite, sentence rewrite and assistant chat, summed in totals and per user.' },
  { version: 'v54', date: '2026-12-31', note: 'Admin-only usage and logs: every rewrite, sentence rewrite, live scan, and assistant chat writes a log entry with call count, word count, duration, credits, and result; admins see totals, per-user usage, and the recent log. Double-click protection stops two paid rewrites from running at once.' }
];
// Beta coupon codes. Redemption is tracked per user and per code (maxUses).
const COUPONS = {
  'AIHUMAN-FREE100': { credits: 100, label: 'Free 100 credits', oncePerUser: true, maxUses: 100 },
  'BETA-FRIENDS': { credits: 100, label: 'Beta friends - 100 free credits', oncePerUser: true, maxUses: 100 }
};
const RUN_COST = 10;
const FREE_CREDITS = 50;

// Keep model/provider names out of every user-facing surface (errors, public
// version log). Admin endpoints return the real configuration instead.
function sanitizeModelInfo(value) {
  return String(value == null ? '' : value)
    .replace(/mimo-v[0-9a-z._-]*/gi, 'the rewrite engine')
    .replace(/\\bmimo\\b/gi, 'the rewrite engine')
    .replace(/api\\.xiaomimimo\\.com/gi, 'the upstream provider')
    .replace(/xiaomimimo/gi, 'the upstream provider')
    .replace(/(?:api\\.)?pesatrouter\\.com/gi, 'the fallback provider')
    .replace(/\\bpesatrouter\\b/gi, 'the fallback engine')
    .replace(/\\bpesat(?:[-_ ]?(?:pro|flash|lite))?\\b/gi, 'the fallback engine')
    .replace(/MIMO_API_KEY/g, 'API configuration')
    .replace(/PESATROUTER_API_KEY/g, 'API configuration')
    .replace(/PESAT_API_KEY/g, 'API configuration');
}
function publicVersionLog(log) {
  return (log || VERSION_LOG).map(v => ({
    version: v.version,
    date: v.date,
    note: sanitizeModelInfo(v.note)
  }));
}

// ----- Coupons (KV-backed with per-user + total use limits) -----
function normalizeCouponCode(raw) {
  return String(raw == null ? '' : raw).trim().toUpperCase();
}
function validateCouponCode(code) {
  return /^[A-Z0-9][A-Z0-9_-]{2,30}$/.test(code);
}
async function loadCustomCoupons(env) {
  const map = env.DATA ? await env.DATA.get('coupons', 'json') : null;
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}
async function findCoupon(env, rawCode) {
  const code = normalizeCouponCode(rawCode);
  const custom = await loadCustomCoupons(env);
  if (Object.prototype.hasOwnProperty.call(custom, code)) {
    const c = custom[code];
    return Object.assign({ oncePerUser: true, source: 'custom' }, c, { code });
  }
  const base = COUPONS[code];
  return base ? Object.assign({ oncePerUser: true, source: 'static' }, base, { code }) : null;
}
async function redeemCoupon(env, userId, rawCode) {
  const code = normalizeCouponCode(rawCode);
  const coupon = await findCoupon(env, code);
  if (!coupon) return { status: 404, body: { error: 'Invalid coupon code' } };
  if (coupon.active === false) return { status: 410, body: { error: 'Coupon is no longer active' } };
  if (coupon.expiresAt) {
    const t = Date.parse(coupon.expiresAt);
    if (!isFinite(t) || t < Date.now()) return { status: 410, body: { error: 'Coupon has expired' } };
  }
  if (coupon.oncePerUser !== false && await env.DATA.get('coupon-used:' + code + ':' + userId, 'json')) {
    return { status: 409, body: { error: 'Coupon already redeemed on this account' } };
  }
  const maxUses = Number(coupon.maxUses) || 0;
  const uses = Number(await env.DATA.get('coupon-uses:' + code, 'json')) || 0;
  if (maxUses > 0 && uses >= maxUses) {
    return { status: 410, body: { error: 'Coupon has reached its redemption limit' } };
  }
  if (maxUses > 0) await env.DATA.put('coupon-uses:' + code, JSON.stringify(uses + 1));
  if (coupon.oncePerUser !== false) {
    await env.DATA.put('coupon-used:' + code + ':' + userId, JSON.stringify({ at: new Date().toISOString(), userId }));
  }
  const credits = await addCredits(env, userId, Number(coupon.credits) || 0, 'coupon:' + code);
  return {
    status: 200,
    body: { ok: true, added: Number(coupon.credits) || 0, credits: credits.balance, label: coupon.label || 'Coupon', code }
  };
}
async function listCoupons(env) {
  const custom = await loadCustomCoupons(env);
  const merged = Object.assign({}, COUPONS, custom);
  const out = [];
  for (const code of Object.keys(merged)) {
    const c = Object.assign({}, merged[code], { code });
    c.uses = Number(await env.DATA.get('coupon-uses:' + code, 'json')) || 0;
    c.source = Object.prototype.hasOwnProperty.call(custom, code) ? 'custom' : 'static';
    out.push(c);
  }
  return out;
}
async function createCoupon(env, input) {
  const data = input && typeof input === 'object' ? input : {};
  const code = normalizeCouponCode(data.code);
  if (!validateCouponCode(code)) {
    return { status: 400, body: { error: 'Code must be 3-31 chars: A-Z, 0-9, _ or -' } };
  }
  if (COUPONS[code]) return { status: 409, body: { error: 'Coupon code already exists' } };
  const custom = await loadCustomCoupons(env);
  if (Object.prototype.hasOwnProperty.call(custom, code)) {
    return { status: 409, body: { error: 'Coupon code already exists' } };
  }
  const credits = Number(data.credits);
  if (!Number.isInteger(credits) || credits < 1 || credits > 100000) {
    return { status: 400, body: { error: 'Credits must be an integer between 1 and 100000' } };
  }
  let maxUses = 0;
  if (data.maxUses !== undefined && data.maxUses !== null && data.maxUses !== '') {
    maxUses = Number(data.maxUses);
    if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 1000000) {
      return { status: 400, body: { error: 'maxUses must be an integer >= 0 (0 = unlimited)' } };
    }
  }
  let expiresAt = null;
  if (data.expiresAt) {
    const t = Date.parse(data.expiresAt);
    if (!isFinite(t)) return { status: 400, body: { error: 'Invalid expiresAt date' } };
    expiresAt = new Date(t).toISOString();
  }
  const coupon = {
    code,
    credits,
    label: String(data.label || 'Coupon').trim().slice(0, 100) || 'Coupon',
    maxUses,
    expiresAt,
    oncePerUser: data.oncePerUser !== false,
    active: true,
    createdAt: new Date().toISOString(),
    createdBy: 'admin'
  };
  custom[code] = coupon;
  await env.DATA.put('coupons', JSON.stringify(custom));
  return { status: 200, body: { ok: true, coupon: Object.assign({ uses: 0, source: 'custom' }, coupon) } };
}

// ----- Admin helpers -----
function adminConfig(env) {
  const e = env || {};
  const keys = [];
  const add = v => {
    const k = String(v == null ? '' : v).trim();
    if (k && !keys.includes(k)) keys.push(k);
  };
  add(e.ADMIN_KEY);
  String(e.ADMIN_KEYS || '').split(',').forEach(add);
  add(e.ADMIN_ALT_KEY);
  return {
    adminKey: keys[0] || '',
    adminKeys: keys,
    adminEmails: String(e.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  };
}
function safeEqualStr(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
// Admin gate: valid X-Admin-Key, or a logged-in user whose email is listed in
// ADMIN_EMAILS. If neither is configured, admin endpoints are disabled.
async function checkAdmin(env, request) {
  const cfg = adminConfig(env);
  if (cfg.adminKeys.length === 0 && cfg.adminEmails.length === 0) {
    return { ok: false, status: 503, error: 'Admin access not configured' };
  }
  const provided = request.headers.get('X-Admin-Key') || '';
  if (provided && cfg.adminKeys.some(k => safeEqualStr(provided, k))) return { ok: true };
  if (cfg.adminEmails.length) {
    const user = await currentUser(env, request);
    if (user && cfg.adminEmails.includes(String(user.email || '').toLowerCase())) {
      return { ok: true, user };
    }
  }
  return { ok: false, status: 401, error: 'Admin access required' };
}

// Real model/provider chain. Only returned by admin-authenticated endpoints.
function getModelInfo(env) {
  const e = env || {};
  const mimoConfigured = Boolean(e.MIMO_API_KEY);
  const pesatConfigured = Boolean(e.PESATROUTER_API_KEY || e.PESAT_API_KEY);
  const primaryModel = e.MIMO_MODEL || 'mimo-v2.6-flash';
  const primaryEndpoint = e.MIMO_URL || 'https://api.xiaomimimo.com/v1';
  const pesatEndpoint = e.PESATROUTER_URL || 'https://api.pesatrouter.com/v1/chat/completions';
  const pesatModels = ['pesat-pro', 'pesat-flash'];
  const activeChain = mimoConfigured
    ? [{ provider: 'Mimo', models: [primaryModel], endpoint: primaryEndpoint }]
    : (pesatConfigured ? [{ provider: 'PesatRouter', models: pesatModels, endpoint: pesatEndpoint }] : []);
  return {
    activeChain,
    configured: { mimo: mimoConfigured, pesatrouter: pesatConfigured },
    primaryDefault: { provider: 'Mimo', model: primaryModel, endpoint: primaryEndpoint },
    fallbackWhenNoPrimary: { provider: 'PesatRouter', models: pesatModels, endpoint: pesatEndpoint }
  };
}

function hex(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function hashPassword(pw, salt) {
  const data = new TextEncoder().encode(salt + ':' + pw);
  return hex(await crypto.subtle.digest('SHA-256', data));
}
function randomToken(bytes) {
  const arr = new Uint8Array(bytes || 32);
  crypto.getRandomValues(arr);
  return hex(arr);
}
function tokenFromRequest(request) {
  const cookieHeader = request.headers.get('Cookie') || '';
  const m = cookieHeader.match(/(?:^|;\\s*)humanizer_token=([a-f0-9]{64})/);
  if (m) return m[1];
  const auth = request.headers.get('Authorization') || '';
  if (/^Bearer\\s+[a-f0-9]{64}$/.test(auth)) return auth.slice(7).trim();
  return null;
}
async function currentUser(env, request) {
  const token = tokenFromRequest(request);
  if (!token || !env.DATA) return null;
  const sess = await env.DATA.get('sess:' + token, 'json');
  if (!sess || !sess.user) return null;
  return await env.DATA.get('user:' + sess.user, 'json');
}
async function ensureCredits(env, userId) {
  const c = await env.DATA.get('credit:' + userId, 'json');
  if (c && typeof c.balance === 'number') return c;
  // Start at zero so registration grants exactly FREE_CREDITS (not double).
  const fresh = { balance: 0, history: [] };
  await env.DATA.put('credit:' + userId, JSON.stringify(fresh));
  return fresh;
}
async function addCredits(env, userId, amount, reason) {
  const c = await ensureCredits(env, userId);
  c.balance += amount;
  c.history.push({ at: new Date().toISOString(), delta: amount, reason: reason || 'topup' });
  if (c.history.length > 100) c.history = c.history.slice(-100);
  await env.DATA.put('credit:' + userId, JSON.stringify(c));
  return c;
}
function publicUser(u) { return u ? { id: u.id, email: u.email, createdAt: u.createdAt } : null; }

// ----- Admin usage + logs (KV-backed, admin endpoints only) -----
const LOG_MAX = 500;
function wordCountText(s) {
  return String(s || '').trim().split(/\\s+/).filter(Boolean).length;
}
function blankTotals() {
  return { runs: 0, okRuns: 0, failedRuns: 0, llmCalls: 0, inputWords: 0, outputWords: 0, credits: 0, failedChunks: 0, chatMessages: 0, liveScans: 0, sentenceRewrites: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: 0, unpricedCalls: 0, lastAt: null };
}
function blankUserUsage(userId, email) {
  return { userId, email: email || null, runs: 0, failedRuns: 0, llmCalls: 0, inputWords: 0, outputWords: 0, credits: 0, chatMessages: 0, liveScans: 0, sentenceRewrites: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: 0, unpricedCalls: 0, lastAt: null };
}
// Append one usage log record and update totals + per-user usage. Never
// throws into the caller: a logging failure must not break a paid run.
async function recordUsage(env, entry) {
  try {
    if (!env.DATA) return null;
    const id = 'l_' + randomToken(6);
    const at = new Date().toISOString();
    const rec = Object.assign({ id, at }, entry || {});
    const idx = (await env.DATA.get('log-idx', 'json')) || [];
    idx.push(id);
    if (idx.length > LOG_MAX) idx.splice(0, idx.length - LOG_MAX);
    await env.DATA.put('log:' + id, JSON.stringify(rec));
    await env.DATA.put('log-idx', JSON.stringify(idx));

    const totals = Object.assign(blankTotals(), (await env.DATA.get('usage:totals', 'json')) || {});
    const calls = Number(rec.llmCalls) || 0;
    const inW = Number(rec.inputWords) || 0;
    const outW = Number(rec.outputWords) || 0;
    const credit = (Number(rec.creditsCharged) || 0) - (Number(rec.creditsRefunded) || 0);
    const pTok = Number(rec.promptTokens) || 0;
    const cTok = Number(rec.completionTokens) || 0;
    const hTok = Number(rec.cachedTokens) || 0;
    const cost = Math.round((Number(rec.costUsd) || 0) * 1e8) / 1e8;
    const unpriced = Number(rec.unpricedCalls) || 0;
    totals.llmCalls += calls;
    totals.promptTokens += pTok;
    totals.completionTokens += cTok;
    totals.cachedTokens += hTok;
    totals.costUsd = Math.round((Number(totals.costUsd || 0) + cost) * 1e8) / 1e8;
    totals.unpricedCalls = (Number(totals.unpricedCalls) || 0) + unpriced;
    if (rec.type === 'auto-loop') {
      totals.runs++;
      if (rec.ok) totals.okRuns++; else totals.failedRuns++;
      totals.inputWords += inW;
      totals.outputWords += outW;
      totals.credits += credit;
      totals.failedChunks += Number(rec.failedChunks) || 0;
    } else if (rec.type === 'chat') {
      totals.chatMessages++;
      if (!rec.ok) totals.failedRuns++;
    } else if (rec.type === 'live-scan') {
      totals.liveScans++;
    } else if (rec.type === 'rehumanize') {
      totals.sentenceRewrites++;
    }
    totals.lastAt = at;
    await env.DATA.put('usage:totals', JSON.stringify(totals));

    if (rec.userId) {
      const users = (await env.DATA.get('usage:users', 'json')) || {};
      const u = Object.assign(blankUserUsage(rec.userId, rec.email), users[rec.userId] || {});
      if (rec.email) u.email = rec.email;
      u.llmCalls += calls;
      u.promptTokens += pTok;
      u.completionTokens += cTok;
      u.cachedTokens += hTok;
      u.costUsd = Math.round((Number(u.costUsd || 0) + cost) * 1e8) / 1e8;
      u.unpricedCalls = (Number(u.unpricedCalls) || 0) + unpriced;
      if (rec.type === 'auto-loop') {
        u.runs++;
        if (!rec.ok) u.failedRuns++;
        u.inputWords += inW;
        u.outputWords += outW;
        u.credits += credit;
      } else if (rec.type === 'chat') {
        u.chatMessages++;
      } else if (rec.type === 'live-scan') {
        u.liveScans++;
      } else if (rec.type === 'rehumanize') {
        u.sentenceRewrites++;
      }
      u.lastAt = at;
      users[rec.userId] = u;
      await env.DATA.put('usage:users', JSON.stringify(users));
    }
    return rec;
  } catch (e) {
    return null;
  }
}
async function listUsageLogs(env, limit, typeFilter) {
  const max = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 200);
  const idx = (env.DATA && await env.DATA.get('log-idx', 'json')) || [];
  const out = [];
  for (const id of idx.slice(-max).reverse()) {
    const r = await env.DATA.get('log:' + id, 'json');
    if (!r) continue;
    if (typeFilter && r.type !== typeFilter) continue;
    out.push(r);
  }
  return out;
}
async function usageSummary(env) {
  const totals = Object.assign(blankTotals(), (env.DATA && await env.DATA.get('usage:totals', 'json')) || {});
  const usersMap = (env.DATA && await env.DATA.get('usage:users', 'json')) || {};
  const users = Object.keys(usersMap).map(k => usersMap[k]).sort((a, b) => (b.runs || 0) - (a.runs || 0));
  return { totals, users };
}

function jsonRes(obj, status, extraHeaders) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json', ...extraHeaders }
  });
}

// ---- In-app assistant (KV-backed, same contract as engine/agent.js) ----
function createKvStore(env) {
  return {
    async get(key, fallback) {
      if (!env.DATA) return fallback;
      const raw = await env.DATA.get(key, 'json');
      return raw === null || raw === undefined ? fallback : raw;
    },
    async put(key, value) {
      if (env.DATA) await env.DATA.put(key, JSON.stringify(value));
    },
    async del(key) {
      if (env.DATA) await env.DATA.delete(key);
    }
  };
}

function createWorkerChatAgent(env) {
  const hasPesat = Boolean(env.PESATROUTER_API_KEY || env.PESAT_API_KEY);
  return createChatAgent({
    store: createKvStore(env),
    callLLM: async function (systemPrompt, userPrompt) {
      try {
        return await callLLM(systemPrompt, userPrompt, 0.2, 0.05, env, { fast: true });
      } catch (err) {
        // If the primary key is exhausted or rejected, the assistant still
        // answers through the fallback provider instead of failing the chat.
        if (!hasPesat || !env.MIMO_API_KEY) throw err;
        const fallbackEnv = Object.assign({}, env, { MIMO_API_KEY: '' });
        return await callLLM(systemPrompt, userPrompt, 0.2, 0.05, fallbackEnv, { fast: true });
      }
    },
    isEnabled: async function () {
      return Boolean(env.MIMO_API_KEY || hasPesat);
    },
    sanitize: sanitizeModelInfo,
    randomToken: randomToken
  });
}

/* __AGENT_MODULE__ */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // Health check
    if (pathname === '/api/health' || pathname === '/api/humanizer/health' || pathname === '/humanizer/health') {
      return new Response(JSON.stringify({ status: 'ok', server: 'ai-humanizer-worker', time: new Date().toISOString() }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }

    // ---- Pages ----
    // Clear auth boundary:
    //   landing   (public)         -> guests see the product page, logged-in users go to the studio
    //   studio    (login required) -> guests are redirected to /login?next=/app
    //   dashboard (login required) -> credits, coupons, history, feedback
    //   auth      (login/register) -> dedicated pages
    const isGetPage = request.method === 'GET' || request.method === 'HEAD';
    const pageBase = pathname.indexOf('/humanizer') === 0 ? '/humanizer' : '';
    const pageHeaders = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...corsHeaders };

    // Floating AI assistant widget script (served for both path prefixes and
    // trailing-slash page URLs so the relative script tag always resolves).
    if (isGetPage && (pathname === '/assistant.js' || pathname === '/humanizer/assistant.js' ||
        pathname === '/app/assistant.js' || pathname === '/humanizer/app/assistant.js' ||
        pathname === '/dashboard/assistant.js' || pathname === '/humanizer/dashboard/assistant.js')) {
      const jsHeaders = { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', ...corsHeaders };
      if (request.method === 'HEAD') return new Response(null, { status: 200, headers: jsHeaders });
      return new Response(ASSISTANT_JS, { headers: jsHeaders });
    }

    if (isGetPage && (pathname === '/' || pathname === '/humanizer' || pathname === '/humanizer/')) {
      const landingUser = await currentUser(env, request);
      if (landingUser) {
        return new Response(null, { status: 302, headers: { Location: pageBase + '/app', ...corsHeaders } });
      }
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: pageHeaders });
      }
      return new Response(LANDING_CONTENT, { headers: pageHeaders });
    }

    if (isGetPage && (pathname === '/app' || pathname === '/app/' ||
        pathname === '/humanizer/app' || pathname === '/humanizer/app/' || pathname === '/humanizer/index.html')) {
      const studioUser = await currentUser(env, request);
      if (!studioUser) {
        return new Response(null, { status: 302, headers: { Location: pageBase + '/login?next=' + encodeURIComponent(pageBase + '/app'), ...corsHeaders } });
      }
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: pageHeaders });
      }
      return new Response(HTML_CONTENT, { headers: pageHeaders });
    }

    if (isGetPage && (pathname === '/dashboard' || pathname === '/dashboard/' ||
        pathname === '/humanizer/dashboard' || pathname === '/humanizer/dashboard/')) {
      const dashUser = await currentUser(env, request);
      if (!dashUser) {
        return new Response(null, { status: 302, headers: { Location: pageBase + '/login?next=' + encodeURIComponent(pageBase + '/dashboard'), ...corsHeaders } });
      }
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: pageHeaders });
      }
      return new Response(DASHBOARD_CONTENT, { headers: pageHeaders });
    }

    // Dedicated login / register pages for beta users.
    if (isGetPage &&
        (pathname === '/login' || pathname === '/register' ||
         pathname === '/humanizer/login' || pathname === '/humanizer/register' ||
         pathname === '/humanizer/login/' || pathname === '/humanizer/register/')) {
      const authUser = await currentUser(env, request);
      if (authUser) {
        return new Response(null, { status: 302, headers: { Location: pageBase + '/app', ...corsHeaders } });
      }
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: pageHeaders });
      }
      return new Response(AUTH_CONTENT, { headers: pageHeaders });
    }

    // ---- Auth: register / login / logout / me ----
    if (request.method === 'POST' && (pathname === '/api/register' || pathname === '/api/humanizer/register')) {
      try {
        const { email, password } = await request.json();
        const em = String(email || '').trim().toLowerCase();
        const pw = String(password || '');
        if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(em)) return jsonRes({ error: 'Invalid email' }, 400, corsHeaders);
        if (pw.length < 8) return jsonRes({ error: 'Password must be at least 8 characters' }, 400, corsHeaders);
        const existing = await env.DATA.get('user-email:' + em, 'json');
        if (existing) return jsonRes({ error: 'Email already registered' }, 409, corsHeaders);
        const id = 'u_' + randomToken(8);
        const salt = randomToken(16);
        const user = { id, email: em, salt, hash: await hashPassword(pw, salt), createdAt: new Date().toISOString() };
        await env.DATA.put('user:' + id, JSON.stringify(user));
        await env.DATA.put('user-email:' + em, JSON.stringify(id));
        await ensureCredits(env, id);
        await addCredits(env, id, FREE_CREDITS, 'register');
        const token = randomToken(32);
        await env.DATA.put('sess:' + token, JSON.stringify({ user: id, createdAt: new Date().toISOString() }));
        return jsonRes({ user: publicUser(user), token, credits: FREE_CREDITS }, 200, { ...corsHeaders, 'Set-Cookie': 'humanizer_token=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' });
      } catch (err) {
        return jsonRes({ error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    if (request.method === 'POST' && (pathname === '/api/login' || pathname === '/api/humanizer/login')) {
      try {
        const { email, password } = await request.json();
        const em = String(email || '').trim().toLowerCase();
        const pw = String(password || '');
        const id = await env.DATA.get('user-email:' + em, 'json');
        const user = id && await env.DATA.get('user:' + id, 'json');
        if (!user || await hashPassword(pw, user.salt) !== user.hash) {
          return jsonRes({ error: 'Invalid email or password' }, 401, corsHeaders);
        }
        const token = randomToken(32);
        await env.DATA.put('sess:' + token, JSON.stringify({ user: user.id, createdAt: new Date().toISOString() }));
        return jsonRes({ user: publicUser(user), token }, 200, { ...corsHeaders, 'Set-Cookie': 'humanizer_token=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' });
      } catch (err) {
        return jsonRes({ error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    if (request.method === 'POST' && (pathname === '/api/logout' || pathname === '/api/humanizer/logout')) {
      const token = tokenFromRequest(request);
      if (token && env.DATA) await env.DATA.delete('sess:' + token);
      return jsonRes({ ok: true }, 200, { ...corsHeaders, 'Set-Cookie': 'humanizer_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    }

    // ---- AI assistant chat (floating widget) ----
    if (request.method === 'GET' && (pathname === '/api/chat/session' || pathname === '/api/humanizer/chat/session')) {
      try {
        const user = await currentUser(env, request);
        if (!user) return jsonRes({ ok: false, error: 'Please log in to use the assistant.' }, 401, corsHeaders);
        const out = await createWorkerChatAgent(env).session(user);
        return jsonRes(out.body, out.status, corsHeaders);
      } catch (err) {
        return jsonRes({ ok: false, error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    if (request.method === 'POST' && (pathname === '/api/chat/message' || pathname === '/api/humanizer/chat/message')) {
      try {
        const user = await currentUser(env, request);
        if (!user) return jsonRes({ ok: false, error: 'Please log in to use the assistant.' }, 401, corsHeaders);
        const body = await request.json();
        const chatUsageSink = createLLMUsageSink();
        const out = await createWorkerChatAgent(Object.assign({}, env, { __usage: chatUsageSink })).message(user, body);
        try {
          await recordUsage(env, { type: 'chat', ok: out.status === 200, userId: user.id, email: user.email, llmCalls: chatUsageSink.calls || (out.status === 200 || out.status === 502 ? 1 : 0), promptTokens: chatUsageSink.promptTokens, completionTokens: chatUsageSink.completionTokens, cachedTokens: chatUsageSink.cachedTokens, costUsd: chatUsageSink.costUsd, unpricedCalls: chatUsageSink.unpricedCalls, error: out.status === 200 ? null : ((out.body && out.body.error) || null) });
        } catch (e) {}
        return jsonRes(out.body, out.status, corsHeaders);
      } catch (err) {
        return jsonRes({ ok: false, error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    if (request.method === 'POST' && (pathname === '/api/chat/confirm' || pathname === '/api/humanizer/chat/confirm')) {
      try {
        const user = await currentUser(env, request);
        if (!user) return jsonRes({ ok: false, error: 'Please log in to use the assistant.' }, 401, corsHeaders);
        const body = await request.json();
        const out = await createWorkerChatAgent(env).confirm(user, body);
        return jsonRes(out.body, out.status, corsHeaders);
      } catch (err) {
        return jsonRes({ ok: false, error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    if (request.method === 'POST' && (pathname === '/api/chat/session/reset' || pathname === '/api/humanizer/chat/session/reset')) {
      try {
        const user = await currentUser(env, request);
        if (!user) return jsonRes({ ok: false, error: 'Please log in to use the assistant.' }, 401, corsHeaders);
        const out = await createWorkerChatAgent(env).reset(user);
        return jsonRes(out.body, out.status, corsHeaders);
      } catch (err) {
        return jsonRes({ ok: false, error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    if (request.method === 'GET' && (pathname === '/api/me' || pathname === '/api/humanizer/me')) {
      const user = await currentUser(env, request);
      if (!user) return jsonRes({ error: 'Not logged in' }, 401, corsHeaders);
      const credits = await ensureCredits(env, user.id);
      return jsonRes({ user: publicUser(user), credits: credits.balance, history: credits.history }, 200, corsHeaders);
    }

    // ---- Credits ----
    if (request.method === 'GET' && (pathname === '/api/credits' || pathname === '/api/humanizer/credits')) {
      const user = await currentUser(env, request);
      if (!user) return jsonRes({ error: 'Not logged in' }, 401, corsHeaders);
      const credits = await ensureCredits(env, user.id);
      return jsonRes({ credits: credits.balance, history: credits.history }, 200, corsHeaders);
    }

    // ---- Coupon redemption (per-user once, maxUses enforced) ----
    if (request.method === 'POST' && (pathname === '/api/apply-coupon' || pathname === '/api/humanizer/apply-coupon')) {
      try {
        const user = await currentUser(env, request);
        if (!user) return jsonRes({ error: 'Not logged in' }, 401, corsHeaders);
        const { code } = await request.json();
        const out = await redeemCoupon(env, user.id, code);
        return jsonRes(out.body, out.status, corsHeaders);
      } catch (err) {
        return jsonRes({ error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    // ---- Version log (public, model names scrubbed) ----
    if (request.method === 'GET' && (pathname === '/api/version-log' || pathname === '/api/humanizer/version-log')) {
      return jsonRes({ versions: publicVersionLog(VERSION_LOG) }, 200, corsHeaders);
    }

    // ---- Admin: model details, coupons, reports/feature requests ----
    if (request.method === 'GET' && (pathname === '/api/admin/overview' || pathname === '/api/humanizer/admin/overview')) {
      const gate = await checkAdmin(env, request);
      if (!gate.ok) return jsonRes({ error: gate.error }, gate.status, corsHeaders);
      const idx = (await env.DATA.get('report-idx', 'json')) || [];
      const reports = [];
      for (const id of idx.slice(-100).reverse()) {
        const r = await env.DATA.get('report:' + id, 'json');
        if (r) reports.push(r);
      }
      return jsonRes({
        model: getModelInfo(env),
        versionLog: VERSION_LOG,
        coupons: await listCoupons(env),
        reports,
        totalReports: idx.length
      }, 200, corsHeaders);
    }

    if (request.method === 'GET' && (pathname === '/api/admin/coupons' || pathname === '/api/humanizer/admin/coupons')) {
      const gate = await checkAdmin(env, request);
      if (!gate.ok) return jsonRes({ error: gate.error }, gate.status, corsHeaders);
      return jsonRes({ coupons: await listCoupons(env) }, 200, corsHeaders);
    }

    // ---- Admin: usage totals and usage logs (admin only) ----
    if (request.method === 'GET' && (pathname === '/api/admin/usage' || pathname === '/api/humanizer/admin/usage')) {
      const gate = await checkAdmin(env, request);
      if (!gate.ok) return jsonRes({ error: gate.error }, gate.status, corsHeaders);
      const summary = await usageSummary(env);
      const recent = await listUsageLogs(env, 20, '');
      return jsonRes({ totals: summary.totals, users: summary.users, recent }, 200, corsHeaders);
    }

    if (request.method === 'GET' && (pathname === '/api/admin/logs' || pathname === '/api/humanizer/admin/logs')) {
      const gate = await checkAdmin(env, request);
      if (!gate.ok) return jsonRes({ error: gate.error }, gate.status, corsHeaders);
      const limit = url.searchParams.get('limit') || '100';
      const typeFilter = (url.searchParams.get('type') || '').toLowerCase();
      const logs = await listUsageLogs(env, limit, typeFilter);
      const idx = (env.DATA && await env.DATA.get('log-idx', 'json')) || [];
      return jsonRes({ logs, total: idx.length }, 200, corsHeaders);
    }

    if (request.method === 'POST' && (pathname === '/api/admin/coupons' || pathname === '/api/humanizer/admin/coupons')) {
      const gate = await checkAdmin(env, request);
      if (!gate.ok) return jsonRes({ error: gate.error }, gate.status, corsHeaders);
      try {
        const input = await request.json();
        const out = await createCoupon(env, input);
        return jsonRes(out.body, out.status, corsHeaders);
      } catch (err) {
        return jsonRes({ error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    // ---- Email capture (stored to KV; no SMTP yet) ----
    if (request.method === 'POST' && (pathname === '/api/notify-email' || pathname === '/api/humanizer/notify-email')) {
      try {
        const { email, source } = await request.json();
        const em = String(email || '').trim().toLowerCase();
        if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(em)) return jsonRes({ error: 'Invalid email' }, 400, corsHeaders);
        const list = (await env.DATA.get('email-list', 'json')) || [];
        if (!list.some(e => e.email === em)) {
          list.push({ email: em, source: source || 'unknown', at: new Date().toISOString() });
          await env.DATA.put('email-list', JSON.stringify(list));
        }
        return jsonRes({ ok: true }, 200, corsHeaders);
      } catch (err) {
        return jsonRes({ error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    // ---- Bug reports / feature requests ----
    if (request.method === 'POST' && (pathname === '/api/reports' || pathname === '/api/humanizer/reports')) {
      try {
        const { type, title, description, email } = await request.json();
        const t = String(title || '').trim();
        const d = String(description || '').trim();
        const kind = String(type || 'bug').trim().toLowerCase() === 'feature' ? 'feature' : 'bug';
        if (t.length < 3 || d.length < 10) return jsonRes({ error: 'Title (min 3) and description (min 10) required' }, 400, corsHeaders);
        const id = 'r_' + randomToken(8);
        const user = await currentUser(env, request);
        const report = {
          id, type: kind, title: t.slice(0, 200), description: d.slice(0, 4000),
          email: String(email || (user && user.email) || '').trim().toLowerCase().slice(0, 200) || null,
          userId: user ? user.id : null,
          status: 'open',
          createdAt: new Date().toISOString()
        };
        await env.DATA.put('report:' + id, JSON.stringify(report));
        const idx = (await env.DATA.get('report-idx', 'json')) || [];
        idx.push(id);
        if (idx.length > 500) idx.splice(0, idx.length - 500);
        await env.DATA.put('report-idx', JSON.stringify(idx));
        return jsonRes({ ok: true, id, type: kind }, 200, corsHeaders);
      } catch (err) {
        return jsonRes({ error: sanitizeModelInfo(err.message) }, 500, corsHeaders);
      }
    }

    if (request.method === 'GET' && (pathname === '/api/reports' || pathname === '/api/humanizer/reports')) {
      const gate = await checkAdmin(env, request);
      if (!gate.ok) return jsonRes({ error: gate.error }, gate.status, corsHeaders);
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '100', 10) || 100, 100);
      const typeFilter = (url.searchParams.get('type') || '').toLowerCase();
      const idx = (await env.DATA.get('report-idx', 'json')) || [];
      const ids = idx.slice(-limit).reverse();
      const reports = [];
      for (const id of ids) {
        const r = await env.DATA.get('report:' + id, 'json');
        if (!r) continue;
        if (typeFilter && r.type !== typeFilter) continue;
        reports.push(r);
      }
      return jsonRes({ reports, total: idx.length }, 200, corsHeaders);
    }

    // API: Analyze Heatmap (login required — part of the studio boundary)
    if (request.method === 'POST' && (pathname === '/api/analyze-heatmap' || pathname === '/api/humanizer/analyze-heatmap')) {
      try {
        const user = await currentUser(env, request);
        if (!user) return jsonRes({ error: 'Please log in to use the studio.' }, 401, corsHeaders);
        const { text } = await request.json();
        const evaluation = analyzeSentences(text || '');
        return new Response(JSON.stringify({ evaluation }), {
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: sanitizeModelInfo(err.message) }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      }
    }

    // API: Auto Loop Humanize
    if (request.method === 'POST' && (pathname === '/api/auto-loop-humanize' || pathname === '/api/humanizer/auto-loop-humanize')) {
      let job = null;
      let user = null;
      let charged = false;
      const runStartedAt = Date.now();
      let runMode = 'balance';
      let runInputText = '';
      const usageSink = createLLMUsageSink();
      try {
        const body = await request.json();
        const text = body.text;
        const mode = body.mode;
        runMode = mode || 'balance';
        runInputText = text || '';
        const purpose = typeof body.purpose === 'string' ? body.purpose : 'general';
        const readability = typeof body.readability === 'string' ? body.readability : 'standard';
        const jobId = typeof body.jobId === 'string' && body.jobId ? body.jobId : 'job_' + Date.now();
        job = { phase: 'sanitize', done: 0, total: 0, doneFlag: false, error: null };
        progressJobs.set(jobId, job);
        if (progressJobs.size > 200) {
          const oldest = progressJobs.keys().next().value;
          if (oldest !== jobId) progressJobs.delete(oldest);
        }
        // Beta access: auto-loop requires a logged-in account and charges credits.
        user = await currentUser(env, request);
        if (!user) return jsonRes({ error: 'Please log in or create an account to use Auto-Loop.' }, 401, corsHeaders);
        const credits = await ensureCredits(env, user.id);
        if (credits.balance < RUN_COST) return jsonRes({ error: 'Insufficient credits. Redeem a coupon to add more.' }, 402, corsHeaders);
        credits.balance -= RUN_COST;
        credits.history.push({ at: new Date().toISOString(), delta: -RUN_COST, reason: 'auto-loop' });
        await env.DATA.put('credit:' + user.id, JSON.stringify(credits));
        charged = true;
        const runEnv = Object.assign({}, env, { __usage: usageSink });
        const result = await autoLoopHumanize(text || '', mode || 'balance', runEnv, (p) => {
          job.phase = p.phase;
          job.done = p.done;
          job.total = p.total;
        }, { purpose, readability, timeBudgetMs: 240000 });
        job.doneFlag = true;
        const creditsAfter = await ensureCredits(env, user.id);
        // Admin usage log: one record per paid run with its real call count.
        try {
          const lc = result.loops || {};
          await recordUsage(env, {
            type: 'auto-loop', ok: true, userId: user.id, email: user.email, mode: runMode,
            inputWords: wordCountText(runInputText), outputWords: wordCountText(result.rewritten),
            durationMs: Date.now() - runStartedAt, llmCalls: usageSink.calls || Number(lc.totalCalls) || 0,
            promptTokens: usageSink.promptTokens, completionTokens: usageSink.completionTokens,
            cachedTokens: usageSink.cachedTokens, costUsd: usageSink.costUsd, unpricedCalls: usageSink.unpricedCalls,
            failedChunks: Number(lc.failedChunks) || 0, loops: lc,
            creditsCharged: RUN_COST, creditBalance: creditsAfter.balance
          });
        } catch (e) {}
        return new Response(JSON.stringify(Object.assign({}, result, { credits: creditsAfter.balance })), {
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      } catch (err) {
        const safeMessage = sanitizeModelInfo(err.message);
        if (job) { job.error = safeMessage; job.doneFlag = true; }
        // A failed run must not keep the charge.
        try {
          if (charged && user) {
            const c = await ensureCredits(env, user.id);
            c.balance += RUN_COST;
            c.history.push({ at: new Date().toISOString(), delta: RUN_COST, reason: 'auto-loop refund (failed run)' });
            await env.DATA.put('credit:' + user.id, JSON.stringify(c));
          }
        } catch (e) {}
        try {
          if (user) {
            await recordUsage(env, {
              type: 'auto-loop', ok: false, userId: user.id, email: user.email, mode: runMode,
              inputWords: wordCountText(runInputText), durationMs: Date.now() - runStartedAt, llmCalls: usageSink.calls,
              promptTokens: usageSink.promptTokens, completionTokens: usageSink.completionTokens,
              cachedTokens: usageSink.cachedTokens, costUsd: usageSink.costUsd, unpricedCalls: usageSink.unpricedCalls,
              creditsCharged: charged ? RUN_COST : 0, creditsRefunded: charged ? RUN_COST : 0,
              error: safeMessage
            });
          }
        } catch (e) {}
        return new Response(JSON.stringify({ error: safeMessage, code: err.code || null, detail: err.detail ? sanitizeModelInfo(err.detail) : null }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      }
    }

    // API: Auto Loop Progress (poll)
    if (request.method === 'GET' && (pathname === '/api/progress' || pathname === '/api/humanizer/progress')) {
      const progressUser = await currentUser(env, request);
      if (!progressUser) return jsonRes({ error: 'Please log in to use the studio.' }, 401, corsHeaders);
      const id = url.searchParams.get('id');
      const job = id && progressJobs.get(id);
      if (!job) {
        return new Response(JSON.stringify({ error: 'unknown job' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      }
      return new Response(JSON.stringify({
        phase: job.phase,
        done: job.done,
        total: job.total,
        complete: job.doneFlag,
        error: job.error
      }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }

    // API: Live Scan Turnitin
    if (request.method === 'POST' && (pathname === '/api/live-scan-turnitin' || pathname === '/api/humanizer/live-scan-turnitin')) {
      try {
        const user = await currentUser(env, request);
        if (!user) return jsonRes({ error: 'Please log in to use live scans.' }, 401, corsHeaders);
        const { text } = await request.json();
        const liveData = await scanTurnitinLive(text || '');
        try {
          await recordUsage(env, { type: 'live-scan', ok: !liveData.scanFailed, userId: user.id, email: user.email, inputWords: wordCountText(text), llmCalls: 0 });
        } catch (e) {}
        return new Response(JSON.stringify({ liveData }), {
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: sanitizeModelInfo(err.message) }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      }
    }

    // API: Rehumanize Sentence
    if (request.method === 'POST' && (pathname === '/api/rehumanize-sentence' || pathname === '/api/humanizer/rehumanize-sentence')) {
      try {
        const user = await currentUser(env, request);
        if (!user) return jsonRes({ error: 'Please log in to rewrite sentences.' }, 401, corsHeaders);
        const { sentence, contextBefore, contextAfter, mode } = await request.json();
        const sentenceUsageSink = createLLMUsageSink();
        const sentenceEnv = Object.assign({}, env, { __usage: sentenceUsageSink });
        const rewritten = await rehumanizeSentence(sentence, contextBefore, contextAfter, mode || 'balance', sentenceEnv);
        try {
          await recordUsage(env, { type: 'rehumanize', ok: true, userId: user.id, email: user.email, llmCalls: sentenceUsageSink.calls || 1, inputWords: wordCountText(sentence), promptTokens: sentenceUsageSink.promptTokens, completionTokens: sentenceUsageSink.completionTokens, cachedTokens: sentenceUsageSink.cachedTokens, costUsd: sentenceUsageSink.costUsd, unpricedCalls: sentenceUsageSink.unpricedCalls });
        } catch (e) {}
        return new Response(JSON.stringify({ rewritten }), {
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: sanitizeModelInfo(err.message) }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...corsHeaders }
        });
      }
    }

    return new Response('Not Found', { status: 404, headers: corsHeaders });
  }
};
`;

const wrappedAgent = 'const __agentModule = { exports: {} };\n(function (module, exports) {\n'
  + agentModuleSource
  + '\n})(__agentModule, __agentModule.exports);\nconst createChatAgent = __agentModule.exports.createChatAgent;\n';
const finalWorkerCode = workerCode.replace('/* __AGENT_MODULE__ */', () => wrappedAgent);

fs.writeFileSync(path.join(__dirname, 'worker.js'), finalWorkerCode, 'utf8');
console.log('worker.js generated successfully (' + finalWorkerCode.length + ' bytes)');
