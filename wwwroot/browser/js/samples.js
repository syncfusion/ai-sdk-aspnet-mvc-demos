/**
 * The samples exposed by the layout. `id` is the route segment and the navigation key.
 *
 * Each sample's page is its own module, `samples/<id>.js`, exporting `createRuntime()`. `loadSamples()` imports them
 * before the app starts. A sample whose module is missing still gets its catalog card and page, with a note.
 */
export const samples = [
  {
    id: 'ai-workflow',
    icon: 'account_tree',
    tag: 'End-to-end flow',
    title: 'All functionalities',
    description: 'Follow a request from prompt to tool approval to the final AI response.'
  },
  {
    id: 'generation',
    icon: 'stream',
    tag: 'Incremental tokens',
    title: 'Generation and streaming',
    description: 'Watch a response stream in as it is generated, and stop it at any time.'
  },
  {
    id: 'tools-approval',
    icon: 'verified_user',
    tag: 'Human-in-the-loop',
    title: 'Tool calling, authorization, and approval',
    description: 'See how the SDK checks permissions and asks for your approval before a tool runs.'
  },
  {
    id: 'models-fallback',
    icon: 'swap_horiz',
    tag: 'Resilient routing',
    title: 'Providers, model switching, and fallback',
    description: 'Choose a primary and a fallback model, and see which provider answers when the primary fails.'
  },
  {
    id: 'structured-output',
    icon: 'data_object',
    tag: 'Schema validation',
    title: 'Structured output',
    description: 'Generate a schema-validated result and inspect its fields and raw JSON.'
  },
  {
    id: 'diagnostics',
    icon: 'monitoring',
    tag: 'Telemetry and evaluation',
    title: 'Observability and evaluation',
    description: 'Send a prompt, then inspect the run: timeline, tokens, cost, and evaluation tests.'
  }
];

export const defaultSample = samples[0];

export const findSample = (id) => samples.find((sample) => sample.id === id);

const notBuilt = (sample) => () => ({
  mountDemo(host) {
    const note = document.createElement('p');
    note.className = 'pg-empty';
    note.textContent = `${sample.title} is not available in this build.`;
    host.append(note);
    return () => note.remove();
  }
});

export async function loadSamples() {
  await Promise.all(
    samples.map(async (sample) => {
      try {
        sample.create = (await import(`./samples/${sample.id}.js`)).createRuntime;
      } catch (error) {
        if (!(error instanceof TypeError)) console.error(error);
        sample.create = notBuilt(sample);
      }
    })
  );
}
