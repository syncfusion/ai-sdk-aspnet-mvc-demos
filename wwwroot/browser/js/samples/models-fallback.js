import { createFallbackDemo } from './models-fallback/fallback-demo.js';
import { defaultSettings, optionFields, settingsFrom } from './models-fallback/fallback-settings.js';

/**
 * Providers, model switching, and fallback. The page picks a primary and a fallback; the router, the retries, the
 * simulated outage of the primary and the attempt rows are the server's (`ModelsFallbackModule`).
 */
export function createRuntime() {
  let settings = defaultSettings();
  const demo = createFallbackDemo({ settings: () => settings });

  return {
    options: {
      fields: optionFields(),
      apply: (values) => {
        settings = settingsFrom(values);
        demo.repaint();
      }
    },
    mountDemo: (host) => demo.mount(host)
  };
}
