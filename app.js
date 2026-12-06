// Remembers which cards are open while the tab is open, so "Back" from a lesson restores the tree.
const STORE = 'studyguide-open';
const openPaths = new Set(JSON.parse(sessionStorage.getItem(STORE) || '[]'));
const remember = () => sessionStorage.setItem(STORE, JSON.stringify([...openPaths]));

const root = document.getElementById('tree');
let subjects = [];
let cols = 0;

fetch('content/index.json')
  .then(r => r.json())
  .then(tree => {
    subjects = tree;
    layout();
    window.addEventListener('resize', () => { if (columnCount() !== cols) layout(); });
  })
  .catch(() => { root.textContent = 'Could not load content/index.json'; });

const columnCount = () => Math.max(1, Math.min(3, Math.floor((root.clientWidth + 16) / 330)));

// Deals subjects into columns left to right, like cards from a deck.
function layout() {
  cols = columnCount();
  root.replaceChildren(...Array.from({ length: cols }, () => {
    const c = document.createElement('div');
    c.className = 'col';
    return c;
  }));
  subjects.forEach((s, i) => root.children[i % cols].append(build(s, 0, s.color, s.id)));
}

// Recursively builds one card plus its (initially hidden) children.
function build(node, depth, color, path) {
  const wrap = document.createElement('div');
  wrap.className = 'node';
  wrap.style.setProperty('--c', color);

  const isLesson = Boolean(node.file);
  const card = document.createElement(isLesson ? 'a' : 'button');
  card.className = 'card d' + Math.min(depth, 3);
  card.textContent = node.title;
  if (node.draft) card.classList.add('draft');   // empty template lesson
  wrap.append(card);

  if (isLesson) {
    card.href = 'lesson.html?f=' + encodeURIComponent(node.file);
    return wrap;
  }

  const kids = document.createElement('div');
  kids.className = 'kids';
  node.children.forEach(child => kids.append(build(child, depth + 1, color, path + '/' + child.id)));
  wrap.append(kids);

  const setOpen = on => {
    wrap.classList.toggle('open', on);
    card.setAttribute('aria-expanded', on);
    on ? openPaths.add(path) : openPaths.delete(path);
    remember();
  };
  card.addEventListener('click', () => setOpen(!wrap.classList.contains('open')));

  const startOpen = openPaths.has(path);
  wrap.classList.toggle('open', startOpen);
  card.setAttribute('aria-expanded', startOpen);
  return wrap;
}
