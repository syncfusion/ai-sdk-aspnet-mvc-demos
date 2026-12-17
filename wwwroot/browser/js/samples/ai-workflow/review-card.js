import { Button, TextBox } from '../../ej2.js';
import { icon } from '../../components/icons.js';
import { postJson } from '../../sdk/run-stream.js';
import { facts, formatCents, h } from './dom.js';

/**
 * The five in-chat review cards. A card shows data the server read from the bank, counts down to its expiry, holds its primary
 * button for 600 ms, takes one answer and then shows the outcome. A typed account number stays in this closure until the card is
 * answered, then goes to `/vault`; only the `sec_` reference is sent with the decision.
 */
const HOLD_MS = 600;
const MIN_ACCOUNT = 6;
const MAX_ACCOUNT = 19;
const API = '/api/run/ai-workflow';

const TITLES = {
  contactChoice: 'Choose a contact',
  transfer: 'Review transfer',
  contactAdd: 'Add contact',
  contactEdit: 'Edit contact',
  contactDelete: 'Delete contact'
};
const PRIMARY = { transfer: 'Confirm transfer', contactAdd: 'Save contact', contactEdit: 'Save changes', contactDelete: 'Delete contact' };
const STATE_TEXT = { awaiting: 'Awaiting approval', approved: 'Approved', declined: 'Declined', expired: 'Expired' };
const STATUS_TEXT = { ready: 'Ready', coolingOff: 'New contact', blocked: 'Blocked', accountClosed: 'Account closed', bankUnavailable: 'Bank unavailable', verificationRequired: 'Verification required' };

const countdown = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const digitsOf = (v) => v.replace(/[\s-]/g, '');
const accountOk = (d) => new RegExp(`^\\d{${MIN_ACCOUNT},${MAX_ACCOUNT}}$`).test(d);

