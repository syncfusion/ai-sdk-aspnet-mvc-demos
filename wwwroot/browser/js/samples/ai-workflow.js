import { openAiSettings } from '../components/ai-settings.js';
import { onConnectionChange } from '../sdk/model-mode.js';
import { createWorkflow } from './ai-workflow/app.js';
import { createBankingApp } from './ai-workflow/banking-app.js';
import { defaultSettings, optionFields, settingsFrom } from './ai-workflow/settings.js';

/**
 * All functionalities: a banking app (App tab) and its assistant. The whole run (scope gate, guardrails, router, four agents,
 * 13 tools, review cards, audit) happens on the server (`AiWorkflowModule`); this page draws its NDJSON events. The bank lives
 * on the server and both tabs work on it, so opening the sample starts it from the seed again.
 */
export function createRuntime() {
  let settings = defaultSettings();
  // The App tab reads the bank when it is shown and when the assistant's run or a review decision ends.
  const app = createBankingApp('ai-workflow');
  const workflow = createWorkflow({
    settings: () => settings,
    openSettings: () => void openAiSettings(),
    onBankChange: () => void app.refresh()
  });
  void workflow.ready.then(() => app.refresh());
  return {
    appTab: { label: 'App', element: app.element },
    onAppRoute: (sub) => app.show(sub),
    demoLabel: 'Assistant',
    options: {
      fields: optionFields(),
      apply: (values) => {
        settings = settingsFrom(values);
      }
    },
    extraTab: { label: 'Run timeline', element: workflow.timeline.element },
    mountDemo(host) {
      host.append(workflow.element);
      // A new provider (or Disconnect) changes the model behind the run: stop the current run; the next one uses the new one.
      const unsubscribe = onConnectionChange(() => workflow.stop());
      return () => {
        unsubscribe();
        workflow.destroy();
        app.destroy();
      };
    }
  };
}
