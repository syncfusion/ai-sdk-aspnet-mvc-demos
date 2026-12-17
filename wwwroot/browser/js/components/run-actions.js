import { Button } from '../ej2.js';
import { icon } from './icons.js';
const make = (className, cssClass, label, iconName, iconSize, iconOnly) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = className;
  b.append(icon(iconName, iconSize));
  if (iconOnly) {
    b.setAttribute("aria-label", label);
    b.title = label;
  } else {
    const text = document.createElement("span");
    text.textContent = label;
    b.append(text);
  }
  new Button({ cssClass }).appendTo(b);
  return b;
};
function createRunActions(prefix, options = {}) {
  const stop = make(`run-action run-action--icon ${prefix}-run`, "e-danger", "Stop", "stop", 20, true);
  const again = make(`run-action run-action--icon ${prefix}-again`, "e-primary", "Try again", "refresh", 20, true);
  const clear = make(`run-action run-action--icon ${prefix}-clear`, "e-flat", "Clear", "delete", 22, true);
  const copy = options.copy ? make(`run-action run-action--icon ${prefix}-copy`, "e-flat", "Copy response", "copy", 22, true) : void 0;
  stop.hidden = again.hidden = clear.hidden = true;
  if (copy) copy.hidden = true;
  const element = document.createElement("div");
  element.className = `run-actions ${prefix}-actions`;
  element.append(...copy ? [copy] : [], clear, stop, again);
  return { element, stop, again, clear, copy };
}
export {
  createRunActions
};
