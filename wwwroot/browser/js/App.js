import { createCatalog } from './components/catalog.js';
import { createHeader } from './components/header.js';
import { icon } from './components/icons.js';
import { createSampleNav } from './components/sample-nav.js';
import { createSamplePage } from './components/sample-page.js';
import { createElement } from './dom.js';
import { isTab, normalizeTab, replaceRoute, startRouter } from './router.js';
import { findSample } from './samples.js';
import { isOnline, onConnectionChange, refreshConnection } from './sdk/model-mode.js';
const TITLE = "Syncfusion AI SDK ASP.NET MVC Samples";
const TAB_TITLES = {
  app: "App",
  demo: "Demo",
  code: "Code",
  api: "API",
  options: "Settings",
  timeline: "Run timeline"
};
function App(root) {
  const shell = createElement("div", { className: "app" });
  const header = createHeader();
  const main = createElement("main", { className: "app-main", id: "app-main" });
  const footer = createElement("footer", { className: "app-footer" });
  const localNote = "Samples are for demonstration purposes. AI-generated output may be inaccurate. Prompts are sent to your connected AI provider and may incur provider charges.";
  const footerNote = createElement("p", { text: localNote });
  // Online, the server's provider is fixed and shared: say so (the flag arrives with the first connection check).
  onConnectionChange(() => {
    footerNote.textContent = isOnline() ? "Samples are for demonstration purposes. AI-generated output may be inaccurate. Prompts are sent to a shared demo AI service, with a daily usage limit for each visitor." : localNote;
  });
  footer.append(
    footerNote,
    createElement("p", { className: "app-footer__legal" })
  );
  const legal = footer.querySelector(".app-footer__legal");
  legal.append(createElement("span", { text: "\xA9 2026 Syncfusion, Inc. All Rights Reserved." }));
  for (const [text, href] of [
    ["Privacy Policy", "https://www.syncfusion.com/legal/privacy-policy/"],
    ["Cookie Policy", "https://www.syncfusion.com/legal/cookie-policy/"]
  ]) {
    legal.append(createElement("a", { text, attrs: { href, target: "_blank", rel: "noopener noreferrer" } }));
  }
  shell.append(header.element, main, footer);
  root.replaceChildren(shell);
  void refreshConnection();
  const nav = createSampleNav(() => setDrawer(false));
  const backdrop = createElement("div", { className: "sample-nav-backdrop" });
  backdrop.addEventListener("click", () => setDrawer(false));
  const switcher = createElement("button", {
    className: "e-btn sample-switch",
    attrs: {
      type: "button",
      "aria-label": "Switch sample",
      title: "Switch sample",
      "aria-controls": "sample-nav",
      "aria-expanded": "false"
    }
  });
  switcher.append(icon("menu", 18), createElement("span", { text: "Switch sample" }));
  const setDrawer = (open) => {
    nav.setOpen(open);
    backdrop.classList.toggle("is-shown", open);
    switcher.setAttribute("aria-expanded", String(open));
  };
  switcher.addEventListener("click", () => setDrawer(!nav.isOpen()));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && nav.isOpen()) {
      setDrawer(false);
      switcher.focus();
    }
  });
  const sampleArea = createElement("div", { className: "sample-layout" });
  const pageHost = createElement("div", { className: "sample-main" });
  pageHost.append(switcher);
  sampleArea.append(nav.element, backdrop, pageHost);
  const catalog = createCatalog();
  let currentPage;
  const dropPage = () => {
    currentPage?.destroy();
    currentPage?.element.remove();
    currentPage = void 0;
  };
  startRouter((route) => {
    const sample = route.sampleId ? findSample(route.sampleId) : void 0;
    if (!sample) {
      if (route.sampleId) history.replaceState(null, "", "#/");
      dropPage();
      main.replaceChildren(catalog);
      document.title = `AI SDK Samples | ${TITLE}`;
      return;
    }
    const wanted = normalizeTab(route.tab);
    const tab = isTab(wanted) ? wanted : "demo";
    const sub = tab === "app" ? route.sub : "";
    if (tab !== route.tab || route.sub !== sub) replaceRoute(sample.id, tab, sub);
    if (currentPage?.sampleId !== sample.id) {
      dropPage();
      currentPage = createSamplePage(sample);
      pageHost.append(currentPage.element);
    }
    // Only the page is replaced when the sample changes; the nav stays in place, so nothing around it redraws.
    if (!sampleArea.isConnected) main.replaceChildren(sampleArea);
    nav.setActive(sample.id);
    setDrawer(false);
    currentPage.show(tab, sub);
    document.title = `${sample.title} \u2014 ${tab === "demo" && sample.id === "ai-workflow" ? "Assistant" : TAB_TITLES[tab]} | ${TITLE}`;
  });
}
export {
  App
};
