import { Tab } from '../ej2.js';
import { createElement } from '../dom.js';
import { TABS, writeRoute } from '../router.js';
import { getConnection, isConnectionChecked, isProxyReachable, onConnectionChange } from '../sdk/model-mode.js';
import { openAiSettings } from './ai-settings.js';
import { icon } from './icons.js';
import { renderOptions } from './options.js';
import { createSampleSidebar } from './sample-sidebar.js';
import { loadSampleSource, renderApiPanel, renderSourcePanel } from './sample-tabs.js';

const TAB_LABELS = {
  app: 'App',
  demo: 'Demo',
  code: 'Code',
  api: 'API',
  options: 'Settings',
  timeline: 'Run timeline'
};

/**
 * Renders one sample: page header (title, description, view tabs), the connect notice and one panel per tab.
 *
 * The sample's runtime (`samples/<id>.js`, `createRuntime()`) fills the Demo panel through `mountDemo(host)` and may
 * add an App tab, a Run timeline tab, a Settings form (`options`) and a collapsible sidebar (`sidebar`).
 */
export function createSamplePage(sample) {
  const page = createElement('section', { className: 'sample-page', attrs: { 'data-sample': sample.id } });

  const header = createElement('header', { className: 'sample-page__header' });
  const titleRow = createElement('div', { className: 'sample-page__title-row' });
  const toolbar = createElement('div', { className: 'sample-page__toolbar' });
  titleRow.append(createElement('h1', { className: 'sample-page__title', text: sample.title }));
  header.append(titleRow, createElement('p', { className: 'sample-page__description', text: sample.description }));

  const content = createElement('div', { className: 'sample-page__content', id: `sample-content-${sample.id}` });

  const tabBar = createElement('div', { attrs: { 'aria-label': `${sample.title} views` } });
  const labels = { ...TAB_LABELS };
  const panels = {
    app: createElement('div', { className: 'sample-page__panel sample-page__panel--app', id: `sample-app-${sample.id}` }),
    demo: content,
    code: createElement('div', { className: 'sample-page__panel', id: `sample-source-${sample.id}` }),
    api: createElement('div', { className: 'sample-page__panel', id: `sample-api-${sample.id}` }),
    options: createElement('div', {
      className: 'sample-page__panel sample-page__panel--padded',
      id: `sample-options-${sample.id}`
    }),
    timeline: createElement('div', {
      className: 'sample-page__panel sample-page__panel--padded',
      id: `sample-timeline-${sample.id}`
    })
  };
  for (const tab of TABS) panels[tab].setAttribute('role', 'tabpanel');
  const tabs = TABS.filter((t) => t !== 'timeline' && t !== 'app');
  let activeTab = 'demo';
  let currentSub = '';
  let source;
  const fillPanel = (tab) => {
    if (panels[tab].childElementCount) return;
    panels[tab].append(createElement('p', { className: 'pg-empty', text: 'Loading…' }));
    source ??= loadSampleSource(sample.id);
    void source.then((files) => panels[tab].replaceChildren(tab === 'code' ? renderSourcePanel(files) : renderApiPanel(files)));
  };

  toolbar.append(tabBar);
  header.append(toolbar);

  // Every sample runs against a live AI provider: say so, with a way to connect, until one is.
  const connectNotice = createElement('div', { className: 'sample-connect', attrs: { role: 'status' } });
  const connectText = createElement('span', { className: 'sample-connect__text' });
  const connectButton = createElement('button', {
    className: 'e-btn e-primary e-small',
    text: 'Connect AI provider',
    attrs: { type: 'button' }
  });
  connectButton.addEventListener('click', () => void openAiSettings());
  connectNotice.append(connectText, connectButton);
  const paintConnect = () => {
    const reachable = isProxyReachable();
    connectNotice.hidden = !isConnectionChecked() || getConnection().connected;
    connectText.textContent = reachable
      ? 'Connect an AI provider to run this sample.'
      : 'The AI server is not reachable. Start the ASP.NET Core app to connect a provider.';
    connectButton.hidden = !reachable;
  };
  paintConnect();
  const offConnect = onConnectionChange(paintConnect);
  page.append(header, connectNotice, panels.app, content, panels.code, panels.api, panels.options, panels.timeline);

  const runtime = sample.create();
  const chatHost = createElement('div', { className: 'sample-page__chat' });
  if (runtime.infoCards?.length) chatHost.append(...runtime.infoCards);
  content.append(chatHost);
  const teardownDemo = runtime.mountDemo(chatHost);

  // A sample may add view tabs: an app tab before the demo and one more after it (All functionalities: Run timeline).
  if (runtime.demoLabel) labels.demo = runtime.demoLabel;
  if (runtime.extraTab) {
    panels.timeline.append(runtime.extraTab.element);
    labels.timeline = runtime.extraTab.label;
    tabs.splice(1, 0, 'timeline');
  }
  if (runtime.appTab) {
    panels.app.append(runtime.appTab.element);
    labels.app = runtime.appTab.label;
    tabs.unshift('app');
  }
  for (const tab of TABS) panels[tab].setAttribute('aria-label', labels[tab]);
  // The Syncfusion Tab draws the headers only; the panels stay where they are (hidden on a switch) so the demo keeps its conversation.
  const tabControl = new Tab({
    items: tabs.map((tab) => ({
      header: { text: labels[tab] },
      content: '',
      cssClass: tab === 'options' ? 'sample-tab--options' : ''
    })),
    selectedItem: tabs.indexOf('demo'),
    headerPlacement: 'Top',
    animation: { previous: { effect: 'None' }, next: { effect: 'None' } },
    cssClass: 'sample-tabs',
    selected: (args) => {
      const tab = tabs[args.selectedIndex ?? 0];
      if (tab !== activeTab) writeRoute(sample.id, tab, tab === 'demo' ? currentSub : '');
    }
  });
  tabControl.appendTo(tabBar);

  // Settings tab: the sample's own fields, or a plain note when it has none.
  const optionsView = runtime.options ? renderOptions(runtime.options) : undefined;
  const optionsContent =
    optionsView?.element ?? createElement('p', { className: 'pg-empty', text: 'This sample has no settings yet.' });

  // Desktop: Settings is a button at the right end of the tab row that opens an overlay, closed by a click outside or Escape.
  // Narrow screens keep Settings as a normal tab. The same content moves between the two places when the width changes.
  const desktop = window.matchMedia('(min-width: 901px)');
  const optionsButton = createElement('button', {
    className: 'sample-options-btn',
    attrs: { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }
  });
  optionsButton.append(icon('settings', 18), 'Settings', icon('expand_more', 16));
  const overlay = createElement('div', { className: 'sample-options-overlay', attrs: { role: 'dialog', 'aria-label': 'Settings' } });
  overlay.hidden = true;
  overlay.append(createElement('h2', { className: 'sample-options-overlay__title', text: 'Settings' }));
  toolbar.append(optionsButton, overlay);
  const onOutside = (event) => {
    const target = event.target;
    // A dropdown list inside the form opens its list in a popup attached to the page body; that is not an outside click.
    if (target instanceof Element && (overlay.contains(target) || optionsButton.contains(target) || target.closest('.e-popup, .e-dialog'))) return;
    setOverlay(false);
  };
  const onApplied = () => {
    setOverlay(false);
    optionsButton.focus();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') {
      setOverlay(false);
      optionsButton.focus();
    }
  };
  function setOverlay(open) {
    if (open === !overlay.hidden) return;
    overlay.hidden = !open;
    optionsButton.setAttribute('aria-expanded', String(open));
    if (open) {
      document.addEventListener('pointerdown', onOutside, true);
      document.addEventListener('keydown', onKey);
      document.addEventListener("sample-options-applied", onApplied);
    } else {
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener("sample-options-applied", onApplied);
    }
  }
  optionsButton.addEventListener('click', () => setOverlay(overlay.hidden));
  const placeOptions = () => {
    (desktop.matches ? overlay : panels.options).append(optionsContent);
    if (!desktop.matches) setOverlay(false);
    else if (activeTab === 'options') writeRoute(sample.id, 'demo', currentSub);
  };
  desktop.addEventListener('change', placeOptions);
  placeOptions();

  // Sections are read after `mountDemo`, because a sample may build its settings and details there.
  let sidebar;
  if (runtime.sidebar?.length) {
    content.classList.add('has-sidebar');
    sidebar = createSampleSidebar(runtime.sidebar, content);
    content.append(sidebar.element);
    toolbar.prepend(sidebar.toggleButton);
  }

  return {
    sampleId: sample.id,
    element: page,
    show: (tab, sub) => {
      if ((tab === 'timeline' && !runtime.extraTab) || (tab === 'app' && !runtime.appTab)) tab = 'demo';
      // On desktop the settings route opens the overlay on top of the tab already showing.
      const opensOverlay = tab === 'options' && desktop.matches;
      if (opensOverlay) tab = activeTab === 'options' ? 'demo' : activeTab;
      setOverlay(opensOverlay);
      activeTab = tab;
      if (tabControl.selectedItem !== tabs.indexOf(tab)) tabControl.selectedItem = tabs.indexOf(tab);
      for (const t of TABS) panels[t].hidden = t !== tab;
      if (sidebar) sidebar.toggleButton.hidden = tab !== 'demo';
      if (tab === 'demo') {
        currentSub = sub;
        runtime.onRoute?.(sub);
      } else if (tab === 'app') {
        runtime.onAppRoute?.(sub);
      } else if (tab === 'code' || tab === 'api') {
        fillPanel(tab);
      }
    },
    destroy: () => {
      offConnect();
      setOverlay(false);
      desktop.removeEventListener('change', placeOptions);
      tabControl.destroy();
      optionsView?.destroy();
      sidebar?.destroy();
      runtime.onDestroy?.();
      teardownDemo?.();
    }
  };
}
