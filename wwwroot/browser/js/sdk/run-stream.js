import { readError, visitorHeaders } from './model-mode.js';

/**
 * Starts a server-side SDK run and reads its NDJSON event stream.
 *
 * `POST /api/run/<sample>/<action>` runs the sample on the server with `SfRunner`; every line of the response is one
 * JSON event that the sample's page turns into UI. `onEvent` is called once per line, in order. Resolves when the
 * stream ends. Aborting `signal` closes the connection, which cancels the run on the server.
 */
export async function streamRun(sample, action, body, onEvent, signal) {
  const res = await fetch(`/api/run/${sample}${action ? `/${action}` : ''}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(await visitorHeaders()) },
    body: JSON.stringify(body ?? {}),
    signal
  });
  if (!res.ok || !res.body) throw await readError(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handle = (line) => {
    if (line.trim()) onEvent(JSON.parse(line));
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    lines.forEach(handle);
  }
  handle(buffer);
}

/** A plain JSON call to a sample's server endpoint (for example an approval decision or a reset). */
export async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(await visitorHeaders()) },
    body: JSON.stringify(body ?? {})
  });
  if (!res.ok) throw await readError(res);
  return res.status === 204 ? undefined : await res.json();
}
