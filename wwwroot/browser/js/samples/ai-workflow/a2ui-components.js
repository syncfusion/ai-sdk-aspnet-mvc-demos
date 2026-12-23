import { defineComponent, renderSurface, singleSurface } from '../../a2ui/surface.js';
import { loadBarcode, loadCharts } from '../../ej2.js';
import { h } from './dom.js';

/**
 * The AI Workflow components an A2UI surface may use: the spending chart and the receive QR code. A card is built off the
 * page and both controls measure their element, so each draws once its box has a size.
 */
function drawWhenSized(host, attributes, className, load, create, failed) {
  const box = host.appendChild(h('div', className, null, attributes));
  let control;
  let destroyed = false;
  const watch = new ResizeObserver(() => {
    if (!box.offsetWidth) return;
    watch.disconnect();
    load()
      .then((library) => {
        if (destroyed) return;
        control = create(library);
        control.appendTo(box);
      })
      .catch(() => box.replaceChildren(h('p', 'bk-muted', failed)));
  });
  watch.observe(box);
  return {
    update: () => undefined,
    destroy: () => {
      destroyed = true;
      watch.disconnect();
      control?.destroy();
    }
  };
}

defineComponent('Chart', {
  props: { data: { type: 'array', required: true } },
  mount: (host, context) =>
    drawWhenSized(
      host,
      {},
      'bk-chart',
      loadCharts,
      (charts) => {
        charts.Chart.Inject(charts.ColumnSeries, charts.Category, charts.Tooltip, charts.DataLabel);
        return new charts.Chart({
          height: '220px',
          primaryXAxis: { valueType: 'Category' },
          primaryYAxis: { labelFormat: '${value}' },
          series: [
            {
              type: 'Column',
              dataSource: context.props.data,
              xName: 'x',
              yName: 'y',
              name: 'Spent',
              cornerRadius: { topLeft: 4, topRight: 4 },
              marker: { dataLabel: { visible: true, position: 'Top', format: '${value}' } }
            }
          ],
          tooltip: { enable: true, format: '${point.x}: $${point.y}' },
          legendSettings: { visible: false }
        });
      },
      'The chart could not be loaded. The numbers are listed below.'
    )
});

defineComponent('QRCode', {
  props: { value: { type: 'string', required: true } },
  mount: (host, context) =>
    drawWhenSized(
      host,
      { role: 'img', 'aria-label': 'QR code with your account details' },
      'bk-qr',
      loadBarcode,
      (barcode) =>
        new barcode.QRCodeGenerator({
          width: '140px',
          height: '140px',
          value: String(context.props.value),
          displayText: { visibility: false }
        }),
      'The QR code could not be loaded.'
    )
});

let surfaces = 0;

/** An element holding an A2UI surface of one component. */
export function surfaceElement(root) {
  const host = h('div', 'bk-surface');
  renderSurface(host, singleSurface(`bk-card-${++surfaces}`, root), () =>
    host.replaceChildren(h('p', 'bk-muted', 'This part of the card could not be drawn.'))
  );
  return host;
}
