import { openAiSettings } from '../components/ai-settings.js';
import { onConnectionChange } from '../sdk/model-mode.js';
import { postJson } from '../sdk/run-stream.js';
import { createCheckPanel } from './tools-approval/check-panel.js';
import { defaultSettings, optionFields, settingsFrom } from './tools-approval/tools-settings.js';

/**
 * Tool calling, authorization, and approval. No AI Assist View: the Demo tab shows one prompt, the SDK's permission
 * decision and, when a tool needs it, an approval card that pauses the run. The run happens on the server
 * (`ToolsApprovalModule`), which holds the in-memory orders; opening the sample starts them from the seed again.
 */
export function createRuntime() {
  let settings = defaultSettings();
  postJson('/api/run/tools-approval/reset').catch(() => undefined);

  return {
    options: {
      fields: optionFields(),
      apply: (values) => {
        settings = settingsFrom(values);
      }
    },
    mountDemo(host) {
      const panel = createCheckPanel({ settings: () => settings, openSettings: () => void openAiSettings() });
      host.append(panel.element);
      // A new provider (or Disconnect) changes the model behind the run: stop the current run; the next one uses the new one.
      const unsubscribe = onConnectionChange(() => panel.stop());
      return () => {
        unsubscribe();
        panel.destroy();
      };
    }
  };
}
