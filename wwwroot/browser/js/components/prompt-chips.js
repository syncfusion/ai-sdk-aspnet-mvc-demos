import { ChipList } from '../ej2.js';
import { createElement } from '../dom.js';
function createPromptChips(options) {
  const element = createElement("div", {
    className: `prompt-chips${options.className ? ` ${options.className}` : ""}`,
    attrs: { role: "group", "aria-label": options.label }
  });
  const host = createElement("div");
  element.append(host);
  const list = new ChipList({
    chips: options.chips.map((c) => ({ text: c.label, value: c.id })),
    selection: "None",
    click: (args) => {
      if (!list.enabled || !enabled || selectedId !== void 0) return;
      const chip = options.chips[args.index ?? -1] ?? options.chips.find((c) => c.label === args.text);
      if (chip) options.onSelect(chip);
    }
  });
  list.appendTo(host);
  let enabled = true;
  let selectedId;
  const paint = () => {
    const nodes = [...element.querySelectorAll(".e-chip")];
    nodes.forEach((node, i) => {
      const chip = options.chips[i];
      const chosen = selectedId !== void 0 && chip?.id === selectedId;
      const blocked = !chosen && (!enabled || selectedId !== void 0);
      node.classList.toggle("is-selected", chosen);
      node.classList.toggle("is-muted", blocked);
      if (selectedId !== void 0) node.setAttribute("aria-pressed", String(chosen));
      else node.removeAttribute("aria-pressed");
      node.setAttribute("aria-disabled", String(blocked));
      node.setAttribute("tabindex", blocked ? "-1" : "0");
      const text = node.querySelector(".e-chip-text");
      if (text && chip) text.textContent = chip.label;
    });
    element.classList.toggle("is-disabled", !enabled);
    element.classList.toggle("has-selection", selectedId !== void 0);
  };
  return {
    element,
    setEnabled(next) {
      enabled = next;
      list.enabled = next || selectedId !== void 0;
      paint();
    },
    select(id) {
      selectedId = id;
      list.enabled = enabled || id !== void 0;
      paint();
    },
    destroy() {
      list.destroy();
      element.remove();
    }
  };
}
export {
  createPromptChips
};
