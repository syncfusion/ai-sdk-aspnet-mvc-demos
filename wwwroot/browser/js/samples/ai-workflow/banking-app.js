import { writeRoute } from '../../router.js';
import { createBankClient } from './bank-client.js';
import { last4, stripSeparators } from './bank-models.js';
import { h, initials } from './dom.js';
import { createPages } from './pages.js';

/**
 * The App tab: the banking app the assistant works for. Its pages read the same bank as the assistant (on the server), so a
 * transfer or a contact change made in the chat shows up here once the page reads the bank again (`refresh`). A page has
 * its own route: `#/<sample>/app/<page>`.
 */
const NAV = [
  { id: 'home', label: 'Home', icon: 'e-home' },
  { id: 'send', label: 'Send', icon: 'e-export' },
  { id: 'receive', label: 'Receive', icon: 'e-import' },
  { id: 'contacts', label: 'Contacts', icon: 'e-people' },
  { id: 'history', label: 'History', icon: 'e-clock' }
];
const isPage = (value) => NAV.some((n) => n.id === value);

export function createBankingApp(sampleId, bank = createBankClient()) {
  const element = h('div', 'bkapp');
  const nav = h('nav', 'bkapp__nav', null, { 'aria-label': 'Banking' });
  const who = h('div', 'bkapp__who');
  const user = h('div', 'bkapp__user');
  const avatar = h('span', 'bk-avatar', '', { 'aria-hidden': 'true' });
  user.append(avatar, who);
  nav.append(user);
  const paintWho = () => {
    if (!bank.loaded) return;
    const holder = bank.account.holderName;
    avatar.textContent = initials(holder);
    who.replaceChildren(h('strong', '', holder), h('small', '', `Account ${last4(stripSeparators(bank.account.accountNumber))}`));
  };
  const links = NAV.map((n) => {
    const link = h('a', 'bkapp__link', null, { href: `#/${sampleId}/app/${n.id}` });
    link.append(h('span', `e-icons ${n.icon}`, null, { 'aria-hidden': 'true' }), h('span', '', n.label));
    nav.append(link);
    return link;
  });
  const main = h('main', 'bkapp__main');
  const pages = createPages(bank, (view) => (view === 'assistant' ? writeRoute(sampleId, 'demo') : writeRoute(sampleId, 'app', view)));
  main.append(...Object.values(pages).map((p) => p.element));
  element.append(nav, main);
  const offChange = bank.onChange(paintWho);
  const refresh = () => bank.load();
  const show = (sub) => {
    const view = isPage(sub) ? sub : 'home';
    for (const [id, p] of Object.entries(pages)) p.element.hidden = id !== view;
    links.forEach((l, i) => {
      if (NAV[i].id === view) l.setAttribute('aria-current', 'page');
      else l.removeAttribute('aria-current');
    });
    main.scrollTop = 0;
    void refresh();
  };
  show('home');
  return {
    element,
    show,
    refresh,
    destroy() {
      offChange();
      element.remove();
    }
  };
}
