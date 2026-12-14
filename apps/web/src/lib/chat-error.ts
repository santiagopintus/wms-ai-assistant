/** Error codes the backend's /api/chat returns as JSON (`{ error: code }`). */
export type ChatErrorKind = 'rateLimited' | 'unavailable' | 'generic';

/**
 * useChat reports a failed request with the response body as the message.
 * Map the backend's error code to a UI message key; anything else is generic.
 */
export function chatErrorKind(error: Error | undefined): ChatErrorKind {
  if (!error) return 'generic';
  try {
    const code = (JSON.parse(error.message) as { error?: unknown }).error;
    if (code === 'rate_limited') return 'rateLimited';
    if (code === 'mcp_unavailable') return 'unavailable';
  } catch {
    // Not JSON: a network failure or a stream error.
  }
  return 'generic';
}
