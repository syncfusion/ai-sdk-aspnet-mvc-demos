import { createElement } from '../dom.js';
const STORAGE_KEY = "sample-sidebar.open";
const WIDE_QUERY = "(min-width: 1200px)";
const readOpen = () => {
  if (!window.matchMedia(WIDE_QUERY).matches) return false;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved === "1";
  } catch {
  }
  return true;
};
const saveOpen = (open) => {
  try {
    localStorage.setItem(STORAGE_KEY, open ? "1" : "0");
  } catch {
  }
};
function createSampleSidebar(sections, layout) {
  const element = createElement("aside", {
    className: "sample-sidebar",
    id: `sample-sidebar-${sections.map((s) => s.id).join("-")}`,
    attrs: { "aria-label": sections.find((s) => s.label)?.label ?? "Settings and run details" }
  });
  const label = sections.find((s) => s.label)?.label ?? "Settings and run details";
  const toggleButton = createElement("button", {
    className: "sample-sidebar__toggle e-btn e-flat",
    attrs: {
      type: "button",
      "aria-label": `Toggle ${label.toLowerCase()} sidebar`,
      title: label,
      "aria-controls": element.id
    }
  });
  toggleButton.append(
    createElement("span", {
      className: `e-icons ${sections.find((s) => s.icon)?.icon ?? "e-settings"}`,
      attrs: { "aria-hidden": "true" }
    })
  );
  const setOpen = (open) => {
    element.hidden = !open;
    layout.classList.toggle("is-sidebar-collapsed", !open);
    toggleButton.setAttribute("aria-expanded", String(open));
  };
  element.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || window.matchMedia(WIDE_QUERY).matches) return;
    setOpen(false);
    toggleButton.focus();
  });
  const toggle = () => {
    const open = element.hidden;
    setOpen(open);
    saveOpen(open);
  };
  toggleButton.addEventListener("click", toggle);
  setOpen(readOpen());
  const teardowns = sections.map((section) => {
    const wrap = createElement("section", {
      className: "sample-sidebar__section",
      attrs: { "data-section": section.id }
    });
    if (section.title) wrap.append(createElement("h2", { className: "sample-sidebar__title", text: section.title }));
    const body = createElement("div", { className: "sample-sidebar__body" });
    wrap.append(body);
    element.append(wrap);
    return section.mount(body, { reveal: () => setOpen(true), isOpen: () => !element.hidden, toggle });
  });
  return { element, toggleButton, destroy: () => teardowns.forEach((t) => t()) };
}
export {
  createSampleSidebar
};
