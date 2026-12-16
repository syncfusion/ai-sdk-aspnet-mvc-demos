import { onConnectionChange } from '../sdk/model-mode.js';
import { mountStructured } from './structured-output/structured-view.js';
import { createStructured, optionFields } from './structured-output/structured-state.js';

/**
 * Structured output draws its own panels (no AI Assist View): the prompt chips, the result card and the JSON payload.
 * The run is the server's (`StructuredOutputModule`); this page folds its updates into one state and draws it.
 */
export function createRuntime() {
  const listeners = new Set();
  const controller = createStructured(() => listeners.forEach((l) => l()));
  return {
    options: {
      fields: optionFields(),
      apply: (v) =>
        controller.apply({
          temperature: Number(v.temperature),
          maxOutputTokens: Number(v.maxOutputTokens)
        })
    },
    mountDemo(host) {
      const subscribe = (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      };
      const teardown = mountStructured(host, controller, subscribe);
      // A new provider (or Disconnect) changes the model behind the runner: stop the current run.
      const stopModeWatch = onConnectionChange(() => controller.stop());
      return () => {
        stopModeWatch();
        controller.destroy();
        teardown();
      };
    }
  };
}
