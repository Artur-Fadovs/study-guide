const $ = id => document.getElementById(id);
const slug = s => s.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const DRAFT_KEY = 'studyguide-editor';

let tree = [];
let glossary = {};
let currentFile = null;          // set when an existing lesson is opened

const ta = $('md');
const sub = () => tree.find(s => s.id === $('subject').value);
const subjectDir = s => s.glossary ? s.glossary.replace(/\/[^/]*$/, '') : 'content/' + s.id;

(async function init() {
  tree = await (await fetch('content/index.json')).json();
  $('subject').innerHTML = tree.map(s => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('');
  restoreDraft();
  await changeSubject();
  ['subject', 'unit', 'topic', 'title'].forEach(id => $(id).addEventListener('input', () => { saveDraft(); updateSave(); }));
  $('subject').addEventListener('change', async () => { currentFile = null; $('existing').value = ''; await changeSubject(); });
  $('existing').addEventListener('change', openExisting);
  ta.addEventListener('input', () => { saveDraft(); schedule(); });
  ta.addEventListener('keydown', ev => {
    if (ev.ctrlKey && ev.key === 'b') { ev.preventDefault(); wrap('**', '**', 'bold'); }
    if (ev.ctrlKey && ev.key === 'i') { ev.preventDefault(); wrap('*', '*', 'italic'); }
  });
  setupToolbar();
  setupSavePanel();
  setupGlossaryHelper();
})();

async function changeSubject() {
  const s = sub();
  glossary = {};
  if (s.glossary) {
    try {
      const raw = await (await fetch(s.glossary)).json();
      glossary = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase(), v]));
    } catch (e) { /* no glossary yet */ }
  }
  document.body.style.setProperty('--c', s.color);
  $('preview').style.setProperty('--c', s.color);
  $('units').innerHTML = s.children.map(u => `<option value="${esc(u.title)}">`).join('');
  $('topics').innerHTML = s.children.flatMap(u => u.children).map(t => `<option value="${esc(t.title)}">`).join('');
  $('existing').innerHTML = '<option value="">New lesson</option>' + lessonsOf(s.children, []).map(l =>
    `<option value="${esc(l.file)}">${esc(l.path.join(' › '))}</option>`).join('');
  schedule(); updateSave();
}
function lessonsOf(nodes, path) {
  return nodes.flatMap(n => n.file ? [{ file: n.file, path: [...path, n.title] }] : lessonsOf(n.children, [...path, n.title]));
}

async function openExisting() {
  const f = $('existing').value;
  if (!f) { currentFile = null; return; }
  const res = await fetch(f);
  if (!res.ok) return;
  ta.value = await res.text();
  currentFile = f;
  const trail = findTrail(tree, f, []);
  $('unit').value = trail[1] ? trail[1].title : '';
  $('topic').value = trail[2] ? trail[2].title : '';
  $('title').value = trail[trail.length - 1].title;
  schedule(); updateSave();
}

/* ---------- Live preview ---------- */
let timer;
function schedule() { clearTimeout(timer); timer = setTimeout(update, 150); }
function update() {
  const p = $('preview');
  p.innerHTML = render(ta.value, glossary, { lang: sub().lang });
  highlightCode(p);
  setupGlossary(p, glossary);
}

/* ---------- Toolbar ---------- */
function wrap(before, after, placeholder) {
  const s = ta.selectionStart, e = ta.selectionEnd;
  const sel = ta.value.slice(s, e) || placeholder || '';
  ta.setRangeText(before + sel + after, s, e, 'select');
  ta.focus(); saveDraft(); schedule();
}
function setupToolbar() {
  $('toolbar').querySelectorAll('button[data-b]').forEach(b => b.addEventListener('click', () =>
    wrap(b.dataset.b.replace(/\\n/g, '\n').replace(/\\\\/g, '\\'), (b.dataset.a || '').replace(/\\n/g, '\n'), b.dataset.p)));
  $('code').addEventListener('click', () => wrap('\n```' + $('lang').value + '\n', '\n```\n', 'code here'));
}

/* ---------- Draft autosave (this browser only) ---------- */
function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ md: ta.value, subject: $('subject').value, unit: $('unit').value, topic: $('topic').value, title: $('title').value })); } catch (e) {}
}
function restoreDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (!d) return;
    ta.value = d.md || '';
    if (tree.some(s => s.id === d.subject)) $('subject').value = d.subject;
    $('unit').value = d.unit || ''; $('topic').value = d.topic || ''; $('title').value = d.title || '';
  } catch (e) {}
}

/* ---------- Save panel ---------- */
function titleOf() {
  if ($('title').value.trim()) return $('title').value.trim();
  const m = ta.value.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : 'untitled';
}
function pathOf() {
  return currentFile || `${subjectDir(sub())}/${slug($('unit').value) || 'unit'}/${slug(titleOf())}.md`;
}
function updateSave() {
  $('path').textContent = pathOf();
  const s = sub(), title = titleOf(), unit = $('unit').value.trim() || 'Unit', topic = $('topic').value.trim() || 'Topic';
  const found = currentFile && findTrail([s], currentFile, []);
  if (found) {
    $('where').textContent = 'This lesson is already listed in content/index.json. Replace the file, and delete its "draft": true line if it has one.';
    $('entry').textContent = '';
    return;
  }
  const lesson = { id: slug(title), title, file: pathOf() };
  const u = s.children.find(x => slug(x.title) === slug(unit));
  const t = u && u.children.find(x => slug(x.title) === slug(topic));
  let obj;
  if (t) { $('where').textContent = `Paste into the "children" list of the topic "${t.title}" in content/index.json:`; obj = lesson; }
  else if (u) { $('where').textContent = `Paste into the "children" list of the unit "${u.title}" in content/index.json:`; obj = { id: slug(topic), title: topic, children: [lesson] }; }
  else { $('where').textContent = `Paste into the "children" list of the subject "${s.title}" in content/index.json:`; obj = { id: slug(unit), title: unit, children: [{ id: slug(topic), title: topic, children: [lesson] }] }; }
  $('entry').textContent = JSON.stringify(obj, null, 2);
}
function setupSavePanel() {
  ta.addEventListener('input', updateSave);
  $('download').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ta.value], { type: 'text/markdown' }));
    a.download = pathOf().split('/').pop();
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('copy-entry').addEventListener('click', () => navigator.clipboard.writeText($('entry').textContent));
  updateSave();
}

/* ---------- Glossary helper ---------- */
const GFIELDS = ['term', 'article', 'gender', 'type', 'pron', 'ipa', 'pron_uk', 'def', 'def_uk', 'more', 'more_uk', 'example'];
function setupGlossaryHelper() {
  const build = () => {
    const key = $('g-key').value.trim().toLowerCase();
    if (!key) { $('g-out').textContent = ''; return; }
    const e = {};
    for (const f of GFIELDS) {
      const v = $('g-' + f).value.trim();
      if (v) e[f] = v;
    }
    if (!e.term) e.term = key;
    // keep "term" first
    const ordered = Object.fromEntries(GFIELDS.filter(f => e[f]).map(f => [f, e[f]]));
    $('g-out').textContent = JSON.stringify({ [key]: ordered }, null, 2).replace(/^\{\n|\n\}$/g, '');
  };
  ['g-key', ...GFIELDS.map(f => 'g-' + f)].forEach(id => $(id).addEventListener('input', build));
  $('g-copy').addEventListener('click', () => navigator.clipboard.writeText($('g-out').textContent));
}
