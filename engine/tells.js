// engine/tells.js — SINGLE SOURCE OF TRUTH for AI-tell patterns.
// Sources: Wikipedia "Signs of AI writing", watermarks-remover score_stylometry.py,
//          StoryScope (arXiv 2604.03136) narrative features.
// Stored as {source, flags} strings so build_worker.js can JSON-inline them
// into worker.js without RegExp serialization loss. Compile at load time.
//
// BANNED_PATTERNS : mechanical find/replace applied by mechanicalClean()
// AI_FORMULAS     : per-sentence detector signatures used by analyzeSentences()
// STYLOMETRY_PHRASES : weighted phrases for the composite stylometry score
// NARRATIVE_SIGNALS  : StoryScope narrative-feature tells

const BANNED_PATTERN_SOURCES = [
  {
    "source": "\\bdelve(?:s|d|ing)?\\s+into\\b",
    "flags": "gi",
    "replace": "explore"
  },
  {
    "source": "\\ba\\s+testament\\s+to\\b",
    "flags": "gi",
    "replace": "proof of"
  },
  {
    "source": "\\bplays?\\s+a\\s+(?:pivotal|crucial|vital|key)\\s+role(?:\\s+in)?\\b",
    "flags": "gi",
    "replace": "matters for"
  },
  {
    "source": "\\bfosters?(?:\\s+an?\\s+|\\s+the\\s+|\\s+)?\\b",
    "flags": "gi",
    "replace": "promotes "
  },
  {
    "source": "\\btapestry\\s+of\\b",
    "flags": "gi",
    "replace": "mix of"
  },
  {
    "source": "\\bin\\s+conclusion,\\s*",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bfurthermore,\\s*",
    "flags": "gi",
    "replace": "Also, "
  },
  {
    "source": "\\bmoreover,\\s*",
    "flags": "gi",
    "replace": "Plus, "
  },
  {
    "source": "\\badditionally,\\s*",
    "flags": "gi",
    "replace": "Also, "
  },
  {
    "source": "\\bnotably,\\s*",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bseamlessly\\b",
    "flags": "gi",
    "replace": "smoothly"
  },
  {
    "source": "\\bunprecedented\\b",
    "flags": "gi",
    "replace": "new"
  },
  {
    "source": "\\bstands?\\s+as\\s+a\\s+testament\\s+to\\b",
    "flags": "gi",
    "replace": "proves"
  },
  {
    "source": "\\bit\\s+is\\s+worth\\s+noting\\s+that\\s+",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bit\\s+is\\s+important\\s+to\\s+note\\s+that\\s+",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bserves?\\s+as\\s+a\\s+(?:cornerstone|foundation|beacon|catalyst)\\s+for\\b",
    "flags": "gi",
    "replace": "underpins"
  },
  {
    "source": "\\bmisery\\s+of\\s+(?:being|nighttime)\\s+wakefulness\\b",
    "flags": "gi",
    "replace": "frustration of staying awake"
  },
  {
    "source": "\\bthe\\s+misery\\s+of\\b",
    "flags": "gi",
    "replace": "the frustration of"
  },
  {
    "source": "\\bphysical\\s+relaxation\\b",
    "flags": "gi",
    "replace": "easing physical tension"
  },
  {
    "source": "\\bmental\\s+(?:distraction|link|connection)\\b",
    "flags": "gi",
    "replace": "focus shift"
  },
  {
    "source": "\\bconditioned\\s+link\\b",
    "flags": "gi",
    "replace": "mental habit"
  },
  {
    "source": "\\bsignal\\s+to\\s+your\\s+body\\b",
    "flags": "gi",
    "replace": "cue for the body"
  },
  {
    "source": "\\bleverage(?:s|d|ing)?\\b",
    "flags": "gi",
    "replace": "use"
  },
  {
    "source": "\\brobust\\b",
    "flags": "gi",
    "replace": "solid"
  },
  {
    "source": "\\brealm\\s+of\\b",
    "flags": "gi",
    "replace": "field of"
  },
  {
    "source": "\\bnavigate(?:\\s+the)?\\b",
    "flags": "gi",
    "replace": "handle"
  },
  {
    "source": "\\bvibrant\\b",
    "flags": "gi",
    "replace": "active"
  },
  {
    "source": "\\bshowcase(?:s|d|ing)?\\b",
    "flags": "gi",
    "replace": "show"
  },
  {
    "source": "\\bemerged\\s+as\\b",
    "flags": "gi",
    "replace": "became"
  },
  {
    "source": "\\bat\\s+its\\s+core,?\\s*",
    "flags": "gi",
    "replace": "basically, "
  },
  {
    "source": "\\bwhen\\s+it\\s+comes\\s+to\\b",
    "flags": "gi",
    "replace": "for"
  },
  {
    "source": "\\bevolving\\s+landscape\\b",
    "flags": "gi",
    "replace": "current trends"
  },
  {
    "source": "\\bfast-paced\\s+world\\b",
    "flags": "gi",
    "replace": "modern society"
  },
  {
    "source": "\\bcomes\\s+with\\s+trade-offs\\b",
    "flags": "gi",
    "replace": "has drawbacks"
  },
  {
    "source": "\\bwide\\s+range\\s+of\\b",
    "flags": "gi",
    "replace": "many"
  },
  {
    "source": "\\binterplay\\s+between\\b",
    "flags": "gi",
    "replace": "link between"
  },
  {
    "source": "\\bopen(?:s|ed|ing)?\\s+fresh\\s+paths\\s+for\\s+critical\\s+inquiry\\b",
    "flags": "gi",
    "replace": "help research"
  },
  {
    "source": "\\bspark(?:s|ed|ing)?\\s+(?:major|unprecedented)?\\s*intellectual\\s+breakthroughs\\b",
    "flags": "gi",
    "replace": "assist discovery"
  },
  {
    "source": "\\bpaving\\s+the\\s+way\\s+for\\b",
    "flags": "gi",
    "replace": "enabling"
  },
  {
    "source": "\\breshaping\\s+university\\s+campuses\\b",
    "flags": "gi",
    "replace": "changing classrooms"
  },
  {
    "source": "\\balgorithms\\b",
    "flags": "gi",
    "replace": "software"
  },
  {
    "source": "\\badministrative\\s+workflows?\\b",
    "flags": "gi",
    "replace": "office records"
  },
  {
    "source": "\\bindividual\\s+learners\\b",
    "flags": "gi",
    "replace": "each student"
  },
  {
    "source": "\\bpedagogical\\s+(?:outcomes?|methodolog(?:y|ies))\\b",
    "flags": "gi",
    "replace": "course grades"
  },
  {
    "source": "\\bpedagogical\\s+transformation\\b",
    "flags": "gi",
    "replace": "changes in teaching"
  },
  {
    "source": "\\bhuman\\s+ingenuity\\b",
    "flags": "gi",
    "replace": "human effort"
  },
  {
    "source": "\\bcritical\\s+inquiry\\b",
    "flags": "gi",
    "replace": "research"
  },
  {
    "source": "\\bintellectual\\s+breakthroughs\\b",
    "flags": "gi",
    "replace": "discoveries"
  },
  {
    "source": "\\bdelve(?:s|d|ing)?\\s+into\\s+novel\\s+paradigms\\b",
    "flags": "gi",
    "replace": "explore new methods"
  },
  {
    "source": "\\bcontemporary\\s+educational\\s+methodology\\b",
    "flags": "gi",
    "replace": "classroom teaching"
  },
  {
    "source": "\\bdiverse\\s+student\\s+cohorts?\\b",
    "flags": "gi",
    "replace": "different classes"
  },
  {
    "source": "\\bpedagogical\\s+paradigms?\\b",
    "flags": "gi",
    "replace": "teaching styles"
  },
  {
    "source": "\\bbalance\\s+passing\\s+rates\\s+across\\b",
    "flags": "gi",
    "replace": "improve grades in"
  },
  {
    "source": "\\bcomplex\\s+confluence\\s+of\\b",
    "flags": "gi",
    "replace": "mix of"
  },
  {
    "source": "\\bfundamental\\s+tenets?\\s+of\\b",
    "flags": "gi",
    "replace": "basics of"
  },
  {
    "source": "\\bdigital\\s+ecosystem\\b",
    "flags": "gi",
    "replace": "network"
  },
  {
    "source": "\\bcyber\\s+ecosystem\\b",
    "flags": "gi",
    "replace": "network environment"
  },
  {
    "source": "\\bexistential\\s+vulnerabilities\\b",
    "flags": "gi",
    "replace": "fatal flaws"
  },
  {
    "source": "\\bprofound\\s+implications\\b",
    "flags": "gi",
    "replace": "deep effects"
  },
  {
    "source": "\\benduring\\s+testament\\b",
    "flags": "gi",
    "replace": "clear proof"
  },
  {
    "source": "\\bunprecedented\\s+promise\\b",
    "flags": "gi",
    "replace": "real potential"
  },
  {
    "source": "\\bnuanced\\s+understanding\\b",
    "flags": "gi",
    "replace": "clear grasp"
  },
  {
    "source": "\\bacross\\s+modern\\s+economies\\b",
    "flags": "gi",
    "replace": "in modern markets"
  },
  {
    "source": "\\bstandard\\s+policy\\s+levers\\b",
    "flags": "gi",
    "replace": "monetary tools"
  },
  {
    "source": "\\bcore\\s+policy\\s+tools\\b",
    "flags": "gi",
    "replace": "key rates"
  },
  {
    "source": "\\bdrain\\s+surplus\\s+liquidity\\b",
    "flags": "gi",
    "replace": "pull cash"
  },
  {
    "source": "\\btransparent\\s+public\\s+forward\\s+guidance\\b",
    "flags": "gi",
    "replace": "clear announcements"
  },
  {
    "source": "\\bsovereign\\s+debt\\s+sustainability\\b",
    "flags": "gi",
    "replace": "treasury solvency"
  },
  {
    "source": "\\bmultifaceted\\s+(?:nature|approach|landscape|aspects?)\\b",
    "flags": "gi",
    "replace": "diverse angles"
  },
  {
    "source": "\\bharness(?:ing|ed|es)?\\s+the\\s+power\\s+of\\b",
    "flags": "gi",
    "replace": "using"
  },
  {
    "source": "\\bunlock(?:ing|ed|s)?\\b",
    "flags": "gi",
    "replace": "open up"
  },
  {
    "source": "\\bunleash(?:ing|ed|es)?\\b",
    "flags": "gi",
    "replace": "release"
  },
  {
    "source": "\\bempower(?:ing|ed|s)?\\b",
    "flags": "gi",
    "replace": "help"
  },
  {
    "source": "\\bgame[- ]changer(?:s)?\\b",
    "flags": "gi",
    "replace": "big shift"
  },
  {
    "source": "\\ba\\s+myriad\\s+of\\b",
    "flags": "gi",
    "replace": "many"
  },
  {
    "source": "\\bparadigm\\s+shift\\b",
    "flags": "gi",
    "replace": "major shift"
  },
  {
    "source": "\\bholistic\\s+(?:approach|view|perspective)\\b",
    "flags": "gi",
    "replace": "broad view"
  },
  {
    "source": "\\bnavigat(?:e|ing|es|ed)\\s+the\\s+(?:complexities|intricacies|nuances)\\b",
    "flags": "gi",
    "replace": "handling the challenges"
  },
  {
    "source": "\\bmark(?:s|ing)?\\s+an?\\s+(?:indelible|pivotal|significant|new)\\s+(?:moment|chapter|milestone)\\b",
    "flags": "gi",
    "replace": "marking a key step"
  },
  {
    "source": "\\bgame[- ]changer\\b",
    "flags": "gi",
    "replace": "breakthrough"
  },
  {
    "source": "\\bin\\s+order\\s+to\\b",
    "flags": "gi",
    "replace": "to"
  },
  {
    "source": "\\bdue\\s+to\\s+the\\s+fact\\s+that\\b",
    "flags": "gi",
    "replace": "because"
  },
  {
    "source": "\\bfor\\s+the\\s+purpose\\s+of\\b",
    "flags": "gi",
    "replace": "to"
  },
  {
    "source": "\\bin\\s+the\\s+event\\s+that\\b",
    "flags": "gi",
    "replace": "if"
  },
  {
    "source": "\\bat\\s+this\\s+point\\s+in\\s+time\\b",
    "flags": "gi",
    "replace": "now"
  },
  {
    "source": "\\bprior\\s+to\\b",
    "flags": "gi",
    "replace": "before"
  },
  {
    "source": "\\bsubsequent\\s+to\\b",
    "flags": "gi",
    "replace": "after"
  },
  {
    "source": "\\bin\\s+spite\\s+of\\b",
    "flags": "gi",
    "replace": "despite"
  },
  {
    "source": "\\bwith\\s+regard\\s+to\\b",
    "flags": "gi",
    "replace": "about"
  },
  {
    "source": "\\bin\\s+terms\\s+of\\b",
    "flags": "gi",
    "replace": "for"
  },
  {
    "source": "\\bthe\\s+majority\\s+of\\b",
    "flags": "gi",
    "replace": "most"
  },
  {
    "source": "\\ba\\s+large\\s+number\\s+of\\b",
    "flags": "gi",
    "replace": "many"
  },
  {
    "source": "\\bhas\\s+the\\s+ability\\s+to\\b",
    "flags": "gi",
    "replace": "can"
  },
  {
    "source": "\\bis\\s+able\\s+to\\b",
    "flags": "gi",
    "replace": "can"
  },
  {
    "source": "\\bmake\\s+use\\s+of\\b",
    "flags": "gi",
    "replace": "use"
  },
  {
    "source": "\\bwith\\s+the\\s+exception\\s+of\\b",
    "flags": "gi",
    "replace": "except"
  },
  {
    "source": "\\bin\\s+close\\s+proximity\\s+to\\b",
    "flags": "gi",
    "replace": "near"
  },
  {
    "source": "\\bby\\s+means\\s+of\\b",
    "flags": "gi",
    "replace": "by"
  },
  {
    "source": "\\bin\\s+accordance\\s+with\\b",
    "flags": "gi",
    "replace": "under"
  },
  {
    "source": "\\bfor\\s+the\\s+reason\\s+that\\b",
    "flags": "gi",
    "replace": "because"
  },
  {
    "source": "\\b(?:as\\s+an?\\s+AI(?:\\s+language)?\\s+model|I\\s+hope\\s+this\\s+helps|You'?re\\s+welcome!?|Great\\s+question!?|Happy\\s+to\\s+help|Sure\\s+thing!?)\\b",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\b(?:let'?s\\s+(?:dive\\s+in|get\\s+started|begin)|dive\\s+into\\s+the\\s+(?:details|world))\\b",
    "flags": "gi",
    "replace": "start"
  },
  {
    "source": "\\bneedless\\s+to\\s+say,?\\s*",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bit\\s+goes\\s+without\\s+saying,?\\s*",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bthe\\s+future\\s+looks\\s+bright\\.?",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\b(?:sure|certain|of\\s+course)[,!]\\s+",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\b(?:I\\s+would\\s+be\\s+happy\\s+to|feel\\s+free\\s+to\\s+ask)\\b[^.!?]*[.!?]",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bnestled\\b",
    "flags": "gi",
    "replace": "sits"
  },
  {
    "source": "\\brenowned\\s+for\\b",
    "flags": "gi",
    "replace": "known for"
  },
  {
    "source": "\\bboasts?\\s+(?:a|an|the)\\b",
    "flags": "gi",
    "replace": "has"
  },
  {
    "source": "\\b(?:state[-\\s]of[-\\s]the[-\\s]art|cutting[-\\s]edge|world[-\\s]class|groundbreaking|revolutionary|unparalleled|unprecedented)\\b",
    "flags": "gi",
    "replace": "modern"
  },
  {
    "source": "\\bbreathtaking\\b",
    "flags": "gi",
    "replace": "striking"
  },
  {
    "source": "\\b(?:in\\s+the\\s+heart\\s+of|situated\\s+in\\s+the\\s+heart\\s+of)\\b",
    "flags": "gi",
    "replace": "in"
  },
  {
    "source": "\\bnatural\\s+beauty\\b",
    "flags": "gi",
    "replace": "scenery"
  },
  {
    "source": "\\bdiverse\\s+array\\b",
    "flags": "gi",
    "replace": "range"
  },
  {
    "source": "\\ba\\s+wide\\s+array\\s+of\\b",
    "flags": "gi",
    "replace": "many"
  },
  {
    "source": "\\bexemplif(?:y|ies|ied)\\b",
    "flags": "gi",
    "replace": "shows"
  },
  {
    "source": "\\benhanc(?:e|es|ed|ing)\\b",
    "flags": "gi",
    "replace": "improve"
  },
  {
    "source": "\\bcultivat(?:e|es|ed|ing)\\b",
    "flags": "gi",
    "replace": "build"
  },
  {
    "source": "\\bcommitment\\s+to\\b",
    "flags": "gi",
    "replace": "focus on"
  },
  {
    "source": "\\bprofound\\b",
    "flags": "gi",
    "replace": "deep"
  },
  {
    "source": "\\brich\\s+(?:culture|heritage|tradition)\\b",
    "flags": "gi",
    "replace": "strong"
  },
  {
    "source": "\\bin\\s+connection\\s+with(?:\\s+to)?\\b",
    "flags": "gi",
    "replace": "about"
  },
  {
    "source": "\\bconnected\\s+with\\b",
    "flags": "gi",
    "replace": "linked to"
  },
  {
    "source": "\\bin\\s+association\\s+with\\b",
    "flags": "gi",
    "replace": "with"
  },
  {
    "source": "\\bassociated\\s+with\\b",
    "flags": "gi",
    "replace": "linked to"
  },
  {
    "source": "\\b(?:has|have)\\s+shaped\\s+(?:the\\s+)?(?:conversations|discussions|debate|debates)\\s+about\\b",
    "flags": "gi",
    "replace": "has influenced"
  },
  {
    "source": "\\bvaluable\\s+insights\\b",
    "flags": "gi",
    "replace": "useful details"
  },
  {
    "source": "\\bbased\\s+on\\s+available\\s+information\\b",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bwhile\\s+specific\\s+details\\s+are\\s+(?:limited|scarce)\\b",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bis\\s+not\\s+widely\\s+(?:available|documented|disclosed)\\b",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\b(?:it|It)\\s+should\\s+be\\s+noted\\s+that\\s*",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\b(?:important|crucial|essential)\\s+to\\s+(?:note|remember|recognize|consider|mention)\\s+that\\s*",
    "flags": "gi",
    "replace": ""
  },
  {
    "source": "\\bseamlessly\\s+(?:integrat|blend|combin)\\w*\\b",
    "flags": "gi",
    "replace": "smoothly combines"
  },
  {
    "source": "\\bfoster(?:s|ing|ed)?\\s+a\\s+(?:sense|culture|deeper\\s+understanding)\\b",
    "flags": "gi",
    "replace": "build"
  },
  {
    "source": "\\bunderscore(?:s|d)?\\s+the\\s+(?:importance|need|significance)\\b",
    "flags": "gi",
    "replace": "shows the importance"
  },
  {
    "source": "\\b(?:not\\s+just\\b.{0,60}\\bbut\\s+also\\b)",
    "flags": "gi",
    "replace": "and"
  },
  {
    "source": "\\bit['’]?s\\s+not\\s+just\\b",
    "flags": "gi",
    "replace": "it is more than"
  },
  {
    "source": "\\b(?:unparalleled|unprecedented)\\b",
    "flags": "gi",
    "replace": "rare"
  },
  {
    "source": "\\bconcerns\\s+about\\s+data\\s+privacy\\b",
    "flags": "gi",
    "replace": "worries about data privacy"
  },
  {
    "source": "\\bAI\\s+has\\s+opened\\s+up\\s+new\\b",
    "flags": "gi",
    "replace": "AI has created new"
  },
  // Wikipedia "AI vocabulary" gaps found in the 2026-12-14 source audit
  // (meticulous, garner, align with, deep dive, bolster, valuable, intricate,
  // enduring) plus the blader/humanizer staging tells: one-line closers,
  // staged run-ups, arguing with no one, and talking about the document.
  { "source": "\\bmeticulously\\b", "flags": "gi", "replace": "carefully" },
  { "source": "\\bmeticulous\\b", "flags": "gi", "replace": "careful" },
  { "source": "\\bgarner(?:ed|s|ing)?\\b", "flags": "gi", "replace": "got" },
  { "source": "\\balign(?:s|ed|ing)?\\s+with\\b", "flags": "gi", "replace": "match" },
  { "source": "\\b(?:a\\s+)?deep\\s+dive\\b", "flags": "gi", "replace": "close look" },
  { "source": "\\bbolster(?:ed|s|ing)?\\b", "flags": "gi", "replace": "boost" },
  { "source": "\\bvaluable\\b", "flags": "gi", "replace": "useful" },
  { "source": "\\bintricate\\b", "flags": "gi", "replace": "detailed" },
  { "source": "\\benduring\\b", "flags": "gi", "replace": "lasting" },
  { "source": "\\blet\\s+that\\s+sink\\s+in\\.?\\s*", "flags": "gi", "replace": "" },
  { "source": "\\bthat\\s+is\\s+the\\s+real\\s+win\\.?\\s*", "flags": "gi", "replace": "" },
  { "source": "\\bhere['’]?s\\s+the\\s+thing[:,]?\\s*", "flags": "gi", "replace": "" },
  { "source": "\\bhonestly\\?,?\\s*", "flags": "gi", "replace": "" },
  { "source": "\\bthe\\s+hard\\s+part\\s+is\\b", "flags": "gi", "replace": "what is hard is" },
  { "source": "\\bthis\\s+isn['’]?t\\s+mainly\\s+about\\b", "flags": "gi", "replace": "this is about" },
  { "source": "\\ba\\s+tempting\\s+approach\\s+would\\s+be\\b", "flags": "gi", "replace": "one option is" },
  { "source": "\\bcould\\s+potentially\\b", "flags": "gi", "replace": "could" },
  { "source": "\\bin\\s+this\\s+article,?\\s*", "flags": "gi", "replace": "" },
  { "source": "\\bthis\\s+article\\s+will\\s+", "flags": "gi", "replace": "this " },
  { "source": "\\bthe\\s+following\\s+table\\b", "flags": "gi", "replace": "the table" },
  { "source": "\\bthe\\s+following\\s+section\\b", "flags": "gi", "replace": "the section" },
  { "source": "\\bthe\\s+following\\s+list\\b", "flags": "gi", "replace": "the list" },
  // v39 voice enforcement: mechanical contractions. Applied only by
  // mechanicalClean (output side), never on input. Sentence capitalization
  // is restored afterwards by fixSentenceCapitalization inside cleanLine.
  { "source": "\\bdo\\s+not\\b", "flags": "gi", "replace": "don't" },
  { "source": "\\bdoes\\s+not\\b", "flags": "gi", "replace": "doesn't" },
  { "source": "\\bdid\\s+not\\b", "flags": "gi", "replace": "didn't" },
  { "source": "\\bis\\s+not\\b", "flags": "gi", "replace": "isn't" },
  { "source": "\\bare\\s+not\\b", "flags": "gi", "replace": "aren't" },
  { "source": "\\bwas\\s+not\\b", "flags": "gi", "replace": "wasn't" },
  { "source": "\\bwere\\s+not\\b", "flags": "gi", "replace": "weren't" },
  { "source": "\\bcannot\\b", "flags": "gi", "replace": "can't" },
  { "source": "\\bwill\\s+not\\b", "flags": "gi", "replace": "won't" },
  { "source": "\\bwould\\s+not\\b", "flags": "gi", "replace": "wouldn't" },
  { "source": "\\bcould\\s+not\\b", "flags": "gi", "replace": "couldn't" },
  { "source": "\\bshould\\s+not\\b", "flags": "gi", "replace": "shouldn't" },
  { "source": "\\bhave\\s+not\\b", "flags": "gi", "replace": "haven't" },
  { "source": "\\bhas\\s+not\\b", "flags": "gi", "replace": "hasn't" },
  { "source": "\\bhad\\s+not\\b", "flags": "gi", "replace": "hadn't" },
  { "source": "\\bit\\s+is\\b", "flags": "gi", "replace": "it's" },
  { "source": "\\bthat\\s+is\\b", "flags": "gi", "replace": "that's" },
  { "source": "\\bthere\\s+is\\b", "flags": "gi", "replace": "there's" },
  { "source": "\\bI\\s+am\\b", "flags": "g", "replace": "I'm" },
  { "source": "\\bwe\\s+are\\b", "flags": "gi", "replace": "we're" },
  { "source": "\\byou\\s+are\\b", "flags": "gi", "replace": "you're" },
  { "source": "\\bthey\\s+are\\b", "flags": "gi", "replace": "they're" }
];

const AI_FORMULA_SOURCES = [
  {
    "source": "(?:^|[.!?]\\s+)(?:Furthermore|Moreover|Additionally|Consequently|Ultimately|Notably|Importantly|In conclusion|In summary|To summarize),\\s+",
    "flags": "i",
    "reason": "Connective adverb opener"
  },
  {
    "source": ",\\s+(?:thus\\s+|thereby\\s+)?(?:allowing|enabling|highlighting|ensuring|illustrating|fostering|facilitating|reflecting|demonstrating|showcasing|underscoring|helping)\\b",
    "flags": "i",
    "reason": "Participial -ing tail"
  },
  {
    "source": "\\bnot\\s+(?:only|just|merely)\\s+[^,]+,\\s*but\\s+(?:also\\s+)?",
    "flags": "i",
    "reason": "Not-only-but-also contrast symmetry"
  },
  {
    "source": "\\b(?:rather\\s+than|instead\\s+of)\\s+[a-z]+ing\\b",
    "flags": "i",
    "reason": "Negative contrast staging"
  },
  {
    "source": "\\b(?:serves|stands|acts)\\s+as\\s+(?:an?\\s+)?(?:pivotal|crucial|vital|testament|cornerstone|beacon|reminder|catalyst|basis)\\b",
    "flags": "i",
    "reason": "Copula avoidance with hype noun"
  },
  {
    "source": "(?:^|[.!?]\\s+)(?:In recent years|With the rapid (?:development|growth|advancement)|In today's (?:fast-paced|digital|interconnected|modern) (?:world|landscape|era)|It is (?:essential|crucial|worth noting|important to note) that)\\b",
    "flags": "i",
    "reason": "Formulaic AI opener"
  },
  {
    "source": "—|–",
    "flags": "",
    "reason": "Em-dash signature"
  },
  {
    "source": "\\bdelve(?:s|d|ing)?\\b",
    "flags": "i",
    "reason": "AI buzzword: delve"
  },
  {
    "source": "\\btapestry\\b",
    "flags": "i",
    "reason": "AI buzzword: tapestry"
  },
  {
    "source": "\\btestament\\b",
    "flags": "i",
    "reason": "AI buzzword: testament"
  },
  {
    "source": "\\bpivotal\\b",
    "flags": "i",
    "reason": "AI buzzword: pivotal"
  },
  {
    "source": "\\butiliz(?:e|es|ed|ing)\\b",
    "flags": "i",
    "reason": "Pretentious AI verb: utilize"
  },
  {
    "source": "\\bthe\\s+(?:real\\s+)?goal\\s+is\\b",
    "flags": "i",
    "reason": "Explanatory goal framing"
  },
  {
    "source": "\\bonce\\s+you\\s+(?:combine|pair|integrate|merge)\\b",
    "flags": "i",
    "reason": "Predictable conditional pairing"
  },
  {
    "source": "\\bmental\\s+(?:link|distraction|connection)\\b",
    "flags": "i",
    "reason": "Abstract psychological jargon"
  },
  {
    "source": "\\bphysical\\s+relaxation\\b",
    "flags": "i",
    "reason": "Collocational AI pairing"
  },
  {
    "source": "\\bmisery\\s+of\\s+being\\b",
    "flags": "i",
    "reason": "Abstract poetic nominalization"
  },
  {
    "source": "\\bsignal\\s+to\\s+your\\s+body\\b",
    "flags": "i",
    "reason": "Instructional clichéd phrasing"
  },
  {
    "source": "\\b(?:nuanced|delicate\\s+balance|worth\\s+considering|on\\s+the\\s+other\\s+hand)\\b",
    "flags": "i",
    "reason": "Claude / Anthropic stylistic hedge"
  },
  {
    "source": "\\b(?:ethical\\s+implications|holistic\\s+view|important\\s+to\\s+bear\\s+in\\s+mind)\\b",
    "flags": "i",
    "reason": "Claude / Anthropic didactic framing"
  },
  {
    "source": "\\b(?:here's\\s+a\\s+breakdown|at\\s+its\\s+heart|crucial\\s+to\\s+understand)\\b",
    "flags": "i",
    "reason": "Google Gemini / SynthID formulaic cadence"
  },
  {
    "source": "\\bmultifaceted\\s+(?:nature|approach|landscape)\\b",
    "flags": "i",
    "reason": "AI cliché: multifaceted"
  },
  {
    "source": "\\bharness(?:ing|ed|es)?\\s+the\\s+power\\s+of\\b",
    "flags": "i",
    "reason": "AI cliché: harness the power of"
  },
  {
    "source": "\\bgame[- ]changer(?:s)?\\b",
    "flags": "i",
    "reason": "AI cliché: game-changer"
  },
  {
    "source": "\\ba\\s+myriad\\s+of\\b",
    "flags": "i",
    "reason": "AI stock phrase: myriad of"
  },
  {
    "source": "\\bparadigm\\s+shift\\b",
    "flags": "i",
    "reason": "AI buzzword: paradigm shift"
  },
  {
    "source": "\\bholistic\\s+(?:approach|view|perspective)\\b",
    "flags": "i",
    "reason": "AI cliché: holistic"
  },
  {
    "source": "\\bnavigat(?:e|ing|es|ed)\\s+the\\s+(?:complexities|intricacies)\\b",
    "flags": "i",
    "reason": "AI cliché: navigate complexities"
  },
  {
    "source": "\\b(?:underscores|highlights|emphasizes|illustrates|demonstrates|signifies)\\s+(?:its\\s+|the\\s+|a\\s+)?(?:importance|significance|crucial|vital|pivotal|enduring|lasting|broader|growing|commitment|role|impact|influence|need|value)\\b",
    "flags": "i",
    "reason": "Significance-claiming verb (Wikipedia)"
  },
  {
    "source": "\\b(?:mark(?:s|ed|ing)?\\s+(?:a\\s+|an\\s+)?(?:pivotal|crucial|significant|key|historic|important)\\s+(?:moment|turning\\s+point|milestone|chapter|step|shift|era)|a\\s+(?:pivotal|key)\\s+(?:moment|turning\\s+point))\\b",
    "flags": "i",
    "reason": "Pivotal-moment cliche (Wikipedia)"
  },
  {
    "source": "\\b(?:an?\\s+enduring(?:\\/?lasting)?\\s+(?:legacy|impact|influence|testament)|lasting\\s+(?:legacy|impact|influence)|indelible\\s+mark|deeply\\s+rooted)\\b",
    "flags": "i",
    "reason": "Enduring-legacy cliche (Wikipedia)"
  },
  {
    "source": "\\b(?:reflects?\\s+broader|setting\\s+the\\s+stage\\s+for|symbolizing\\s+its\\s+ongoing|contributing\\s+to\\s+the|key\\s+turning\\s+point|evolving\\s+landscape|focal\\s+point)\\b",
    "flags": "i",
    "reason": "Broader-trends puffery (Wikipedia)"
  },
  {
    "source": "\\b(?:nestled|renowned\\s+for|boasts?|groundbreaking|cutting[-\\s]edge|state[-\\s]of[-\\s]the[-\\s]art|world[-\\s]class|revolutionary|unparalleled|breathtaking)\\b",
    "flags": "i",
    "reason": "Promotional puffery (Wikipedia)"
  },
  {
    "source": "\\b(?:rich|vibrant|dynamic|intricate)\\s+(?:tapestry|mosaic|fabric)\\b",
    "flags": "i",
    "reason": "AI stock metaphor (tapestry/mosaic)"
  },
  {
    "source": "\\b(?:experts\\s+(?:argue|say|note|believe|suggest)|observers\\s+(?:note|say|have\\s+cited)|industry\\s+reports\\s+(?:suggest|indicate)|some\\s+critics\\s+argue|several\\s+(?:sources|publications|studies|outlets))\\b",
    "flags": "i",
    "reason": "Vague attribution (Wikipedia)"
  },
  {
    "source": "\\b(?:it'?s?\\s+(?:worth\\s+noting|important\\s+to\\s+(?:note|remember|recognize|consider|mention))|it\\s+should\\s+be\\s+noted)\\b",
    "flags": "i",
    "reason": "Hedging importance disclaimer (Wikipedia)"
  },
  {
    "source": "\\bdespite\\s+(?:its|these|their)\\s+[^,.]{3,70}(?:challenges|limitations|drawbacks|obstacles)[^.!?]{0,140}(?:continues\\s+to|remains|still|future|prospects|nonetheless)\\b",
    "flags": "i",
    "reason": "Despite-challenges template (Wikipedia)"
  },
  {
    "source": "(?:^|[.!?]\\s+)(?:Overall|In\\s+essence|At\\s+its\\s+core|At\\s+the\\s+end\\s+of\\s+the\\s+day),?\\s+",
    "flags": "i",
    "reason": "Generic conclusion opener (Wikipedia)"
  },
  {
    "source": "\\b(?:plays|played|playing)\\s+a\\s+(?:vital|crucial|pivotal|key|significant|important|central)\\s+role\\s+(?:in|for|as)\\b",
    "flags": "i",
    "reason": "Plays-a-vital-role cliche (Wikipedia)"
  },
  {
    "source": "\\b(?:dive|dives|dived)\\s+into\\b",
    "flags": "i",
    "reason": "AI-favored verb (dive into)"
  },
  {
    "source": "\\blet['’]?s\\s+(?:dive\\s+in|get\\s+started)\\b",
    "flags": "i",
    "reason": "Staged run-up (lets dive in)"
  },
  {
    "source": "\\bdue\\s+to\\s+the\\s+fact\\s+that\\b",
    "flags": "i",
    "reason": "Wordy causal (due to the fact that)"
  },
  {
    "source": "\\b(?:needless\\s+to\\s+say|it\\s+goes\\s+without\\s+saying)\\b",
    "flags": "i",
    "reason": "Filler opener (needless to say)"
  },
  {
    "source": "\\bthe\\s+future\\s+looks\\s+bright\\b",
    "flags": "i",
    "reason": "Optimistic cliché closer"
  },
  {
    "source": "\\b(?:as\\s+an?\\s+AI(?:\\s+language)?\\s+model|I\\s+hope\\s+this\\s+helps)\\b",
    "flags": "i",
    "reason": "Assistant chatter leakage"
  },
  {
    "source": "\\b(?:world[-\\s]class|state[-\\s]of[-\\s]the[-\\s]art|cutting[-\\s]edge|revolutionary|groundbreaking|unparalleled)\\b",
    "flags": "i",
    "reason": "Promotional hyperbole (stylometry)"
  },
  {
    "source": "(?:^|[.!?]\\s+)(?:Here['’]?s\\s+the\\s+thing|Honestly\\?|Let['’]?s\\s+be\\s+honest|Truth\\s+be\\s+told|The\\s+hard\\s+part\\s+is)\\b",
    "flags": "i",
    "reason": "Staged run-up (blader/humanizer)"
  },
  {
    "source": "\\b(?:some\\s+might\\s+say|one\\s+could\\s+argue|critics\\s+might\\s+argue|it\\s+could\\s+be\\s+argued\\s+that)\\b",
    "flags": "i",
    "reason": "Arguing with no one (blader/humanizer)"
  }
];

const STYLOMETRY_PHRASE_SOURCES = [
  {
    "source": "\\bdelve(?:s|d)?\\s+into\\b",
    "flags": "gi",
    "label": "delve into",
    "weight": 1.2
  },
  {
    "source": "\\ba\\s+testament\\s+to\\b",
    "flags": "gi",
    "label": "a testament to",
    "weight": 1.1
  },
  {
    "source": "\\brich\\s+tapestry(?:\\s+of)?\\b",
    "flags": "gi",
    "label": "rich tapestry",
    "weight": 1.3
  },
  {
    "source": "\\bplays?\\s+a\\s+(?:pivotal|crucial|vital|key)\\s+role\\b",
    "flags": "gi",
    "label": "plays a pivotal role",
    "weight": 1
  },
  {
    "source": "\\bin\\s+(?:today'?s|the)\\s+(?:(?:fast-paced|ever-evolving|digital|rapidly\\s+changing)\\s+)*(?:world|landscape|era|environment)\\b",
    "flags": "gi",
    "label": "in todays fast-paced world",
    "weight": 1.4
  },
  {
    "source": "\\bit\\s+is\\s+(?:important|essential|crucial|worth\\s+noting)\\s+to\\s+(?:note|remember|consider|highlight)\\b",
    "flags": "gi",
    "label": "it is important to note",
    "weight": 0.9
  },
  {
    "source": "\\bserve(?:s|d)?\\s+as\\s+a\\s+(?:beacon|reminder|catalyst|cornerstone)\\b",
    "flags": "gi",
    "label": "serves as a beacon",
    "weight": 1.1
  },
  {
    "source": "\\bunderscore(?:s|d)?\\s+the\\s+(?:importance|need|significance)\\b",
    "flags": "gi",
    "label": "underscores the importance",
    "weight": 0.9
  },
  {
    "source": "\\bfoster(?:s|ing|ed)?\\s+a\\s+(?:sense|culture|deeper\\s+understanding)\\b",
    "flags": "gi",
    "label": "fosters a sense",
    "weight": 0.9
  },
  {
    "source": "\\bseamlessly\\s+(?:integrates?|integrated|blends?|combine[sd]?)\\b",
    "flags": "gi",
    "label": "seamlessly integrates",
    "weight": 1
  },
  {
    "source": "\\bnavigat(?:e|ing|es|ed)\\s+the\\s+(?:complexities|intricacies|nuances)\\b",
    "flags": "gi",
    "label": "navigating the complexities",
    "weight": 1
  },
  {
    "source": "\\bmultifaceted\\s+(?:nature|approach|landscape)\\b",
    "flags": "gi",
    "label": "multifaceted nature",
    "weight": 1
  },
  {
    "source": "\\bharness(?:ing|ed|es)?\\s+the\\s+power\\s+of\\b",
    "flags": "gi",
    "label": "harnessing the power of",
    "weight": 1
  },
  {
    "source": "\\ba\\s+myriad\\s+of\\b",
    "flags": "gi",
    "label": "a myriad of",
    "weight": 0.8
  },
  {
    "source": "\\bparadigm\\s+shift\\b",
    "flags": "gi",
    "label": "paradigm shift",
    "weight": 0.9
  },
  {
    "source": "\\bholistic\\s+(?:approach|view|perspective)\\b",
    "flags": "gi",
    "label": "holistic approach",
    "weight": 0.9
  },
  {
    "source": "\\bin\\s+conclusion\\b[,\\s]",
    "flags": "gi",
    "label": "in conclusion",
    "weight": 0.8
  },
  {
    "source": "\\bto\\s+summarize\\b[,\\s]",
    "flags": "gi",
    "label": "to summarize",
    "weight": 0.8
  },
  {
    "source": "\\bultimately\\b[,\\s]",
    "flags": "gi",
    "label": "ultimately,",
    "weight": 0.6
  },
  {
    "source": "\\bfurthermore\\b[,\\s]",
    "flags": "gi",
    "label": "furthermore,",
    "weight": 0.6
  },
  {
    "source": "\\bmoreover\\b[,\\s]",
    "flags": "gi",
    "label": "moreover,",
    "weight": 0.6
  },
  {
    "source": "\\bas\\s+an\\s+AI\\b",
    "flags": "gi",
    "label": "as an AI",
    "weight": 1.5
  },
  {
    "source": "\\bi\\s+hope\\s+this\\s+helps\\b",
    "flags": "gi",
    "label": "I hope this helps",
    "weight": 1.2
  },
  {
    "source": "\\bstands?\\s+as\\s+a\\s+testament\\b",
    "flags": "gi",
    "label": "stands as a testament",
    "weight": 1.1
  },
  {
    "source": "\\bmark(?:s|ing)?\\s+an?\\s+(?:indelible|pivotal|significant|new)\\s+(?:moment|chapter|milestone)\\b",
    "flags": "gi",
    "label": "marking a pivotal moment",
    "weight": 1
  },
  {
    "source": "\\b(?:reflecting|symbolizing|showcasing|underscoring)\\s+(?:the|a|its)\\b",
    "flags": "gi",
    "label": "shallow -ing analysis",
    "weight": 0.9
  },
  {
    "source": "\\b(?:nestled|vibrant|breathtaking)\\b",
    "flags": "gi",
    "label": "sales language",
    "weight": 0.8
  },
  {
    "source": "\\b(?:game[-\\s]changer|game-changing)\\b",
    "flags": "gi",
    "label": "game-changer",
    "weight": 0.9
  },
  {
    "source": "\\b(?:unparalleled|unprecedented)\\b",
    "flags": "gi",
    "label": "unparalleled/unprecedented",
    "weight": 0.7
  },
  {
    "source": "\\b(?:world-class|state-of-the-art|cutting-edge)\\b",
    "flags": "gi",
    "label": "world-class/state-of-the-art",
    "weight": 0.8
  },
  {
    "source": "\\b(?:revolutionary|groundbreaking)\\b",
    "flags": "gi",
    "label": "revolutionary/groundbreaking",
    "weight": 0.6
  },
  {
    "source": "\\b(?:leverag(?:e|ing|ed|es)|utiliz(?:e|ing|ed|es))\\b",
    "flags": "gi",
    "label": "leverage/utilize",
    "weight": 0.8
  },
  {
    "source": "\\bboasts?\\b",
    "flags": "gi",
    "label": "boasts",
    "weight": 0.6
  },
  {
    "source": "\\bit['’]?s\\s+not\\s+just\\b",
    "flags": "gi",
    "label": "its not just X",
    "weight": 0.8
  },
  {
    "source": "\\b(?:not\\s+just\\b.{0,60}\\bbut\\s+also\\b)",
    "flags": "gi",
    "label": "not just X but also Y",
    "weight": 0.8
  },
  {
    "source": "\\bdive(?:s|d)?\\s+into\\b",
    "flags": "gi",
    "label": "dive into",
    "weight": 0.7
  },
  {
    "source": "\\blet['’]?s\\s+(?:dive\\s+in|get\\s+started)\\b",
    "flags": "gi",
    "label": "lets dive in",
    "weight": 0.7
  },
  {
    "source": "\\bin\\s+order\\s+to\\b",
    "flags": "gi",
    "label": "in order to",
    "weight": 0.6
  },
  {
    "source": "\\bdue\\s+to\\s+the\\s+fact\\s+that\\b",
    "flags": "gi",
    "label": "due to the fact that",
    "weight": 0.8
  },
  {
    "source": "\\bit(?:['’]s|\\s+is)\\s+worth\\s+noting\\s+that\\b",
    "flags": "gi",
    "label": "it is worth noting that",
    "weight": 0.8
  },
  {
    "source": "\\b(?:needless\\s+to\\s+say|it\\s+goes\\s+without\\s+saying)\\b",
    "flags": "gi",
    "label": "needless to say",
    "weight": 0.8
  },
  {
    "source": "\\bthe\\s+future\\s+looks\\s+bright\\b",
    "flags": "gi",
    "label": "the future looks bright",
    "weight": 0.9
  },
  {
    "source": "\\b(?:sure\\s+thing!?|great\\s+question!?|happy\\s+to\\s+help)\\b",
    "flags": "gi",
    "label": "assistant chatter",
    "weight": 0.6
  },
  // v39: collocations Copyleaks' explain API flagged in our output with their
  // AI/human corpus frequency ratios (336x, 871x, 16x, 15x). Detection-only
  // weights for the gauge; the first two are also in BANNED_PATTERNS.
  {
    "source": "\\bconcerns\\s+about\\s+data\\s+privacy\\b",
    "flags": "gi",
    "label": "concerns about data privacy",
    "weight": 1.5
  },
  {
    "source": "\\bAI\\s+has\\s+opened\\s+up\\b",
    "flags": "gi",
    "label": "AI has opened up",
    "weight": 1.3
  },
  {
    "source": "\\bopens?\\s+new\\s+ways\\s+to\\b",
    "flags": "gi",
    "label": "opens new ways to",
    "weight": 1.1
  },
  {
    "source": "\\bthese\\s+tools\\s+(?:track|monitor|provide|offer)\\b",
    "flags": "gi",
    "label": "these tools + generic verb",
    "weight": 1.2
  }
];

const NARRATIVE_SIGNAL_SOURCES = [
  {
    "source": "\\b(?:the\\s+(?:story|narrative|passage|text|essay)\\s+(?:shows|demonstrates|illustrates|reveals|proves|conveys|highlights)|what\\s+(?:this|it)\\s+(?:really\\s+)?(?:shows|means|demonstrates)|the\\s+(?:point|moral|lesson|message|theme)\\s+(?:here|of\\s+this)\\s+(?:is|was))\\b",
    "flags": "i",
    "reason": "Explicit theme/moral statement (StoryScope)"
  },
  {
    "source": "\\b(?:ultimately|in\\s+the\\s+end|at\\s+its\\s+core),?\\s+(?:this|it|the\\s+story)\\s+(?:shows|proves|demonstrates|reveals|teaches)\\b",
    "flags": "i",
    "reason": "Moralizing closer (StoryScope)"
  },
  {
    "source": "\\b(?:it\\s+is\\s+(?:important|worth)\\s+to\\s+(?:understand|recognize|realize)|we\\s+(?:must|should)\\s+(?:remember|understand|recognize)|one\\s+(?:might|could)\\s+(?:argue|say))\\b",
    "flags": "i",
    "reason": "Narrator thematic commentary (StoryScope)"
  },
  {
    "source": "\\b(?:a\\s+testament\\s+to|stands\\s+as\\s+proof\\s+of|symbolizes?|represents?)\\s+(?:the\\s+)?(?:enduring|timeless|universal|profound|deep)\\b",
    "flags": "i",
    "reason": "Abstract thematic assertion (StoryScope)"
  },
  {
    "source": "\\b(?:delve|delves|delved|delving)\\s+into\\s+(?:the\\s+)?(?:depths|heart|essence|nature|soul)\\b",
    "flags": "i",
    "reason": "Depth-seeking cliché (StoryScope)"
  }
];

function compileBanned(list) {
  return list.map(p => ({ pattern: new RegExp(p.source, p.flags), replace: p.replace }));
}
function compileFormulas(list) {
  return list.map(p => ({ regex: new RegExp(p.source, p.flags), reason: p.reason }));
}
function compileStylometry(list) {
  return list.map(p => ({ regex: new RegExp(p.source, p.flags), label: p.label, weight: p.weight }));
}
function compileNarrative(list) {
  return list.map(p => ({ regex: new RegExp(p.source, p.flags), reason: p.reason }));
}

module.exports = {
  BANNED_PATTERN_SOURCES,
  AI_FORMULA_SOURCES,
  STYLOMETRY_PHRASE_SOURCES,
  NARRATIVE_SIGNAL_SOURCES,
  compileBanned,
  compileFormulas,
  compileStylometry,
  compileNarrative
};
