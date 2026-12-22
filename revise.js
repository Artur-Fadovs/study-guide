/* Cards come from two places: each subject's glossary.json, and ```cards blocks inside lessons. */
const STORE = 'studyguide-cards';
const PREFS = 'studyguide-prefs';
const INTERVALS = [0, 1, 3, 7, 14, 30];          // days until the next review, by Leitner box (1 to 5)
const $ = id => document.getElementById(id);
const today = () => Math.floor(Date.now() / 864e5);
const md = s => render(s, {});

let progress = {};
try { progress = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) {}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(progress)); } catch (e) {} };

let prefs = { src: 'all', deflang: 'en', typeit: false };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS) || '{}')); } catch (e) {}
function savePrefs() {
  prefs = { src: $('source').value, deflang: $('deflang').value, typeit: $('typeit').checked };
  try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch (e) {}
}

let tree = [], allCards = [], deck = [], mode = 'flash';

(async function init() {
  tree = await (await fetch('content/index.json')).json();
  $('subject').innerHTML = '<option value="all">All subjects</option>' + tree.map(s => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('');
  const want = new URLSearchParams(location.search).get('s');
  if (want && tree.some(s => s.id === want)) $('subject').value = want;
  $('source').value = prefs.src; $('deflang').value = prefs.deflang; $('typeit').checked = prefs.typeit;

  $('subject').addEventListener('change', buildDeck);
  $('source').addEventListener('change', () => { savePrefs(); applyFilter(); start(); });
  $('deflang').addEventListener('change', () => {
    savePrefs();
    if (mode === 'flash' && cur) showCard(revealed);
    else if (mode === 'quiz') startQuiz();
  });
  // Takes effect on the card that is on screen right now, not only the next one.
  $('typeit').addEventListener('change', () => { savePrefs(); if (mode === 'flash' && cur && !revealed) showCard(false); });
  $('tab-flash').addEventListener('click', () => setMode('flash'));
  $('tab-quiz').addEventListener('click', () => setMode('quiz'));
  $('anki').addEventListener('click', exportAnki);
  buildDeck();
})();

/* ---------- Building the deck ---------- */
const lessonsOf = nodes => nodes.flatMap(n => n.file ? (n.draft ? [] : [n]) : lessonsOf(n.children));
function hash(str) { let h = 5381; for (const c of str) h = ((h << 5) + h + c.charCodeAt(0)) | 0; return 'c' + (h >>> 0).toString(36); }

async function buildDeck() {
  $('stage').textContent = 'Loading…';
  const id = $('subject').value;
  const subjects = id === 'all' ? tree : tree.filter(s => s.id === id);
  const found = new Map();
  const add = (s, card) => {
    const cid = hash(s.id + '|' + card.front);
    if (!found.has(cid)) found.set(cid, { id: cid, subject: s.id, color: s.color, lang: s.lang, subjectTitle: s.title, ...card });
  };

  await Promise.all(subjects.map(async s => {
    if (s.glossary) {
      try {
        const g = await (await fetch(s.glossary)).json();
        for (const e of Object.values(g)) if (e.term && e.def) add(s, { front: e.term, entry: e, kind: 'gloss', src: s.title + ' glossary' });
      } catch (e) { /* no glossary */ }
    }
    await Promise.all(lessonsOf(s.children).map(async l => {
      try {
        const text = await (await fetch(l.file)).text();
        for (const m of text.matchAll(/```cards[^\n]*\n([\s\S]*?)```/g))
          for (const [q, a] of parseCardLines(m[1])) add(s, { front: q, back: a, kind: 'card', src: l.title });
      } catch (e) { /* skip */ }
    }));
  }));
  allCards = [...found.values()];
  applyFilter();
  start();
}
function applyFilter() {
  const f = $('source').value;
  deck = allCards.filter(c => f === 'all' || c.kind === f);
}

// Glossary cards build their back from the entry, so the definition language can change on the fly.
function backOf(c) {
  if (!c.entry) return c.back;
  const e = c.entry, l = $('deflang').value;
  const en = [e.def, e.more].filter(Boolean).join('\n\n');
  const uk = [e.def_uk, e.more_uk].filter(Boolean).join('\n\n');
  if (l === 'uk' && uk) return uk;
  if (l === 'both' && uk) return en + '\n\n' + uk;
  return en;
}
const sayBtn = c => (c.kind === 'gloss' && c.lang)
  ? ` <button class="say" type="button" data-say="${esc(c.entry ? withArticle(c.entry) : c.front)}" data-lang="${esc(c.lang)}" title="Listen" aria-label="Listen">🔊</button>` : '';
const sourceLine = c => `<div class="fc-src" style="--c:${c.color}">${esc(c.src)}</div>`;

function setMode(m) {
  mode = m;
  $('tab-flash').classList.toggle('on', m === 'flash');
  $('tab-quiz').classList.toggle('on', m === 'quiz');
  start();
}
function start() {
  $('typeit-wrap').hidden = mode !== 'flash';
  if (!deck.length) {
    $('stats').textContent = '';
    $('stage').innerHTML = '<p>No cards here yet. Add glossary entries, or a <code>cards</code> block to a lesson (Cards button in the designer).</p>';
    return;
  }
  mode === 'flash' ? startFlash(false) : startQuiz();
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------- Flashcards with spaced repetition (Leitner boxes) ---------- */
let queue = [], cur = null, revealed = false;
const isDue = c => !progress[c.id] || progress[c.id].due <= today();

function startFlash(all) {
  queue = shuffle(all ? deck.slice() : deck.filter(isDue));
  nextCard();
}
function stats() {
  const learned = deck.filter(c => progress[c.id] && progress[c.id].box >= 4).length;
  $('stats').textContent = `Due today: ${deck.filter(isDue).length}  ·  Learned: ${learned} of ${deck.length}`;
}
function nextCard() {
  stats();
  cur = queue.shift();
  if (!cur) return finishedFlash();
  showCard(false);
}
function showCard(revealNow) {
  revealed = false;
  const pron = cur.entry ? entryMeta(cur.entry) : '';
  $('stage').innerHTML = sourceLine(cur) + `<div class="fc-q">${md(cur.front)}${sayBtn(cur)}</div>` +
    ($('typeit').checked ? '<textarea id="ans" rows="2" placeholder="Type your answer, then reveal"></textarea>' : '') +
    '<p id="reveal-row"><button class="btn primary" id="reveal">Reveal answer</button></p>' +
    `<div id="back" hidden>${pron ? `<div class="fc-pron">${esc(pron)}</div>` : ''}<div class="fc-a">${md(backOf(cur))}</div>
       <p><button class="btn" id="again">Again</button> <button class="btn primary" id="good">Got it</button></p></div>`;
  if ($('ans')) $('ans').focus();
  $('reveal').addEventListener('click', revealCard);
  $('again').addEventListener('click', () => rate(false));
  $('good').addEventListener('click', () => rate(true));
  if (revealNow) revealCard();
}
function revealCard() {
  revealed = true;
  const typed = $('ans') ? $('ans').value.trim() : '';
  $('reveal-row').hidden = true;
  $('back').hidden = false;
  if (typed) $('back').insertAdjacentHTML('afterbegin', `<div class="fc-yours">Your answer: ${esc(typed)}</div>`);
}
function rate(good) {
  const box = progress[cur.id] ? progress[cur.id].box : 0;
  if (good) { const nb = Math.min(5, box + 1); progress[cur.id] = { box: nb, due: today() + INTERVALS[nb] }; }
  else { progress[cur.id] = { box: 1, due: today() }; queue.push(cur); }      // see it again this session
  save();
  nextCard();
}
function finishedFlash() {
  const soonest = Math.min(...deck.map(c => progress[c.id] ? progress[c.id].due : today())) - today();
  $('stage').innerHTML = '<h2>All caught up</h2>' +
    (soonest > 0 ? `<p>Your next review is in ${soonest} day${soonest === 1 ? '' : 's'}.</p>` : '') +
    '<p><button class="btn" id="all">Practise everything anyway</button></p>';
  $('all').addEventListener('click', () => startFlash(true));
}

/* ---------- Quiz (multiple choice) ---------- */
let qs = [], qi = 0, score = 0, missed = [];

// Wrong answers come from the same subject (and, where possible, the same kind of card),
// so you can't pick the right answer just by spotting which one belongs to another subject.
function distractors(c) {
  const seen = new Set([backOf(c)]), out = [];
  const pool = shuffle(deck.filter(d => d.id !== c.id && d.subject === c.subject));
  pool.sort((a, b) => (b.kind === c.kind) - (a.kind === c.kind));
  for (const d of pool) {
    const t = backOf(d);
    if (!seen.has(t)) { seen.add(t); out.push(d); if (out.length === 3) break; }
  }
  return out;
}
function startQuiz() {
  $('stats').textContent = '';
  qs = shuffle(deck.slice()).filter(c => distractors(c).length > 0).slice(0, 10);
  if (!qs.length) { $('stage').innerHTML = '<p>A quiz needs at least 2 different cards in the same subject.</p>'; return; }
  qi = 0; score = 0; missed = [];
  nextQuestion();
}
function nextQuestion() {
  if (qi >= qs.length) return finishQuiz();
  const c = qs[qi];
  const options = shuffle([c, ...distractors(c)]);
  $('stats').textContent = `Question ${qi + 1} of ${qs.length}`;
  $('stage').innerHTML = sourceLine(c) + `<div class="fc-q">${md(c.front)}${sayBtn(c)}</div>` +
    options.map((o, i) => `<button class="opt" data-i="${i}">${md(backOf(o))}</button>`).join('') +
    '<p><button class="btn primary" id="next" hidden>Next</button></p>';
  document.querySelectorAll('.opt').forEach(btn => btn.addEventListener('click', () => {
    const picked = options[+btn.dataset.i];
    document.querySelectorAll('.opt').forEach((b, i) => {
      b.disabled = true;
      if (options[i] === c) b.classList.add('right');
    });
    if (picked === c) score++;
    else { btn.classList.add('wrong'); missed.push(c); progress[c.id] = { box: 1, due: today() }; save(); }
    $('next').hidden = false;
    $('next').focus();
  }));
  $('next').addEventListener('click', () => { qi++; nextQuestion(); });
}
function finishQuiz() {
  $('stats').textContent = '';
  $('stage').innerHTML = `<h2>Score: ${score} / ${qs.length}</h2>` +
    (missed.length ? '<p>Missed cards are now due in your flashcards:</p>' + missed.map(c => `<div class="miss">${md(c.front)}<div class="fc-a">${md(backOf(c))}</div></div>`).join('') : '<p>Perfect.</p>') +
    '<p><button class="btn primary" id="again-quiz">New quiz</button> <button class="btn" id="to-flash">Go to flashcards</button></p>';
  $('again-quiz').addEventListener('click', startQuiz);
  $('to-flash').addEventListener('click', () => setMode('flash'));
}

/* ---------- Export for Anki ---------- */
// Tab-separated file with Anki's import headers (recent Anki versions read them automatically).
function ankiText(s) {
  return esc(s)
    .replace(/\$\$([\s\S]+?)\$\$/g, '\\[$1\\]')                               // display maths
    .replace(/(?<![\\$])\$(?=\S)([^$\n]*?\S)\$(?!\d)/g, '\\($1\\)')           // inline maths
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\t/g, ' ')
    .replace(/\n/g, '<br>');
}
function exportAnki() {
  if (!deck.length) return;
  const rows = deck.map(c => {
    const e = c.entry;
    const front = e ? withArticle(e) : c.front;
    const back = e
      ? [[GENDER_NAMES[genderKey(e.gender)], pronLine(e)].filter(Boolean).join('  ·  '), backOf(c), e.example && 'Example: ' + e.example].filter(Boolean).join('\n\n')
      : c.back;
    const tags = c.subjectTitle.replace(/\s+/g, '_') + ' ' + (c.kind === 'gloss' ? 'glossary' : 'lesson_cards');
    return [ankiText(front), ankiText(back), tags].join('\t');
  });
  const text = '#separator:tab\n#html:true\n#tags column:3\n' + rows.join('\n') + '\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = 'anki-' + $('subject').value + '.txt';
  a.click();
  URL.revokeObjectURL(a.href);
}
