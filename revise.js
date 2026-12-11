/* Cards come from two places: each subject's glossary.json, and ```cards blocks inside lessons. */
const STORE = 'studyguide-cards';
const INTERVALS = [0, 1, 3, 7, 14, 30];          // days until the next review, by Leitner box (1 to 5)
const $ = id => document.getElementById(id);
const today = () => Math.floor(Date.now() / 864e5);
const md = s => render(s, {});

let progress = {};
try { progress = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) {}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(progress)); } catch (e) {} };

let tree = [], deck = [], mode = 'flash';

(async function init() {
  tree = await (await fetch('content/index.json')).json();
  $('subject').innerHTML = '<option value="all">All subjects</option>' + tree.map(s => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('');
  const want = new URLSearchParams(location.search).get('s');
  if (want && tree.some(s => s.id === want)) $('subject').value = want;
  $('subject').addEventListener('change', buildDeck);
  $('tab-flash').addEventListener('click', () => setMode('flash'));
  $('tab-quiz').addEventListener('click', () => setMode('quiz'));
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
  const add = (s, front, back, src) => { const cid = hash(s.id + '|' + front); if (!found.has(cid)) found.set(cid, { id: cid, front, back, src, color: s.color }); };

  await Promise.all(subjects.map(async s => {
    if (s.glossary) {
      try {
        const g = await (await fetch(s.glossary)).json();
        for (const e of Object.values(g)) if (e.term && e.def) add(s, e.term, e.def + (e.more ? '\n\n' + e.more : ''), s.title + ' glossary');
      } catch (e) { /* no glossary */ }
    }
    await Promise.all(lessonsOf(s.children).map(async l => {
      try {
        const text = await (await fetch(l.file)).text();
        for (const m of text.matchAll(/```cards[^\n]*\n([\s\S]*?)```/g))
          for (const [q, a] of parseCardLines(m[1])) add(s, q, a, l.title);
      } catch (e) { /* skip */ }
    }));
  }));
  deck = [...found.values()];
  start();
}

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
    $('stage').innerHTML = '<p>No cards yet. Add a <code>cards</code> block to a lesson (Cards button in the designer) or glossary entries to this subject.</p>';
    return;
  }
  mode === 'flash' ? startFlash(false) : startQuiz();
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const sourceLine = c => `<div class="fc-src" style="--c:${c.color}">${esc(c.src)}</div>`;

/* ---------- Flashcards with spaced repetition (Leitner boxes) ---------- */
let queue = [], cur = null;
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
  const typed = $('typeit').checked;
  $('stage').innerHTML = sourceLine(cur) + `<div class="fc-q">${md(cur.front)}</div>` +
    (typed ? '<textarea id="ans" rows="2" placeholder="Type your answer, then reveal"></textarea>' : '') +
    '<p><button class="btn primary" id="reveal">Reveal answer</button></p>' +
    `<div id="back" hidden><div class="fc-a">${md(cur.back)}</div>
       <p><button class="btn" id="again">Again</button> <button class="btn primary" id="good">Got it</button></p></div>`;
  const ans = $('ans');
  if (ans) ans.focus();
  $('reveal').addEventListener('click', () => { $('reveal').parentElement.hidden = true; $('back').hidden = false; });
  $('again').addEventListener('click', () => rate(false));
  $('good').addEventListener('click', () => rate(true));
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

function startQuiz() {
  $('stats').textContent = '';
  if (deck.length < 2) { $('stage').innerHTML = '<p>You need at least 2 cards for a quiz.</p>'; return; }
  qs = shuffle(deck.slice()).slice(0, 10);
  qi = 0; score = 0; missed = [];
  nextQuestion();
}
function nextQuestion() {
  if (qi >= qs.length) return finishQuiz();
  const c = qs[qi];
  const wrong = shuffle(deck.filter(d => d.id !== c.id && d.back !== c.back)).slice(0, 3);
  const options = shuffle([c, ...wrong]);
  $('stats').textContent = `Question ${qi + 1} of ${qs.length}`;
  $('stage').innerHTML = sourceLine(c) + `<div class="fc-q">${md(c.front)}</div>` +
    options.map((o, i) => `<button class="opt" data-i="${i}">${md(o.back)}</button>`).join('') +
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
    (missed.length ? '<p>Missed cards are now due in your flashcards:</p>' + missed.map(c => `<div class="miss">${md(c.front)}<div class="fc-a">${md(c.back)}</div></div>`).join('') : '<p>Perfect.</p>') +
    '<p><button class="btn primary" id="again-quiz">New quiz</button> <button class="btn" id="to-flash">Go to flashcards</button></p>';
  $('again-quiz').addEventListener('click', startQuiz);
  $('to-flash').addEventListener('click', () => setMode('flash'));
}
