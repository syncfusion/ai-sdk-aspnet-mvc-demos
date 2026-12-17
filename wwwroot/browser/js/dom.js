function createElement(tag, options = {}) {
  const element = document.createElement(tag);
  if (options.className !== void 0) {
    element.className = options.className;
  }
  if (options.id !== void 0) {
    element.id = options.id;
  }
  if (options.text !== void 0) {
    element.textContent = options.text;
  }
  if (options.attrs !== void 0) {
    for (const [name, value] of Object.entries(options.attrs)) {
      element.setAttribute(name, value);
    }
  }
  return element;
}
export {
  createElement
};
