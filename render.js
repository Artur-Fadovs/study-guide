/* Shared by lesson.js, editor.js and revise.js: Markdown + maths + glossary + code + cards. */

// marked would mangle LaTeX (underscores, backslashes), so maths, glossary terms and ```cards blocks
// are swapped for placeholders before parsing and put back afterwards. Code is left untouched.
function render(md, glossary, opts) {
  opts = opts || {};
  const stash = [];
  const keep = (html, block) => { stash.push({ html, block }); return '@@S' + (stash.length - 1) + '@@'; };

  const parts = md.split(/(```[\s\S]*?```|`[^`\n]*`)/);     // odd indexes are code
  const text = parts.map((p, i) => {
    if (i % 2) return /^```cards/.test(p) ? keep(cardsHtml(p, glossary, opts), true) : p;
    return p
      .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => keep(math(m, true), true))
      .replace(/(?<![\\$])\$(?=\S)([^$\n]*?\S)\$(?!\d)/g, (_, m) => keep(math(m, false), false))
      .replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (whole, shown, key) => {
        const k = (key || shown).trim().toLowerCase();
        if (!glossary[k]) return whole;                      // unknown term stays visible so you notice
        const say = opts.lang
          ? '<button class="say" type="button" data-say="' + esc(shown.trim()) + '" data-lang="' + esc(opts.lang) + '" title="Listen" aria-label="Listen">🔊</button>'
          : '';
        return keep('<span class="term" tabindex="0" role="button" data-key="' + esc(k) + '"' + (genderKey(glossary[k].gender) ? ' data-g="' + genderKey(glossary[k].gender) + '"' : '') + '>' + esc(shown.trim()) + '</span>' + say, false);
      });
  }).join('');

  return marked.parse(text)
    .replace(/<p>@@S(\d+)@@<\/p>/g, (m, i) => stash[i].block ? stash[i].html : m)
    .replace(/@@S(\d+)@@/g, (m, i) => stash[i].html);
}

