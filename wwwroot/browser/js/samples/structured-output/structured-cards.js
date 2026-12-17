import { defineComponent, singleSurface } from '../../a2ui/surface.js';
import { createElement } from '../../dom.js';
import { formatMoney } from './structured-state.js';

/**
 * The result cards of the Structured output sample as A2UI: the validated value becomes a view model (one per schema), the view
 * model becomes the A2UI messages of a surface, and the EJ2 `GenerativeUIRendererPrimitive` validates them against the catalog
 * below and mounts the component. Every value is written as a text node (`createElement` uses textContent), so model text is
 * never parsed as markup. Catalog component names are PascalCase: InvoiceSummary, TicketSummary, BookingSummary, InvoiceLineItems.
 */
const el = createElement;
const str = (v) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The view model for a schema id, or undefined for a schema this layer does not know. */
export function toViewModel(schemaId, value) {
  switch (schemaId) {
    case 'invoice-extraction':
      return {
        component: 'InvoiceSummary',
        invoiceNumber: str(value.invoiceNumber),
        vendor: str(value.vendor),
        dueDate: str(value.dueDate),
        amount: formatMoney(num(value.totalAmount), str(value.currency))
      };
    case 'ticket':
      return {
        component: 'TicketSummary',
        customerName: str(value.customerName),
        email: str(value.email),
        requestType: str(value.requestType),
        priority: str(value.priority),
        summary: str(value.summary)
      };
    case 'booking':
      return {
        component: 'BookingSummary',
        guestName: str(value.guestName),
        destination: str(value.destination),
        checkIn: str(value.checkIn),
        checkOut: str(value.checkOut),
        travelers: num(value.travelers),
        hotel: str(value.hotel)
      };
    case 'invoice-lines': {
      const currency = str(value.currency);
      const items = Array.isArray(value.lineItems) ? value.lineItems : [];
      return {
        component: 'InvoiceLineItems',
        invoiceNumber: str(value.invoiceNumber),
        vendor: str(value.vendor),
        currency,
        rows: items.map((i) => ({
          description: str(i.description),
          quantity: num(i.quantity),
          unitPrice: formatMoney(num(i.unitPrice), currency),
          lineTotal: formatMoney(num(i.quantity) * num(i.unitPrice), currency)
        })),
        total: formatMoney(num(value.total), currency)
      };
    }
    default:
      return undefined;
  }
}

/** `createSurface` then `updateComponents`: one root component named after the view model, its fields as props. */
export function structuredSurface(surfaceId, viewModel) {
  const { component, ...props } = viewModel;
  return singleSurface(surfaceId, { component, ...props });
}

const STRING = { type: 'string' };

function card(host, title) {
  const root = host.appendChild(el('section', { className: 'so-a2ui', attrs: { 'aria-label': title } }));
  root.append(el('h3', { className: 'so-a2ui__title', text: title }));
  return root;
}

function facts(root, rows) {
  const list = root.appendChild(el('dl', { className: 'so-a2ui__facts' }));
  for (const [label, value] of rows) {
    const item = list.appendChild(el('div', { className: 'so-a2ui__fact' }));
    item.append(el('dt', { text: label }), el('dd', { text: str(value) }));
  }
}

/** A component that shows labelled facts from its props and redraws them on update. */
function factsComponent(title, fields, props) {
  return {
    props,
    mount: (host, context) => {
      const root = card(host, title);
      const draw = (p) => {
        root.querySelector('dl')?.remove();
        facts(root, fields.map(([label, key]) => [label, p[key]]));
      };
      draw(context.props);
      return { update: (next) => draw(next.props), destroy: () => root.remove() };
    }
  };
}

const lineItems = {
  props: { invoiceNumber: STRING, vendor: STRING, currency: STRING, total: STRING, rows: { type: 'array', required: true } },
  mount: (host, context) => {
    const root = card(host, 'Invoice line items');
    const draw = (p) => {
      root.querySelectorAll('.so-a2ui__facts, .so-a2ui__table, .so-a2ui__total').forEach((n) => n.remove());
      facts(root, [['Invoice number', p.invoiceNumber], ['Vendor', p.vendor]]);
      const table = root.appendChild(el('table', { className: 'so-a2ui__table' }));
      const head = table.appendChild(el('thead')).appendChild(el('tr'));
      for (const h of ['Description', 'Quantity', 'Unit price', 'Line total']) head.append(el('th', { text: h, attrs: { scope: 'col' } }));
      const body = table.appendChild(el('tbody'));
      for (const row of p.rows ?? []) {
        const tr = body.appendChild(el('tr'));
        tr.append(el('td', { text: str(row.description) }), el('td', { text: str(row.quantity) }), el('td', { text: str(row.unitPrice) }), el('td', { text: str(row.lineTotal) }));
      }
      root.append(el('p', { className: 'so-a2ui__total', text: `Total ${str(p.total)}` }));
    };
    draw(context.props);
    return { update: (next) => draw(next.props), destroy: () => root.remove() };
  }
};

const structuredComponents = {
  InvoiceSummary: factsComponent('Invoice', [['Invoice number', 'invoiceNumber'], ['Vendor', 'vendor'], ['Due date', 'dueDate'], ['Amount', 'amount']], {
    invoiceNumber: STRING, vendor: STRING, dueDate: STRING, amount: STRING
  }),
  TicketSummary: factsComponent(
    'Support ticket',
    [['Customer', 'customerName'], ['Email', 'email'], ['Request type', 'requestType'], ['Priority', 'priority'], ['Summary', 'summary']],
    { customerName: STRING, email: STRING, requestType: STRING, priority: STRING, summary: STRING }
  ),
  BookingSummary: factsComponent(
    'Booking',
    [['Guest', 'guestName'], ['Destination', 'destination'], ['Check-in', 'checkIn'], ['Check-out', 'checkOut'], ['Travelers', 'travelers'], ['Hotel', 'hotel']],
    { guestName: STRING, destination: STRING, checkIn: STRING, checkOut: STRING, travelers: { type: 'number' }, hotel: STRING }
  ),
  InvoiceLineItems: lineItems
};

for (const [name, component] of Object.entries(structuredComponents)) defineComponent(name, component);