/** The tool call as a monospace line. Account references show as `sec_…`, never digits. */
function callLine(r) {
  const args = Object.entries(r.toolArguments)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${/account/i.test(k) && typeof v === 'string' && v.startsWith('sec_') ? '"sec_…"' : JSON.stringify(v)}`);
  return `${r.toolName}({ ${args.join(', ')} })`;
}

const named = (c) => (c ? `${c.name} ${c.last4}` : 'Unknown contact');

/**
 * Builds the card for one `reviewOpened` event. `onAnswered(outcome)` fires once when the person answers, or on expiry.
 * Returns `{ element, close(outcome), destroy() }`; `close` is called when the server reports `reviewClosed`.
 */
export function createReviewCard(review, onAnswered) {
  const { view, kind } = review;
  const root = h('section', `bk-card bk-review is-${kind}`, null, { role: 'group', 'aria-label': TITLES[kind], 'data-state': 'awaiting', 'data-tool-call': review.toolCallId });
  const chip = h('span', 'bk-review__chip is-awaiting', STATE_TEXT.awaiting);
  const timer = h('span', 'bk-review__timer', `Expires in ${countdown(review.expiresAt - Date.now())}`);
  const title = h('div', 'bk-review__title');
  title.append(icon('verified_user', 18), h('span', '', TITLES[kind]));
  const head = h('div', 'bk-review__head');
  head.append(title, chip, timer);
  root.append(head, h('p', 'bk-review__call', callLine(review)));

  const draft = { name: String(review.toolArguments.name ?? ''), account: '', confirm: '' };
  const shownAt = Date.now();
  const needsAccount = kind === 'contactAdd' || (kind === 'contactEdit' && view.changeAccount);
  const controls = [];
  let hint;
  let primary;
  let answered = false;
  let tick;

  const coolingNote = (who) => h('p', 'bk-note', `${who} can receive up to ${formatCents(view.coolingOffLimit)} a day for 24 hours.`);
  const field = (key, label, type, extra = {}) => {
    const input = h('input', 'e-input bk-input', null, { type, 'aria-label': label, placeholder: label, autocomplete: 'off', ...extra });
    return { input, key };
  };
  const mountField = ({ input, key }, value = '') => {
    controls.push(new TextBox({ type: input.type === 'password' ? 'Password' : 'Text', placeholder: input.placeholder, value, floatLabelType: 'Never', cssClass: 'e-outline' }));
    controls.at(-1).appendTo(input);
    input.addEventListener('input', () => {
      draft[key] = key === 'name' ? input.value : digitsOf(input.value);
      validate();
    });
  };

  const body = [];
  switch (kind) {
    case 'transfer':
      body.push(
        h('div', 'bk-card__total', formatCents(view.amount)),
        facts([
          ['To', named(view.contact)],
          ...(view.note ? [['Note', view.note]] : []),
          ['Balance after', formatCents(view.balanceAfter)]
        ]),
        h('p', 'bk-note', `Daily limit ${formatCents(view.limit.limit)} · ${formatCents(view.limit.remainingAfter)} left after this`)
      );
      if (view.contact?.coolingOff) body.push(coolingNote('New contacts'));
      break;
    case 'contactAdd': {
      const label = h('label', 'bk-field');
      const name = field('name', 'Name', 'text', { maxlength: '80' });
      label.append(h('span', '', 'Name'), name.input);
      body.push(label);
      body.push(secure(), coolingNote('New contacts'));
      pendingFields.push([name, draft.name]);
      break;
    }
    case 'contactEdit':
      body.push(facts([['Contact', named(view.contact)], ...(view.newName ? [['New name', `${view.contact?.name ?? ''} → ${view.newName}`]] : [])]));
      if (needsAccount) body.push(secure(), coolingNote('A new account number'));
      break;
    case 'contactDelete':
      body.push(facts([['Contact', named(view.contact)]]), h('p', 'bk-note', 'Past transfers stay in your history.'));
      break;
    default:
      body.push(h('p', '', 'Which contact did you mean?'));
  }
  root.append(...body);
  // Fields exist in the DOM only after the card is appended; mount the EJ2 TextBox on each now (the elements are already built).
  for (const [f, value] of pendingFields.splice(0)) mountField(f, value);

  function secure() {
    const box = h('fieldset', 'bk-secure');
    const a = field('account', 'Account number', 'password', { inputmode: 'numeric', maxlength: '23' });
    const c = field('confirm', 'Type it again', 'password', { inputmode: 'numeric', maxlength: '23' });
    hint = h('p', 'bk-hint', `${MIN_ACCOUNT} to ${MAX_ACCOUNT} digits.`, { 'aria-live': 'polite' });
    box.append(h('legend', '', 'Account number'), a.input, c.input, hint);
    pendingFields.push([a, ''], [c, '']);
    return box;
  }

  const ready = () =>
    (!needsAccount || (accountOk(draft.account) && draft.account === draft.confirm)) && (kind !== 'contactAdd' || draft.name.trim().length >= 2);
  function validate() {
    if (hint) {
      const a = draft.account;
      hint.textContent = !a
        ? `${MIN_ACCOUNT} to ${MAX_ACCOUNT} digits.`
        : !accountOk(a)
          ? `Enter ${MIN_ACCOUNT} to ${MAX_ACCOUNT} digits.`
          : a === draft.confirm
            ? `Account ending in ${a.slice(-4)}.`
            : 'The two entries must match.';
    }
    if (primary) primary.disabled = answered || Date.now() - shownAt < HOLD_MS || !ready() || Date.now() >= review.expiresAt;
  }

  const actions = h('div', 'bk-review__actions');
  const button = (label, cssClass, attrs = {}) => {
    const b = h('button', '', label, { type: 'button', ...attrs });
    new Button({ cssClass }).appendTo(b);
    return b;
  };
  if (kind === 'contactChoice') {
    for (const c of view.candidates) {
      const pick = button(`${named(c)}${c.status === 'ready' ? '' : ` · ${STATUS_TEXT[c.status] ?? c.status}`}`, 'e-outline', { 'data-action': `pick:${c.id}` });
      if (c.status !== 'ready') pick.disabled = true;
      pick.addEventListener('click', () => answer({ result: 'approved', editedArguments: { selectedContactId: c.id } }, 'approved'));
      actions.append(pick);
    }
  } else {
    primary = button(PRIMARY[kind], 'e-primary', { 'data-action': 'confirm' });
    primary.disabled = true;
    primary.addEventListener('click', async () => {
      if (primary.disabled) return;
      const edits = {};
      try {
        if (kind === 'contactAdd') edits.name = draft.name.trim();
        if (needsAccount) edits.accountRef = (await postJson(`${API}/vault`, { accountNumber: draft.account })).reference;
      } catch (error) {
        hint.textContent = error.message;
        return;
      }
      draft.account = draft.confirm = '';
      answer({ result: 'approved', ...(Object.keys(edits).length ? { editedArguments: edits } : {}) }, 'approved');
    });
    actions.append(primary);
  }
  const cancel = button('Cancel', 'e-outline', { 'data-action': 'cancel' });
  cancel.addEventListener('click', () => answer({ result: 'denied' }, 'declined'));
  actions.prepend(cancel);
  root.append(actions);
  validate();
  setTimeout(validate, HOLD_MS + 20);

  function setState(state, text) {
    answered = true;
    clearTimeout(tick);
    root.dataset.state = state;
    chip.className = `bk-review__chip is-${state}`;
    chip.textContent = STATE_TEXT[state];
    timer.textContent = '';
    actions.replaceChildren(h('p', 'bk-review__outcome', text));
    root.querySelectorAll('input').forEach((i) => (i.disabled = true));
  }
  function answer(decision, state) {
    if (answered) return;
    const text = state === 'declined' ? 'Cancelled. Nothing was changed.' : kind === 'contactChoice' ? `You chose ${named(view.candidates.find((c) => c.id === decision.editedArguments.selectedContactId))}.` : kind === 'transfer' ? 'Confirmed.' : kind === 'contactDelete' ? 'Delete confirmed.' : 'Saved.';
    setState(state, text);
    onAnswered(decision);
  }
  const loop = () => {
    if (answered || !root.isConnected) {
      if (!answered) tick = setTimeout(loop, 250);
      return;
    }
    const ms = review.expiresAt - Date.now();
    if (ms <= 0) {
      setState('expired', 'This request expired. Nothing was changed.');
      return;
    }
    timer.textContent = `Expires in ${countdown(ms)}`;
    tick = setTimeout(loop, 1000 - (Date.now() % 1000));
  };
  tick = setTimeout(loop, 0);

  return {
    element: root,
    /** The server closed the review: if the card has not been answered here, show how it ended (expiry or stop). */
    close(outcome) {
      if (answered) return;
      setState(outcome === 'expired' ? 'expired' : 'declined', outcome === 'expired' ? 'This request expired. Nothing was changed.' : 'Cancelled. Nothing was changed.');
    },
    destroy() {
      clearTimeout(tick);
      controls.forEach((c) => c.destroy());
      root.remove();
    }
  };
}

const pendingFields = [];
