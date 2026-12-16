import { openAiSettings } from '../components/ai-settings.js';
import { defaultSettings, optionFields, settingsFrom } from './generation/generation-settings.js';
import { createStreamPanel } from './generation/stream-panel.js';

/**
 * Generation and streaming: no AI Assist View. The Demo tab is one prompt, one streamed answer, live stream numbers,
 * Stop and Run again. The Settings tab sets the response mode, temperature, output cap and timeout. The run itself
 * happens on the server (`GenerationModule`); this page only renders the NDJSON events it sends.
 */
export function createRuntime() {
  let settings = defaultSettings();
  let panel;

  return {
    options: {
      fields: optionFields(),
      apply: (values) => {
        settings = settingsFrom(values);
        panel?.refresh();
      }
    },
    mountDemo(host) {
      panel = createStreamPanel({
        settings: () => settings,
        openSettings: () => void openAiSettings()
      });
      const mounted = panel;
      host.append(mounted.element);
      return () => {
        mounted.destroy();
        panel = undefined;
      };
    }
  };
}
