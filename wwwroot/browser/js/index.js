import { App } from './App.js';
import { loadSamples } from './samples.js';
import { initTheme } from './theme.js';

if (!globalThis.ej) {
  // The view's onerror handlers name the file; this covers a bundle that never ran at all.
  if (!document.getElementById('sf-load-error')) globalThis.sfLoadFailed?.('scripts/ej2.min.js', 'unknown');
} else {
  initTheme();
  await loadSamples();
  App(document.getElementById('root'));
}
