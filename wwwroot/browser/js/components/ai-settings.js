import { Button } from '../ej2.js';
import { DropDownList } from '../ej2.js';
import { NumericTextBox, TextBox } from '../ej2.js';
import { Dialog } from '../ej2.js';
import { createElement } from '../dom.js';
import {
  MODEL_OPTION_LIMITS,
  PROVIDER_KINDS,
  connectProvider,
  disconnectProvider,
  fetchProviderCatalog,
  getConnection,
  getModelOptions,
  isProxyReachable,
  isOnline,
  setModelOptions
} from '../sdk/model-mode.js';
const SERVER = "server:";
const DEFAULT_PROVIDER = "azure";
const DEFAULT_API_VERSION = "2024-10-21";
const FORMS = {
  azure: {
    endpoint: true,
    apiVersion: true,
    apiKey: true,
    awsKeys: false,
    modelLabel: "Deployment name",
    modelPlaceholder: "e.g. my-gpt-4o-deployment"
  },
  openai: {
    endpoint: false,
    apiVersion: false,
    apiKey: true,
    awsKeys: false,
    modelLabel: "Model",
    modelPlaceholder: "e.g. gpt-4o"
  },
  anthropic: {
    endpoint: false,
    apiVersion: false,
    apiKey: true,
    awsKeys: false,
    modelLabel: "Model",
    modelPlaceholder: "e.g. claude-sonnet-5-5"
  },
  gemini: {
    endpoint: false,
    apiVersion: false,
    apiKey: true,
    awsKeys: false,
    modelLabel: "Model",
    modelPlaceholder: "e.g. gemini-2.5-flash"
  },
  bedrock: {
    endpoint: false,
    apiVersion: false,
    apiKey: false,
    awsKeys: true,
    modelLabel: "Model ID",
    modelPlaceholder: "e.g. us.anthropic.claude-sonnet-4-6"
  }
};
const CHARGES = "Requests go through this app\u2019s ASP.NET Core server to your provider and may incur provider charges. Your keys stay on the server and are not saved in the browser.";
const SHARED = " This server is open to other devices, so everyone using it shares this connection.";
let dialog;
let refreshView;
async function openAiSettings() {
  if (!isProxyReachable() || isOnline()) return; // online, the server's provider is fixed
  dialog ??= build();
  await refreshView?.();
  if (!dialog.visible) dialog.show();
}
function build() {
  const form = createElement("form", { className: "ai-form", attrs: { novalidate: "" } });
  const host = createElement("div");
  document.body.append(host);
  const root = new Dialog({
    header: "Provider connection",
    isModal: true,
    visible: false,
    width: "520px",
    target: document.body,
    position: { X: "center", Y: "center" },
    showCloseIcon: true,
    closeOnEscape: true,
    cssClass: "ai-dialog",
    content: form,
    // Focus moves into the dialog on open, so Escape and the focus trap work from the keyboard.
    open: () => {
      setTimeout(() => {
        if (getConnection().connected) submit.focus();
        else provider.focusIn();
      });
    },
    close: clearSecrets
  });
  root.appendTo(host);
  root.element.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && !document.querySelector(".e-ddl.e-popup-open")) {
        event.stopPropagation();
        root.hide();
      }
    },
    true
  );
  const banner = createElement("p", { className: "ai-banner", attrs: { role: "status" } });
  const row = (id, label, control) => {
    const wrap = createElement("div", { className: "ai-field" });
    const labelEl = createElement("label", { className: "ai-field__label", text: label, attrs: { for: id } });
    wrap.append(labelEl, control);
    const error = createElement("p", { className: "ai-field__error", attrs: { id: `${id}-error`, role: "alert" } });
    control.setAttribute("aria-describedby", `${id}-error`);
    wrap.append(error);
    return { wrap, error, label: labelEl };
  };
  const providerHolder = createElement("div");
  const providerEl = createElement("input", { id: "ai-provider" });
  providerHolder.append(providerEl);
  const provider = new DropDownList({
    dataSource: [],
    fields: { text: "text", value: "value" },
    popupHeight: "280px",
    cssClass: "e-outline",
    change: () => {
      clearErrors();
      paint();
    }
  });
  provider.appendTo(providerEl);
  const textField = (id, placeholder, secret = false) => {
    const holder = createElement("div");
    const el = createElement("input", { id, attrs: { autocomplete: "off", spellcheck: "false" } });
    holder.append(el);
    const box = new TextBox({
      placeholder,
      type: secret ? "Password" : "Text",
      floatLabelType: "Never",
      cssClass: "e-outline"
    });
    box.appendTo(el);
    const field = { box, el, holder };
    if (secret) {
      box.addIcon("append", "e-icons e-eye");
      const reveal = el.parentElement.querySelector(".e-input-group-icon");
      reveal.setAttribute("role", "button");
      reveal.setAttribute("tabindex", "0");
      reveal.setAttribute("aria-label", "Show");
      reveal.setAttribute("aria-pressed", "false");
      const toggle = () => {
        if (busy) return;
        const show = el.type === "password";
        el.type = show ? "text" : "password";
        reveal.setAttribute("aria-pressed", String(show));
        reveal.setAttribute("aria-label", show ? "Hide" : "Show");
        reveal.classList.toggle("e-eye", !show);
        reveal.classList.toggle("e-eye-slash", show);
      };
      reveal.addEventListener("click", toggle);
      reveal.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggle();
        }
      });
      field.reveal = reveal;
    }
    return field;
  };
  const endpointF = textField("ai-endpoint", "https://your-resource.openai.azure.com");
  const apiVersionF = textField("ai-api-version", DEFAULT_API_VERSION);
  const keyF = textField("ai-key", "Paste your API key", true);
  const accessKeyF = textField("ai-access-key", "AKIA\u2026");
  const secretKeyF = textField("ai-secret-key", "Paste your secret access key", true);
  const regionF = textField("ai-region", "us-east-1");
  const modelF = textField("ai-model", "");
  const textFields = [endpointF, apiVersionF, keyF, accessKeyF, secretKeyF, regionF, modelF];
  const secretFields = [keyF, secretKeyF];
  const numberHolders = /* @__PURE__ */ new Map();
  const numberField = (id, value, limits) => {
    const input = createElement("input", { id });
    const box = new NumericTextBox({
      value,
      min: limits.min,
      max: limits.max,
      step: limits.step,
      strictMode: false,
      format: limits.step < 1 ? "n1" : "n0",
      decimals: limits.step < 1 ? 1 : 0,
      showSpinButton: true,
      cssClass: "e-outline"
    });
    numberHolders.set(id, createElement("div"));
    numberHolders.get(id).append(input);
    box.appendTo(input);
    return box;
  };
  const options = getModelOptions();
  const temperature = numberField("ai-temperature", options.temperature, MODEL_OPTION_LIMITS.temperature);
  const maxTokens = numberField("ai-max-tokens", options.maxOutputTokens, MODEL_OPTION_LIMITS.maxOutputTokens);
  const fProvider = row("ai-provider", "Provider", providerHolder);
  const fEndpoint = row("ai-endpoint", "Endpoint", endpointF.holder);
  const fApiVersion = row("ai-api-version", "API version", apiVersionF.holder);
  const fKey = row("ai-key", "API key", keyF.holder);
  const fAccessKey = row("ai-access-key", "Access key ID", accessKeyF.holder);
  const fSecretKey = row("ai-secret-key", "Secret access key", secretKeyF.holder);
  const fRegion = row("ai-region", "Region", regionF.holder);
  const fModel = row("ai-model", "Model", modelF.holder);
  const fTemperature = row("ai-temperature", "Temperature", numberHolders.get("ai-temperature"));
  const fMaxTokens = row("ai-max-tokens", "Max output tokens", numberHolders.get("ai-max-tokens"));
  const errors = {
    endpoint: fEndpoint.error,
    apiVersion: fApiVersion.error,
    apiKey: fKey.error,
    accessKeyId: fAccessKey.error,
    secretAccessKey: fSecretKey.error,
    region: fRegion.error,
    model: fModel.error,
    temperature: fTemperature.error,
    maxOutputTokens: fMaxTokens.error,
    banner
  };
  const wrapperOf = (box) => box.element.parentElement;
  const fieldBoxes = {
    endpoint: wrapperOf(endpointF.box),
    apiVersion: wrapperOf(apiVersionF.box),
    apiKey: wrapperOf(keyF.box),
    accessKeyId: wrapperOf(accessKeyF.box),
    secretAccessKey: wrapperOf(secretKeyF.box),
    region: wrapperOf(regionF.box),
    model: wrapperOf(modelF.box),
    temperature: wrapperOf(temperature),
    maxOutputTokens: wrapperOf(maxTokens)
  };
  const generation = createElement("div", { className: "ai-generation" });
  generation.append(
    createElement("p", {
      className: "ai-field__help",
      text: "Used by every sample. A sample\u2019s Settings tab can change them for that sample."
    }),
    fTemperature.wrap,
    fMaxTokens.wrap
  );
  const note = createElement("p", { className: "ai-note" });
  const charges = createElement("p", { className: "ai-note ai-note--charges" });
  const button = (text, type, cssClass = "") => {
    const el = createElement("button", { attrs: { type } });
    new Button({ content: text, cssClass }).appendTo(el);
    return el;
  };
  const clear = button("Clear", "button", "e-flat");
  const disconnect = button("Disconnect", "button", "e-flat ai-disconnect");
  const cancel = button("Cancel", "button");
  const submit = button("Connect", "submit", "e-primary");
  const actions = createElement("div", { className: "ai-form__actions" });
  actions.append(clear, disconnect, cancel, submit);
  const body = createElement("div", { className: "ai-form__body" });
  const footer = createElement("div", { className: "ai-form__footer" });
  footer.append(note, charges, actions);
  body.append(
    banner,
    fProvider.wrap,
    fEndpoint.wrap,
    fApiVersion.wrap,
    fKey.wrap,
    fAccessKey.wrap,
    fSecretKey.wrap,
    fRegion.wrap,
    fModel.wrap,
    generation
  );
  form.append(body, footer);
  let servers = [];
  let busy = false;
  const chosen = () => String(provider.value ?? DEFAULT_PROVIDER);
  const isServer = () => chosen().startsWith(SERVER);
  const layout = () => FORMS[chosen()] ?? FORMS[DEFAULT_PROVIDER];
  function clearSecrets() {
    for (const f of secretFields) {
      f.box.value = "";
      f.el.type = "password";
      f.reveal?.setAttribute("aria-pressed", "false");
      f.reveal?.classList.replace("e-eye-slash", "e-eye");
    }
  }
  const clearErrors = () => {
    Object.values(errors).forEach((e) => {
      e.textContent = "";
    });
    Object.values(fieldBoxes).forEach((b) => b?.classList.remove("e-error"));
    banner.className = "ai-banner";
  };
  const showError = (list) => {
    clearErrors();
    for (const e of list) {
      errors[e.field].textContent = e.message;
      fieldBoxes[e.field]?.classList.add("e-error");
    }
    if (!errors.banner.textContent) errors.banner.textContent = "Could not verify credentials. Check the values above.";
    banner.className = "ai-banner is-error";
  };
  const paint = () => {
    const c = getConnection();
    const connected = c.connected && !busy;
    const server = isServer();
    const f = layout();
    const typed = !server && !connected;
    fProvider.wrap.hidden = connected;
    fEndpoint.wrap.hidden = !(typed && f.endpoint);
    fApiVersion.wrap.hidden = !(typed && f.apiVersion);
    fKey.wrap.hidden = !(typed && f.apiKey);
    fAccessKey.wrap.hidden = !(typed && f.awsKeys);
    fSecretKey.wrap.hidden = !(typed && f.awsKeys);
    fRegion.wrap.hidden = !(typed && f.awsKeys);
    fModel.wrap.hidden = !typed;
    fModel.label.textContent = f.modelLabel;
    modelF.box.placeholder = f.modelPlaceholder;
    for (const c2 of [provider, ...textFields.map((t) => t.box), temperature, maxTokens]) c2.enabled = !busy;
    for (const el of [clear, cancel, submit, disconnect]) el.disabled = busy;
    // Disabling the focused control drops focus to <body>, where the dialog's Escape handler no longer hears keys.
    if (!busy && !root.element.contains(document.activeElement) && root.visible) submit.focus();
    for (const s of secretFields) s.reveal?.setAttribute("aria-disabled", String(busy));
    clear.hidden = connected;
    disconnect.hidden = !connected;
    submit.classList.toggle("is-busy", busy);
    submit.textContent = busy ? "Connecting\u2026" : connected ? "Save & return" : "Connect";
    if (connected) {
      banner.textContent = `\u2713 Connected to ${c.provider} (${c.model})${c.keyHint ? ` \xB7 key ${c.keyHint}` : ""}`;
      banner.className = "ai-banner is-ok";
      note.textContent = "Verified for tool calling and structured output.";
    } else if (!banner.classList.contains("is-error")) {
      banner.textContent = busy ? "Checking the provider\u2026" : "";
      banner.className = busy ? "ai-banner is-busy" : "ai-banner";
      note.textContent = "Supports tool calling and structured JSON output.";
    }
    charges.textContent = CHARGES + (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) ? "" : SHARED);
  };
  const fillProviders = () => {
    const keep = chosen();
    const data = [
      ...PROVIDER_KINDS.map((k) => ({ text: k.label, value: k.kind })),
      // No group header in the list, so the server-side entries say where they come from in their own label.
      ...servers.filter((s) => s.configured).map((s) => ({ text: `${s.label} (this server)`, value: `${SERVER}${s.id}` }))
    ];
    provider.dataSource = data;
    provider.dataBind();
    provider.value = data.some((d) => d.value === keep) ? keep : DEFAULT_PROVIDER;
  };
  const showSavedOptions = () => {
    const saved = getModelOptions();
    temperature.value = saved.temperature;
    maxTokens.value = saved.maxOutputTokens;
  };
  refreshView = async () => {
    try {
      servers = await fetchProviderCatalog();
    } catch {
      servers = [];
    }
    fillProviders();
    clearErrors();
    clearSecrets();
    showSavedOptions();
    paint();
  };
  const readOptions = () => {
    const problems = [];
    const t = Number(temperature.value);
    const m = Number(maxTokens.value);
    const { temperature: tl, maxOutputTokens: ml } = MODEL_OPTION_LIMITS;
    if (temperature.value === null || !Number.isFinite(t) || t < tl.min || t > tl.max)
      problems.push({ field: "temperature", message: `Enter a number from ${tl.min} to ${tl.max}.` });
    if (maxTokens.value === null || !Number.isFinite(m) || m < ml.min || m > ml.max)
      problems.push({ field: "maxOutputTokens", message: `Enter a number from ${ml.min} to ${ml.max}.` });
    if (problems.length) {
      clearErrors();
      for (const p of problems) {
        errors[p.field].textContent = p.message;
        fieldBoxes[p.field]?.classList.add("e-error");
      }
      return void 0;
    }
    return { temperature: t, maxOutputTokens: m };
  };
  clear.addEventListener("click", () => {
    for (const t of textFields) t.box.value = "";
    clearErrors();
    paint();
  });
  cancel.addEventListener("click", () => root.hide());
  disconnect.addEventListener("click", () => {
    void disconnectProvider().then(() => refreshView?.());
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const shared = readOptions();
    if (!shared) return;
    if (getConnection().connected) {
      setModelOptions(shared);
      root.hide();
      return;
    }
    busy = true;
    clearErrors();
    paint();
    const body2 = isServer() ? { serverProviderId: chosen().slice(SERVER.length) } : {
      kind: chosen(),
      endpoint: endpointF.box.value.trim(),
      apiVersion: apiVersionF.box.value.trim(),
      apiKey: keyF.box.value,
      accessKeyId: accessKeyF.box.value.trim(),
      secretAccessKey: secretKeyF.box.value,
      region: regionF.box.value.trim(),
      model: modelF.box.value.trim()
    };
    void connectProvider(body2).then((result) => {
      busy = false;
      if (result.ok) {
        setModelOptions(shared);
        clearSecrets();
        paint();
        root.hide();
        return;
      }
      showError(result.errors);
      paint();
    });
  });
  return root;
}
export {
  openAiSettings
};
