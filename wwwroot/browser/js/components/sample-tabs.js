import { apisUsedIn } from '../api-catalog.js';
import { createElement } from '../dom.js';
import { renderTree } from './file-tree.js';
import { buildTree, firstFile } from './tree-model.js';

/**
 * Code and API panels for one sample.
 *
 * The source shown is the real code: the server embeds the sample's C# files and its JavaScript modules at build time
 * and serves them from `/browser/source`, so the viewer can never drift from what runs.
 */
export async function loadSampleSource(sampleId) {
  const res = await fetch(`/browser/source?sample=${encodeURIComponent(sampleId)}`);
  return res.ok ? await res.json() : [];
}

const KEYWORDS = new Set(
  (
    'abstract as async await base bool break case catch class const continue decimal default delegate do double else enum ' +
    'event false finally float for foreach if in init int interface internal is lock long namespace new null object out ' +
    'override params private protected public readonly record ref required return sealed short static string struct switch ' +
    'this throw true try typeof using var virtual void while yield get set value with when export import from let function ' +
    'of undefined'
  ).split(' ')
);
const TOKEN =
  /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|(@?\$?"(?:\\.|""|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b([A-Za-z_$][\w$]*)\b|(\d+(?:\.\d+)?)/g;

/** Minimal C# and JavaScript highlighting. Built from text nodes only: source text is never parsed as markup. */
export function highlight(code) {
  const out = document.createDocumentFragment();
  let last = 0;
  const span = (cls, text) => out.append(createElement('span', { className: cls, text }));
  for (const m of code.matchAll(TOKEN)) {
    const [text, comment, str, word, num] = m;
    const at = m.index ?? 0;
    if (word && !KEYWORDS.has(word)) continue;
    out.append(code.slice(last, at));
    if (comment) span('tok-comment', text);
    else if (str) span('tok-string', text);
    else if (word) span('tok-keyword', text);
    else if (num) span('tok-number', text);
    last = at + text.length;
  }
  out.append(code.slice(last));
  return out;
}

function copyButton(getText) {
  const button = createElement('button', {
    className: 'source-copy e-btn e-small',
    text: 'Copy file',
    attrs: { type: 'button', 'aria-label': 'Copy file' }
  });
  button.addEventListener('click', () => {
    void navigator.clipboard?.writeText(getText()).then(() => {
      button.textContent = 'Copied';
      setTimeout(() => {
        button.textContent = 'Copy file';
      }, 1500);
    });
  });
  return button;
}

/** Folder tree on the left, selected file's path and highlighted code with a copy button on the right. */
export function renderSourcePanel(files) {
  const root = createElement('div', { className: 'source-panel' });
  if (!files.length) {
    root.append(createElement('p', { className: 'pg-empty', text: 'No source files were found for this sample.' }));
    return root;
  }
  const viewer = createElement('div', { className: 'source-viewer' });
  const path = createElement('span', { className: 'source-path' });
  const code = createElement('code', {});
  const gutter = createElement('span', { className: 'source-gutter', attrs: { 'aria-hidden': 'true' } });
  const pre = createElement('pre', { className: 'source-code', attrs: { tabindex: '0' } });
  pre.append(gutter, code);
  const tree = renderTree(buildTree(files), (file) => select(file));
  let current = firstFile(buildTree(files)) ?? files[0];
  const bar = createElement('div', { className: 'source-bar' });
  bar.append(path, copyButton(() => current.text));
  viewer.append(bar, pre);
  const select = (file) => {
    current = file;
    tree.select(file);
    path.textContent = file.path.split('/').join(' / ');
    gutter.textContent = file.text
      .split('\n')
      .map((_, i) => i + 1)
      .join('\n');
    code.replaceChildren(highlight(file.text));
  };
  root.append(tree.element, viewer);
  select(current);
  return root;
}

/** Name / Type / Description cards of the AI SDK APIs found in the sample's source, linked to the user guide. */
export function renderApiPanel(files) {
  const apis = apisUsedIn(files.map((f) => f.text).join('\n'));
  const root = createElement('div', { className: 'api-panel' });
  if (!apis.length) {
    root.append(createElement('p', { className: 'pg-empty', text: 'This sample uses no AI SDK API yet.' }));
    return root;
  }
  const list = createElement('ul', { className: 'api-cards' });
  for (const api of apis) {
    const card = createElement('li', { className: 'api-card' });
    card.append(
      createElement('h3', { className: 'api-card__name', text: api.name }),
      createElement('p', { className: 'api-card__ns', text: `${api.assembly} \u00b7 ${api.type}` }),
      createElement('p', { className: 'api-card__desc', text: api.description }),
      createElement('a', {
        className: 'api-card__link',
        text: 'API reference \u2197',
        attrs: { href: api.url, target: '_blank', rel: 'noopener noreferrer' }
      })
    );
    list.append(card);
  }
  root.append(list);
  return root;
}
