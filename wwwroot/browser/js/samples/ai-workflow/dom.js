/** Builds an element with text content only: bank and model data are never parsed as markup. */
export function h(tag, className = '', text, attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/** Label / value rows. */
export function facts(rows) {
  const list = h('dl', 'bk-facts');
  for (const [label, value] of rows) list.append(h('dt', '', label), h('dd', '', value));
  return list;
}

export const formatCents = (cents, signed = false) => {
  const n = Math.abs(cents) / 100;
  const text = `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return cents < 0 ? `-${text}` : signed ? `+${text}` : text;
};
export const dollars = (n) => formatCents(Math.round(n * 100));

export function button(label, className, onClick, attrs = {}) {
  const b = h('button', className, label, { type: 'button', ...attrs });
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

export const plainDate = (d) =>
  (typeof d === 'string' ? new Date(`${d}T00:00:00`) : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export const initials = (name) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

export const seconds = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} seconds`);
