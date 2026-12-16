const KEY = "sb-theme";
const query = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = /* @__PURE__ */ new Set();
let choice = (() => {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
  } catch {
  }
  return "system";
})();
const themeChoice = () => choice;
const resolvedTheme = () => choice === "system" ? query.matches ? "dark" : "light" : choice;
function apply() {
  const dark = resolvedTheme() === "dark";
  const root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  root.classList.toggle("e-dark-mode", dark);
  const light = document.getElementById("ej2-light");
  const night = document.getElementById("ej2-dark");
  if (light) light.media = dark ? "not all" : "all";
  if (night) night.media = dark ? "all" : "not all";
  listeners.forEach((l) => l());
}
function setTheme(next) {
  choice = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
  }
  apply();
}
const onThemeChange = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function initTheme() {
  apply();
  query.addEventListener("change", () => {
    if (choice === "system") apply();
  });
}
export {
  initTheme,
  onThemeChange,
  resolvedTheme,
  setTheme,
  themeChoice
};
