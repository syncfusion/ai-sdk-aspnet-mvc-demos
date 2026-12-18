import { Button } from '../ej2.js';
import { DropDownList } from '../ej2.js';
import { NumericTextBox } from '../ej2.js';
import { createElement } from '../dom.js';
import { MODEL_OPTION_LIMITS, getModelOptions, onModelOptionsChange } from '../sdk/model-mode.js';
function modelOptionFields() {
  const shared = getModelOptions();
  return [
    {
      id: "temperature",
      type: "number",
      label: "Temperature",
      default: shared.temperature,
      ...MODEL_OPTION_LIMITS.temperature,
      shared: "temperature",
      help: "Lower values give more deterministic answers."
    },
    {
      id: "maxOutputTokens",
      type: "number",
      label: "Max output tokens",
      default: shared.maxOutputTokens,
      ...MODEL_OPTION_LIMITS.maxOutputTokens,
      shared: "maxOutputTokens",
      help: "The most tokens one model call may write."
    }
  ];
}
const fmtDefault = (f) => f.type === "number" ? `${f.default}${f.unit ? ` ${f.unit}` : ""}` : f.choices.find((c) => c.value === f.default)?.label ?? f.default;
function renderOptions(options) {
  const fields = options.fields.map((f) => ({ ...f }));
  const form = createElement("form", { className: "opt-form", attrs: { novalidate: "" } });
  const inputs = /* @__PURE__ */ new Map();
  const errors = /* @__PURE__ */ new Map();
  const status = createElement("p", { className: "opt-status", attrs: { role: "status" } });
  const fieldsHost = createElement("div", { className: "opt-fields" });
  form.append(fieldsHost);
  const helps = /* @__PURE__ */ new Map();
  // Apply is enabled only while a field differs from the last applied (or initial) values.
  let refresh = () => {};
  for (const f of fields) {
    const wrap = createElement("div", { className: "opt-field" });
    const id = `opt-${f.id}`;
    wrap.append(createElement("label", { className: "opt-label", text: f.label, attrs: { for: id } }));
    const input = createElement("input", { id });
    wrap.append(input);
    let control;
    if (f.type === "number") {
      const box = new NumericTextBox({
        value: f.default,
        min: f.min,
        max: f.max,
        step: f.step,
        strictMode: false,
        format: f.step < 1 ? "n1" : "n0",
        decimals: f.step < 1 ? 1 : 0,
        showSpinButton: true,
        cssClass: "e-outline",
        change: () => refresh()
      });
      box.appendTo(input);
      control = {
        get: () => box.value === null || box.value === void 0 ? "" : String(box.value),
        text: () => box.element.value,
        set: (v) => {
          box.value = Number(v);
        },
        destroy: () => box.destroy()
      };
    } else {
      const list = new DropDownList({
        dataSource: f.choices.map((c) => ({ text: c.label, value: c.value })),
        fields: { text: "text", value: "value" },
        value: f.default,
        enabled: !f.disabled,
        cssClass: "e-outline",
        change: () => refresh()
      });
      list.appendTo(input);
      control = {
        get: () => String(list.value ?? ""),
        text: () => String(list.value ?? ''),
        set: (v) => {
          list.value = v;
        },
        destroy: () => list.destroy()
      };
    }
    wrap.addEventListener('input', () => refresh());
    inputs.set(f.id, control);
    const base = f.type === "select" && f.note ? f.note : f.help;
    const help = createElement("p", {
      className: "opt-help",
      text: [base, `Default: ${fmtDefault(f)}.`].filter(Boolean).join(" "),
      attrs: { id: `${id}-help` }
    });
    helps.set(f.id, { element: help, base });
    const error = createElement("p", { className: "opt-error", attrs: { id: `${id}-error`, role: "alert" } });
    input.setAttribute("aria-describedby", `${id}-help ${id}-error`);
    errors.set(f.id, error);
    wrap.append(help, error);
    fieldsHost.append(wrap);
  }
  const button = (text, type, cssClass = "") => {
    const el = createElement("button", { attrs: { type } });
    new Button({ content: text, cssClass }).appendTo(el);
    return el;
  };
  const reset = button("Reset to defaults", "button");
  const apply = button("Apply", "submit", "e-primary");
  const actions = createElement("div", { className: "opt-actions" });
  actions.append(reset, apply);
  const footer = createElement("div", { className: "opt-footer" });
  footer.append(status, actions);
  form.append(footer);
  const snapshot = () => fields.map((f) => inputs.get(f.id).text()).join('\u0001');
  let applied = snapshot();
  refresh = () => {
    apply.disabled = snapshot() === applied;
  };
  refresh();
  reset.addEventListener("click", () => {
    for (const f of fields) inputs.get(f.id).set(String(f.default));
    errors.forEach((e) => {
      e.textContent = "";
    });
    status.textContent = "Defaults restored. Press Apply to use them.";
    refresh();
  });
  const collect = () => {
    const values = {};
    let valid = true;
    for (const f of fields) {
      const raw = inputs.get(f.id).get();
      const err = errors.get(f.id);
      err.textContent = "";
      if (f.type === "number") {
        const n = Number(raw);
        if (raw.trim() === "" || !Number.isFinite(n) || n < f.min || n > f.max) {
          err.textContent = `Enter a number from ${f.min} to ${f.max}.`;
          valid = false;
        }
        values[f.id] = n;
      } else values[f.id] = raw;
    }
    return valid ? values : void 0;
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (apply.disabled) return;
    const values = collect();
    if (!values) {
      status.textContent = "";
      return;
    }
    options.apply(values);
    applied = snapshot();
    refresh();
    status.textContent = "Applied. The next request uses these settings; the conversation is unchanged.";
    // The Settings overlay (desktop) closes on this; on narrow screens Settings is a tab and stays.
    form.dispatchEvent(new CustomEvent("sample-options-applied", { bubbles: true }));
  });
  const stopFollowing = onModelOptionsChange(() => {
    const shared = getModelOptions();
    for (const f of fields) {
      if (f.type !== "number" || !f.shared) continue;
      f.default = shared[f.shared];
      inputs.get(f.id).set(String(f.default));
      const help = helps.get(f.id);
      help.element.textContent = [help.base, `Default: ${fmtDefault(f)}.`].filter(Boolean).join(" ");
    }
    const values = collect();
    if (values) {
      options.apply(values);
      applied = snapshot();
      status.textContent = "Updated from the provider connection settings.";
    }
    refresh();
  });
  return {
    element: form,
    destroy: () => {
      stopFollowing();
      inputs.forEach((c) => c.destroy());
      form.remove();
    }
  };
}
export {
  modelOptionFields,
  renderOptions
};
