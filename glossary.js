const $ = id => document.getElementById(id);
const PREFS = 'studyguide-prefs';          // shared with the revise page (definition language)
let subjects = [];
const data = new Map();                    // subject id -> glossary entries

(async function init() {
  const tree = await (await fetch('content/index.json')).json();
  subjects = tree.filter(s => s.glossary);
  $('subject').innerHTML = '<option value="all">All subjects</option>' + subjects.map(s => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('');
  const want = new URLSearchParams(location.search).get('s');
  if (want && subjects.some(s => s.id === want)) $('subject').value = want;
  try { $('deflang').value = JSON.parse(localStorage.getItem(PREFS) || '{}').deflang || 'en'; } catch (e) {}

  await Promise.all(subjects.map(async s => {
    try { data.set(s.id, Object.values(await (await fetch(s.glossary)).json())); }
    catch (e) { data.set(s.id, []); }
  }));

  $('subject').addEventListener('change', draw);
  $('search').addEventListener('input', draw);
  $('deflang').addEventListener('change', () => {
    try { localStorage.setItem(PREFS, JSON.stringify({ ...JSON.parse(localStorage.getItem(PREFS) || '{}'), deflang: $('deflang').value })); } catch (e) {}
    draw();
  });
  draw();
})();

function definitionLines(e, l) {
  const en = [[e.def, 'gdef'], [e.more, 'gmore']], uk = [[e.def_uk, 'gdef uk'], [e.more_uk, 'gmore uk']];
  const hasUk = e.def_uk || e.more_uk;
  const lines = l === 'uk' && hasUk ? uk : l === 'both' ? [...en, ...uk] : en;
  return lines.filter(([t]) => t).map(([t, c]) => `<p class="${c}">${esc(t)}</p>`).join('');
}

function card(e, s, l) {
  const gk = genderKey(e.gender);
  const say = s.lang ? ` <button class="say" type="button" data-say="${esc(withArticle(e))}" data-lang="${esc(s.lang)}" title="Listen" aria-label="Listen">🔊</button>` : '';
  const meta = [GENDER_NAMES[gk], e.type, pronLine(e)].filter(Boolean).join('  ·  ');
  return `<article class="gcard${gk ? ' g-' + gk : ''}">
    <h3>${esc(withArticle(e))}${say}</h3>
    ${meta ? `<div class="gmeta">${esc(meta)}</div>` : ''}
    ${definitionLines(e, l)}
    ${e.example ? `<p class="gex">${esc(e.example)}</p>` : ''}
  </article>`;
}

function draw() {
  const sel = $('subject').value, q = $('search').value.trim().toLowerCase(), l = $('deflang').value;
  let total = 0, html = '';
  for (const s of subjects.filter(s => sel === 'all' || s.id === sel)) {
    const items = (data.get(s.id) || [])
      .filter(e => !q || JSON.stringify(Object.values(e)).toLowerCase().includes(q))
      .sort((a, b) => (a.term || '').localeCompare(b.term || '', undefined, { sensitivity: 'base' }));
    if (!items.length) continue;
    total += items.length;
    html += `<section class="gsec" style="--c:${esc(s.color)}"><h2>${esc(s.title)} <span class="hint">${items.length}</span></h2>
      <div class="ggrid">${items.map(e => card(e, s, l)).join('')}</div></section>`;
  }
  $('list').innerHTML = html || '<p>No words found.</p>';
  $('count').textContent = total + (total === 1 ? ' word' : ' words');
}
