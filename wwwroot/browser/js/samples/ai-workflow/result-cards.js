import { loadBarcode, loadCharts } from '../../ej2.js';
import { dollars, facts, formatCents, h, plainDate } from './dom.js';

const STATUS_TEXT = {
  ready: 'Ready',
  coolingOff: 'New contact',
  blocked: 'Blocked',
  accountClosed: 'Account closed',
  bankUnavailable: 'Bank unavailable',
  verificationRequired: 'Verification required'
};

function card(title, className = '') {
  const root = h('section', `bk-card ${className}`.trim(), null, { role: 'group', 'aria-label': title });
  root.append(h('div', 'bk-card__title', title));
  return root;
}

const row = (name, sub, amount, credit = false) => {
  const li = h('li', 'bk-row');
  const main = h('div', 'bk-row__main');
  main.append(h('span', 'bk-row__name', name), h('span', 'bk-row__sub', sub));
  li.append(main, h('span', credit ? 'bk-row__amount is-credit' : 'bk-row__amount', amount));
  return li;
};

/** The spending bar chart: an EJ2 column chart, loaded on first use. A text list of the same numbers is there for screen readers. */
function chart(groups) {
  const host = h('div', 'bk-chart');
  const data = groups.map((g) => ({ x: g.key, y: Math.abs(g.amount) }));
  loadCharts()
    .then((charts) => {
      if (!host.isConnected && !host.parentNode) return;
      charts.Chart.Inject(charts.ColumnSeries, charts.Category, charts.Tooltip, charts.DataLabel);
      new charts.Chart({
        height: '240px',
        background: 'transparent',
        primaryXAxis: { valueType: 'Category', majorGridLines: { width: 0 }, labelIntersectAction: 'Rotate45' },
        primaryYAxis: { labelFormat: '${value}', lineStyle: { width: 0 } },
        series: [
          {
            type: 'Column',
            dataSource: data,
            xName: 'x',
            yName: 'y',
            name: 'Spent',
            cornerRadius: { topLeft: 4, topRight: 4 },
            marker: { dataLabel: { visible: true, position: 'Top', format: '${value}' } }
          }
        ],
        tooltip: { enable: true, format: '${point.x}: $${point.y}' },
        legendSettings: { visible: false }
      }).appendTo(host);
    })
    .catch(() => host.replaceChildren(h('p', 'bk-muted', 'The chart could not be loaded. The numbers are listed below.')));
  return host;
}

function qr(value) {
  const host = h('div', 'bk-qr');
  loadBarcode()
    .then((barcode) => {
      new barcode.QRCodeGenerator({ width: '180px', height: '180px', value, displayText: { visibility: false } }).appendTo(host);
    })
    .catch(() => host.replaceChildren(h('p', 'bk-muted', 'The QR code could not be loaded.')));
  return host;
}