function math(src, display) {
  if (typeof katex === 'undefined') return esc(src);
  return katex.renderToString(src.trim(), { displayMode: display, throwOnError: false });
}
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ---------- Review cards: lines of "Question :: Answer" inside a ```cards block ---------- */
function parseCardLines(body) {
  return body.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const i = l.indexOf(' :: ');
    return i < 0 ? null : [l.slice(0, i).trim(), l.slice(i + 4).trim()];
  }).filter(Boolean);
}
function cardsHtml(block, glossary, opts) {
  const body = block.replace(/^```cards[^\n]*\n?/, '').replace(/```$/, '');
  const inline = s => render(s, glossary, opts).replace(/^<p>|<\/p>\s*$/g, '');
  return '<div class="qa"><div class="qa-title">Test yourself</div>' +
    parseCardLines(body).map(([q, a]) =>
      '<details><summary>' + inline(q) + '</summary><div class="qa-a">' + inline(a) + '</div></details>').join('') +
    '</div>';
}

/* ---------- Code blocks ---------- */
function highlightCode(root) {
  if (typeof hljs === 'undefined') return;
  root.querySelectorAll('pre code').forEach(el => hljs.highlightElement(el));
}
function addCopyButtons(root) {
  root.querySelectorAll('pre').forEach(pre => {
    const btn = document.createElement('button');
    btn.className = 'copy';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(pre.querySelector('code').innerText);
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = 'Copy'), 1500);
    });
    pre.append(btn);
  });
}

/* ---------- Glossary popup (safe to call again after every re-render) ---------- */
let glossPop = null;
function setupGlossary(root, glossary) {
  if (!glossPop) {
    glossPop = document.createElement('div');
    glossPop.className = 'gloss-pop';
    glossPop.setAttribute('role', 'tooltip');
    glossPop.hidden = true;
    document.body.append(glossPop);
    const hide = () => { glossPop.hidden = true; };
    document.addEventListener('click', hide);
    document.addEventListener('scroll', hide, { passive: true, capture: true });
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape') hide(); });
  }
  const pop = glossPop;
  const line = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; return d; };

  const show = el => {
    const e = glossary[el.dataset.key];
    if (!e) return;
    const gk = genderKey(e.gender);
    const meta = [GENDER_NAMES[gk], e.type, pronLine(e)].filter(Boolean).join('  ·  ');
    pop.dataset.g = gk;
    pop.replaceChildren(
      line('gloss-title', e.term ? withArticle(e) : el.textContent),
      ...(meta ? [line('gloss-meta', meta)] : []),
      line('gloss-def', e.def || ''),
      ...(e.def_uk ? [line('gloss-def gloss-uk', e.def_uk)] : []),
      ...(e.more ? [line('gloss-more', e.more)] : []),
      ...(e.more_uk ? [line('gloss-more gloss-uk', e.more_uk)] : []),
      ...(e.example ? [line('gloss-ex', e.example)] : [])
    );
    pop.hidden = false;
    const r = el.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left), window.innerWidth - pop.offsetWidth - 8);
    let top = r.bottom + 8;
    if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 8);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  };
  const hide = () => { pop.hidden = true; };

  root.querySelectorAll('.term').forEach(el => {
    el.addEventListener('mouseenter', () => show(el));
    el.addEventListener('mouseleave', hide);
    el.addEventListener('focus', () => show(el));
    el.addEventListener('blur', hide);
    el.addEventListener('click', ev => { ev.stopPropagation(); show(el); });   // tap on touch screens
  });
}

function findTrail(nodes, file, trail) {
  for (const n of nodes) {
    const here = [...trail, n];
    if (n.file === file) return here;
    if (n.children) { const r = findTrail(n.children, file, here); if (r) return r; }
  }
  return null;
}

/* ---------- Pronunciation ---------- */
// Respelling, IPA and Ukrainian transcription, whichever the glossary entry has.
function pronLine(e) {
  return [e.pron, e.ipa && '/' + e.ipa + '/', e.pron_uk].filter(Boolean).join('  ·  ');
}

// Speaks text with the browser's built-in voices (no internet service needed).
function speak(text, lang) {
  if (!('speechSynthesis' in window)) { alert('This browser cannot speak text aloud.'); return; }
  const want = (lang || 'fr-FR').toLowerCase();
  const voices = speechSynthesis.getVoices();
  const voice = voices.find(v => v.lang.replace('_', '-').toLowerCase() === want)
             || voices.find(v => v.lang.toLowerCase().startsWith(want.slice(0, 2)));
  if (voices.length && !voice) { alert('No voice for this language is installed on this device. Add one in your system language settings.'); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = voice ? voice.lang : want;
  if (voice) u.voice = voice;
  u.rate = 0.85;                                  // slightly slower, easier to hear
  speechSynthesis.speak(u);
}
document.addEventListener('click', ev => {
  const b = ev.target.closest && ev.target.closest('.say');
  if (b) speak(b.dataset.say, b.dataset.lang);
});

/* ---------- Gender and article ---------- */
// gender can be written "masculine", "feminine", "neuter" (or just m / f / n)
const GENDER_NAMES = { m: 'masculine', f: 'feminine', n: 'neuter' };
function genderKey(g) {
  const c = String(g || '').trim().toLowerCase()[0];
  return c === 'm' || c === 'f' || c === 'n' ? c : '';
}
// "une" + "maison" -> "une maison", "l'" + "homme" -> "l'homme"
function withArticle(e) {
  const t = e.term || '';
  return e.article ? e.article + (/['’]$/.test(e.article) ? '' : ' ') + t : t;
}
function entryMeta(e) {
  return [e.article ? withArticle(e) : '', GENDER_NAMES[genderKey(e.gender)], pronLine(e)].filter(Boolean).join('  ·  ');
}
