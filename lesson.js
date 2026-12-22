const file = new URLSearchParams(location.search).get('f');
const notes = document.getElementById('notes');

if (!file || !/^content\/[\w\-\/]+\.md$/.test(file)) {
  notes.textContent = 'Lesson not found.';
} else {
  load().catch(() => {
    notes.textContent = 'Could not load this lesson. Check the file path in content/index.json.';
  });
}

async function load() {
  const tree = await (await fetch('content/index.json')).json();
  const trail = findTrail(tree, file, []);
  const subject = trail && trail[0];

  const res = await fetch(file);
  if (!res.ok) throw new Error(res.status);
  const markdown = await res.text();

  // Glossary is optional: a missing or broken file just means no hover definitions.
  let glossary = {};
  if (subject && subject.glossary) {
    try {
      const raw = await (await fetch(subject.glossary)).json();
      glossary = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase(), v]));
    } catch (e) { /* ignore */ }
  }

  notes.innerHTML = render(markdown, glossary, { lang: subject && subject.lang });
  highlightCode(notes);
  addCopyButtons(notes);
  setupGlossary(notes, glossary);

  if (trail) {
    document.body.style.setProperty('--c', subject.color);
    notes.style.setProperty('--c', subject.color);
    const crumbs = document.getElementById('crumbs');
    crumbs.append(' / ' + trail.slice(0, -1).map(n => n.title).join(' / ') + '  ·  ');
    const rev = document.createElement('a');
    rev.href = 'revise.html?s=' + encodeURIComponent(subject.id);
    rev.textContent = 'Revise ' + subject.title;
    crumbs.append(rev);
    const gl = document.createElement('a');
    gl.href = 'glossary.html?s=' + encodeURIComponent(subject.id);
    gl.textContent = 'Glossary';
    crumbs.append('  ·  ', gl);
    document.title = trail[trail.length - 1].title;
  }
}
