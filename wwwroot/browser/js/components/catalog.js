import { createElement } from '../dom.js';
import { samples } from '../samples.js';
import { icon } from './icons.js';
function createCatalog() {
  const page = createElement("section", { className: "catalog", attrs: { "aria-labelledby": "catalog-title" } });
  page.append(
    createElement("h1", { className: "catalog__title", id: "catalog-title", text: "AI SDK Samples" }),
    createElement("p", {
      className: "catalog__intro",
      text: "Run each interactive sample with your own AI provider, and inspect its C# implementation."
    })
  );
  const grid = createElement("ul", { className: "catalog__grid" });
  for (const sample of samples) {
    const li = createElement("li", { className: "catalog__item" });
    const card = createElement("a", { className: "catalog-card", attrs: { href: `#/${sample.id}/demo` } });
    const head = createElement("div", { className: "catalog-card__head" });
    const mark = createElement("span", { className: "catalog-card__icon" });
    mark.append(icon(sample.icon, 22));
    head.append(mark, createElement("span", { className: "catalog-card__tag", text: sample.tag }));
    const open = createElement("span", { className: "catalog-card__open" });
    open.append(createElement("span", { text: "Open sample" }), icon("arrow_forward", 16));
    card.append(
      head,
      createElement("h2", { className: "catalog-card__title", text: sample.title }),
      createElement("p", { className: "catalog-card__desc", text: sample.description }),
      open
    );
    li.append(card);
    grid.append(li);
  }
  page.append(grid);
  return page;
}
export {
  createCatalog
};