/** One builder per server `card` type. `data` is the tool's own result (amounts in dollars) except bank-account (cents). */
const BUILDERS = {
  'bank-spending': (data) => {
    const range = `${plainDate(data.fromDate)} to ${plainDate(data.toDate)}`;
    const what = data.category ?? data.merchant;
    if (what) {
      const root = card(`${what} spending · ${range}`);
      if (!data.count) return root.append(h('p', 'bk-muted', `No settled ${what} purchases in this period.`)) ?? root;
      root.append(
        h('div', 'bk-card__total', dollars(Math.abs(data.total))),
        facts([
          ['Purchases', String(data.count)],
          ['Average purchase', dollars(Math.abs(data.total) / data.count)]
        ])
      );
      return root;
    }
    const root = card(`Spending ${range}`, 'bk-card--chart');
    root.append(h('div', 'bk-card__total', `${dollars(Math.abs(data.total))} total`));
    const groups = data.groups.slice(0, 8);
    if (!groups.length) {
      root.append(h('p', 'bk-muted', 'No settled purchases in this period.'));
      return root;
    }
    const list = h('ul', 'wf-sr-only');
    for (const g of groups) list.append(h('li', '', `${g.key}: ${dollars(Math.abs(g.amount))}`));
    root.append(chart(groups), list);
    return root;
  },
  'bank-spending-compare': (data) => {
    const what = data.category ?? data.merchant;
    const root = card(`${what ? `${what} spending` : 'Spending'} compared`);
    const verdict =
      data.direction === 'same'
        ? 'No change'
        : `${dollars(Math.abs(data.change))} ${data.direction === 'up' ? 'more' : 'less'}${data.changePercent === null ? '' : ` (${Math.abs(data.changePercent)}%)`}`;
    const line = (w) => [`${plainDate(w.fromDate)} to ${plainDate(w.toDate)}`, `${dollars(w.spent)} · ${w.count} purchase${w.count === 1 ? '' : 's'}`];
    root.append(h('div', 'bk-card__total', verdict), facts([line(data.current), line(data.previous)]));
    return root;
  },
  'bank-recurring': (data) => {
    const root = card('Regular payments');
    root.append(h('div', 'bk-card__total', `About ${dollars(data.estimatedMonthlyTotal)} a month`));
    const list = h('ul', 'bk-rows');
    for (const p of data.items.slice(0, 8))
      list.append(row(p.merchant, `${p.cadence[0].toUpperCase()}${p.cadence.slice(1)} · last ${plainDate(p.lastCharged)} · next about ${plainDate(p.nextExpected)}`, dollars(-p.amount)));
    root.append(list);
    return root;
  },
  'bank-statement': (data) => {
    const root = card(`Statement · ${plainDate(data.fromDate)} to ${plainDate(data.toDate)}`);
    const line = (label, v) => [label, `${dollars(v.amount)} · ${v.count}`];
    const rows = [line('Money in', data.moneyIn), line('Purchases', data.purchases), line('Transfers sent', data.transfersSent)];
    if (data.pending.count) rows.push(['Pending', `${dollars(Math.abs(data.pending.amount))} · ${data.pending.count} not counted yet`]);
    root.append(h('div', 'bk-card__total', `${data.net < 0 ? 'Down' : 'Up'} ${dollars(Math.abs(data.net))}`), facts(rows));
    return root;
  },
  'bank-transactions': (data) => {
    const root = card(`${data.count} transaction${data.count === 1 ? '' : 's'} · ${plainDate(data.fromDate)} to ${plainDate(data.toDate)}`);
    if (data.totalDebit < 0) root.append(h('div', 'bk-card__total', `${dollars(Math.abs(data.totalDebit))} spent`));
    else if (data.totalCredit > 0) root.append(h('div', 'bk-card__total', `${dollars(data.totalCredit)} received`));
    const list = h('ul', 'bk-rows');
    for (const t of data.items.slice(0, 8))
      list.append(row(t.merchant, `${plainDate(t.date)} · ${t.category}${t.status === 'pending' ? ' · Pending' : ''}`, formatCents(Math.round(t.amount * 100), true), t.amount >= 0));
    root.append(list);
    if (data.items.length > 8 || data.truncated) root.append(h('p', 'bk-note', `Showing 8 of ${data.count}. Ask for a narrower period to see the rest.`));
    return root;
  },
  'bank-contacts': (data) => {
    const root = card(data.matches.length === 1 ? 'Contact' : `${data.matches.length} contacts`);
    const list = h('ul', 'bk-rows');
    for (const c of data.matches) {
      const li = h('li', 'bk-row');
      const main = h('div', 'bk-row__main');
      main.append(h('span', 'bk-row__name', c.name), h('span', 'bk-row__sub', `**** ${c.accountLast4}${c.coolingOff ? ' · New contact' : ''}`));
      li.append(main, h('span', `bk-status is-${c.status}`, STATUS_TEXT[c.status] ?? c.status));
      list.append(li);
    }
    root.append(list);
    return root;
  },
  'bank-account': (data) => {
    const root = card('Account summary');
    root.append(
      h('div', 'bk-card__total', formatCents(data.balance)),
      facts([
        ['Account', data.account],
        ['Daily transfer limit', `${formatCents(data.limit)} · ${formatCents(data.remaining)} left today`]
      ])
    );
    return root;
  },
  'bank-receive': (data) => {
    const root = card('Receive money', 'bk-card--receive');
    const body = h('div', 'bk-receive');
    body.append(
      facts([
        ['Name', data.name],
        ['Bank', data.bank],
        ['Account number', data.accountNumber],
        ['Routing number', data.routingNumber],
        ['IFSC', data.ifsc]
      ]),
      qr(data.qr)
    );
    root.append(body);
    return root;
  },
  'bank-transfer-result': (data) => {
    const root = card('Sent', 'bk-card--success');
    root.append(
      h('div', 'bk-card__total', dollars(data.amount)),
      facts([
        ['To', `${data.recipientName} **** ${data.accountLast4}`],
        ['Reference', data.transactionId],
        ['Balance', dollars(data.balanceAfter)],
        ['Left to send today', dollars(data.dailyLimit.remaining)]
      ])
    );
    return root;
  },
  'bank-contact-result': (data) => {
    const title = data.action === 'added' ? 'Contact saved' : data.action === 'updated' ? 'Contact updated' : 'Contact deleted';
    const root = card(title, 'bk-card--success');
    const rows = [['Name', data.name]];
    if (data.accountLast4) rows.push(['Account', `**** ${data.accountLast4}`]);
    root.append(facts(rows));
    if (data.coolingOffUntil)
      root.append(h('p', 'bk-note', `New account details can receive up to ${formatCents(100_000)} a day until ${plainDate(data.coolingOffUntil)}.`));
    if (data.action === 'deleted') root.append(h('p', 'bk-note', 'Past transfers stay in your history.'));
    return root;
  }
};

/** The card for a server `card` event, or undefined for a type this page does not draw. */
export const buildResultCard = (type, data) => BUILDERS[type]?.(data);
