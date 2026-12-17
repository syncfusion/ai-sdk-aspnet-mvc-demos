const ROUTE_PREFIX = "#/";
const TABS = ["app", "demo", "code", "api", "options", "timeline"];
function readRoute() {
  const hash = window.location.hash;
  const path = hash.startsWith(ROUTE_PREFIX) ? decodeURIComponent(hash.slice(ROUTE_PREFIX.length)) : "";
  const [sampleId = "", tab = "", ...rest] = path.split("/");
  return { sampleId, tab, sub: rest.join("/") };
}
function routeHash(sampleId, tab = "demo", sub = "") {
  return `${ROUTE_PREFIX}${[sampleId, tab, sub].filter(Boolean).join("/")}`;
}
function writeRoute(sampleId, tab = "demo", sub = "") {
  const next = routeHash(sampleId, tab, sub);
  if (window.location.hash !== next) window.location.hash = next;
}
function replaceRoute(sampleId, tab = "demo", sub = "") {
  history.replaceState(null, "", routeHash(sampleId, tab, sub));
}
const isTab = (value) => TABS.includes(value);
const normalizeTab = (value) => value === "source" ? "code" : value;
const isCatalog = (route) => route.sampleId === "";
function writeCatalogRoute() {
  if (window.location.hash !== ROUTE_PREFIX) window.location.hash = ROUTE_PREFIX;
}
function startRouter(onChange) {
  const handleChange = () => onChange(readRoute());
  window.addEventListener("hashchange", handleChange);
  handleChange();
  return () => window.removeEventListener("hashchange", handleChange);
}
export {
  TABS,
  isCatalog,
  isTab,
  normalizeTab,
  readRoute,
  replaceRoute,
  routeHash,
  startRouter,
  writeCatalogRoute,
  writeRoute
};
