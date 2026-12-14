'use client';

import { createContext, useContext } from 'react';

export interface ChatActions {
  /** Send a follow-up question as if the admin had typed it. */
  ask: (text: string) => void;
  /** Re-run the last assistant turn. */
  retry: () => void;
  /** Interactive components disable themselves while a reply is streaming. */
  isBusy: boolean;
}

const noop = () => {};

const ChatActionsContext = createContext<ChatActions>({ ask: noop, retry: noop, isBusy: false });

export const ChatActionsProvider = ChatActionsContext.Provider;

export function useChatActions() {
  return useContext(ChatActionsContext);
}
