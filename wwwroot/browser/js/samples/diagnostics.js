import { modelOptionFields } from '../components/options.js';
import { onConnectionChange } from '../sdk/model-mode.js';
import { createObservability } from './diagnostics/obs-view.js';

const optionFields = () => [...modelOptionFields()];

/**
 * Observability and evaluation. The run, its trace spans, its cost and its evaluation all come from the server
 * (`DiagnosticsModule`); this page draws them and keeps the last 20 runs in memory.
 */
export function createRuntime() {
  const model = createObservability();
  let mounted;
  return {
    options: { fields: optionFields(), apply: (values) => { model.apply(values); mounted?.refresh(); } },
    mountDemo(host) {
      mounted = model.mount(host);
      // A new provider (or Disconnect) changes the model behind the runner: stop the current run.
      const unsubscribe = onConnectionChange(() => {
        mounted?.stop();
        mounted?.refresh();
      });
      return () => {
        unsubscribe();
        mounted?.destroy();
        mounted = undefined;
      };
    }
  };
}
