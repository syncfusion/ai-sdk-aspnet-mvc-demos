// The EJ2 controls come from the vendored bundle `wwwroot/scripts/ej2.min.js`, linked in the Razor view, which exposes
// one namespace per package on the global `ej`. Every module imports its controls from here, so no bundler is needed.
// Empty namespaces when the bundle failed to load, so importing this module cannot throw; index.js shows the error panel.
const e = new Proxy(globalThis.ej ?? {}, { get: (target, name) => target[name] ?? {} });

export const { registerLicense } = e.base;
export const { Button, ChipList } = e.buttons;
export const { DropDownButton } = e.splitbuttons;
export const { DropDownList } = e.dropdowns;
export const { NumericTextBox, TextBox } = e.inputs;
export const { Dialog, createSpinner, showSpinner, hideSpinner } = e.popups;
export const { Tab } = e.navigations;
export const { AIAssistView, ModelSelectorPrimitive, AgentTracePrimitive, AgentActivityPrimitive, GenerativeUIRendererPrimitive } = e.interactivechat;

/** The chart package (in the bundle). Resolves with `ej.charts`. */
export async function loadCharts() {
  return e.charts;
}

/** The barcode generator package (in the bundle, QR code). Resolves with `ej.barcodegenerator`. */
export async function loadBarcode() {
  return e.barcodegenerator;
}
