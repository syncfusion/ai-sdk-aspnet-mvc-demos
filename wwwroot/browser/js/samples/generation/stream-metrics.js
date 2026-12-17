/** Pure helpers for the stream strip. Live numbers are estimates (4 characters per token) and are shown with `≈`. */
export const estimateTokens = (chars) => Math.round(chars / 4);

export const tokensPerSecond = (tokens, elapsedMs) => (elapsedMs > 0 ? Math.round(tokens / (elapsedMs / 1000)) : 0);

export function formatDuration(ms) {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} seconds`;
}

/** `148 tokens · TTFT 12 ms · 3.6 s`; parts the run record did not carry are left out. */
export function metricsText(m) {
  return [
    m.tokens != null ? `${m.tokens} tokens` : '',
    m.ttftMs != null ? `TTFT ${Math.round(m.ttftMs)} ms` : '',
    m.durationMs != null ? formatDuration(m.durationMs) : ''
  ]
    .filter(Boolean)
    .join(' \u00b7 ');
}
