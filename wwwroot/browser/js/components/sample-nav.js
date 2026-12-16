import { createElement } from '../dom.js';
import { samples } from '../samples.js';
import { icon } from './icons.js';
function createSampleNav(onNavigate) {
  const element = createElement("nav", {
    className: "sample-nav",
    id: "sample-nav",
    attrs: { "aria-label": "Samples" }
  });
  const back = createElement("a", { className: "sample-nav__back", attrs: { href: "#/" } });
  back.append(icon("arrow_back", 18), createElement("span", { text: "Home" }));
  element.append(back);
  const list = createElement("ol", { className: "sample-nav__list" });
  const links = /* @__PURE__ */ new Map();
  for (const sample of samples) {
    const li = createElement("li");
    const a = createElement("a", { className: "sample-nav__item", attrs: { href: `#/${sample.id}/demo` } });
    a.append(icon(sample.icon, 18), createElement("span", { text: sample.title }));
    a.addEventListener("click", onNavigate);
    li.append(a);
    list.append(li);
    links.set(sample.id, a);
  }
  back.addEventListener("click", onNavigate);
  element.append(list);
  return {
    element,
    setActive: (id) => links.forEach((a, key) => {
      if (key === id) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }),
    setOpen: (open) => element.classList.toggle("is-open", open),
    isOpen: () => element.classList.contains("is-open")
  };
}
export {
  createSampleNav
};
