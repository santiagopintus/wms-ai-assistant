import { chatErrorKind } from './chat-error';

describe('chatErrorKind', () => {
  it.each([
    ['{"error":"rate_limited","message":"Too many messages."}', 'rateLimited'],
    ['{"error":"mcp_unavailable","message":"down"}', 'unavailable'],
    ['{"error":"invalid_request"}', 'generic'],
    ['Failed to fetch', 'generic'],
    ['null', 'generic'],
  ])('%s -> %s', (message, kind) => {
    expect(chatErrorKind(new Error(message))).toBe(kind);
  });

  it('treats no error as generic', () => {
    expect(chatErrorKind(undefined)).toBe('generic');
  });
});
