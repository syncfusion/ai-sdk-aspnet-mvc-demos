import { GenerativeUIRendererPrimitive } from '../ej2.js';

/**
 * The A2UI surface shared by the samples: a catalog the sample fills with `defineComponent`, and the EJ2 renderer
 * (GenerativeUIRendererPrimitive) that validates the A2UI messages against it and mounts the components. Nothing in the
 * messages is markup or code.
 */
export const VERSION = '1.0';
/** The id of the catalog the samples register. */
export const CATALOG_ID = 'https://syncfusion.com/ai-sdk-samples/catalog.json';

/** A surface of one root component. */
export const singleSurface = (surfaceId, root) => [
  { version: VERSION, createSurface: { surfaceId, catalogId: CATALOG_ID } },
  { version: VERSION, updateComponents: { surfaceId, components: [{ id: 'root', ...root }] } }
];

const components = {};

/** Adds a component to the palette. Call it before the first surface that uses it. */
export function defineComponent(name, component) {
  components[name] = component;
}

const catalog = { id: CATALOG_ID, versions: ['1.0', '0.9.1'], components };

/**
 * Draws a surface into `host`. Returns a teardown. A surface that fails to render reports the error through `onError`,
 * so a card never breaks its page.
 */
export function renderSurface(host, messages, onError) {
  const view = new GenerativeUIRendererPrimitive(
    {
      payload: messages,
      // A payload the catalog rejects ends in Invalid or Error; a component that throws raises nodeError.
      renderStateChange: (args) => {
        if (args.state === 'Invalid' || args.state === 'Error') onError?.(new Error(`A2UI surface ${args.state}`));
      },
      nodeError: (args) => onError?.(args.error)
    },
    host
  );
  view.registerCatalog(catalog);
  return () => view.destroy();
}
