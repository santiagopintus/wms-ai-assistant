import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';

import messages from '../../messages/en.json';
import { ChatActionsProvider, type ChatActions } from '@/components/generative/chat-actions';

/** Render with English messages and spy-able chat actions. */
export function renderWithChat(ui: ReactElement, actions: Partial<ChatActions> = {}) {
  const value: ChatActions = { ask: jest.fn(), retry: jest.fn(), isBusy: false, ...actions };
  const result = render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <ChatActionsProvider value={value}>{ui}</ChatActionsProvider>
    </NextIntlClientProvider>
  );
  return { ...result, actions: value };
}
