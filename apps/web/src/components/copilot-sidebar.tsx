'use client';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { Check, Copy, RotateCcw, SendHorizonal, Sparkles, SquarePen } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { ChatActionsProvider, type ChatActions } from '@/components/generative/chat-actions';
import { ToolResult } from '@/components/generative/tool-result';
import { MarkdownMessage } from '@/components/markdown-message';
import { SlowServerNotice } from '@/components/slow-server-notice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { chatErrorKind } from '@/lib/chat-error';
import { hasVisibleContent, isToolPart, messageText, renderableToolParts } from '@/lib/tool-parts';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:4000';

const ERROR_MESSAGE = {
  generic: 'error',
  rateLimited: 'errorRateLimited',
  unavailable: 'errorUnavailable',
} as const;

const SUGGESTIONS = ['lowStock', 'topSellers', 'trend', 'fullInventory'] as const;

// How close to the bottom still counts as "following" the conversation.
const STICK_TO_BOTTOM_PX = 80;

// Larger touch targets below lg, where the app is likely used with a finger.
const ACTION_BUTTON_CLASS = 'size-9 text-muted-foreground lg:size-6';

function CopyButton({ text }: { text: string }) {
  const t = useTranslations('Dashboard.copilot');
  const [isCopied, setIsCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch {
      // Clipboard access can be denied; the button just doesn't confirm.
    }
  }

  const label = isCopied ? t('copied') : t('copy');

  return (
    <Button
      variant="ghost"
      size="icon-xs"
      onClick={handleCopy}
      aria-label={label}
      title={label}
      className={ACTION_BUTTON_CLASS}
    >
      {isCopied ? <Check className="text-success" /> : <Copy />}
    </Button>
  );
}

/**
 * An assistant turn in stream order: each tool call renders as its component
 * (skeleton while running) and text parts as markdown, so the table or chart
 * appears as soon as the tool returns, before the reply text streams in.
 */
function AssistantParts({ message }: { message: UIMessage }) {
  const toolParts = new Set(renderableToolParts(message));

  return (
    <div className="flex flex-col gap-2">
      {message.parts.map((part, index) => {
        if (part.type === 'text') {
          return part.text ? <MarkdownMessage key={index} text={part.text} /> : null;
        }
        if (isToolPart(part) && toolParts.has(part)) {
          return <ToolResult key={part.toolCallId} part={part} />;
        }
        return null;
      })}
    </div>
  );
}

function TypingIndicator() {
  const t = useTranslations('Dashboard.copilot');

  return (
    <div className="flex flex-col gap-2">
      <div role="status" aria-label={t('thinking')} className="flex h-6 items-center gap-1">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-1.5 animate-bounce rounded-full bg-primary/70"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </div>
      <SlowServerNotice delayMs={5000} />
    </div>
  );
}

export function CopilotSidebar({ isVisible }: { isVisible: boolean }) {
  const t = useTranslations('Dashboard.copilot');
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);

  // A new id makes useChat start over with a fresh, empty chat.
  const [conversation, setConversation] = useState(0);
  const { messages, sendMessage, regenerate, stop, status, error } = useChat({
    id: `copilot-${conversation}`,
    transport: new DefaultChatTransport({ api: `${BACKEND_URL}/api/chat` }),
  });

  const isBusy = status === 'submitted' || status === 'streaming';
  // Hide the empty assistant message that exists before the first part arrives.
  const visibleMessages = messages.filter(hasVisibleContent);
  const lastMessage = messages[messages.length - 1];
  const isAwaitingText =
    isBusy && (lastMessage?.role !== 'assistant' || messageText(lastMessage).length === 0);
  const lastVisibleMessage = visibleMessages[visibleMessages.length - 1];

  // Refocus after a reply, but only with a mouse: on touch devices this would
  // pop open the keyboard over the answer.
  useEffect(() => {
    if (!isBusy && isVisible && window.matchMedia('(pointer: fine)').matches) {
      inputRef.current?.focus();
    }
  }, [isBusy, isVisible]);

  // Hiding the panel on mobile resets its scroll position, so isVisible is a
  // dependency as well.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller && isFollowing.current) scroller.scrollTop = scroller.scrollHeight;
  }, [messages, isAwaitingText, error, isVisible]);

  function handleScroll() {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const distance = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    isFollowing.current = distance < STICK_TO_BOTTOM_PX;
  }

  function send(text: string) {
    if (!text || isBusy) return;
    isFollowing.current = true;
    sendMessage({ text });
    setDraft('');
  }

  function startNewConversation() {
    stop();
    isFollowing.current = true;
    setConversation((n) => n + 1);
    // The button unmounts with the messages; don't lose keyboard focus.
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
  }

  const chatActions: ChatActions = { ask: send, retry: () => regenerate(), isBusy };

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    send(draft.trim());
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 px-4">
        <Sparkles className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">{t('title')}</h2>
        {messages.length > 0 && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={startNewConversation}
            aria-label={t('newConversation')}
            title={t('newConversation')}
            className="ml-auto size-9 text-muted-foreground lg:size-8"
          >
            <SquarePen />
          </Button>
        )}
      </div>

      <Separator />

      <ChatActionsProvider value={chatActions}>
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"
        >
          {messages.length === 0 ? (
            <div className="flex min-h-full flex-col justify-center gap-4">
              <div className="text-center">
                <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-accent text-primary">
                  <Sparkles className="size-5" />
                </span>
                <p className="text-sm text-muted-foreground">{t('emptyState')}</p>
              </div>
              <div className="flex flex-col gap-2">
                {SUGGESTIONS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => send(t(`suggestions.${key}`))}
                    className="rounded-lg border bg-background px-3 py-2.5 text-left text-sm transition-colors hover:border-primary/40 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    {t(`suggestions.${key}`)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {visibleMessages.map((message) =>
                message.role === 'user' ? (
                  <div
                    key={message.id}
                    className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 break-words text-primary-foreground"
                  >
                    <MarkdownMessage text={messageText(message)} />
                  </div>
                ) : (
                  <div key={message.id} className="min-w-0">
                    <AssistantParts message={message} />
                    {(!isBusy || message !== lastVisibleMessage) && (
                      <div className="mt-1 -ml-1 flex items-center gap-0.5">
                        {messageText(message) && <CopyButton text={messageText(message)} />}
                        {!isBusy && message === lastVisibleMessage && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => regenerate()}
                            aria-label={t('retry')}
                            title={t('retry')}
                            className={ACTION_BUTTON_CLASS}
                          >
                            <RotateCcw />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )
              )}
              {isAwaitingText && <TypingIndicator />}
              {error && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                >
                  {t(ERROR_MESSAGE[chatErrorKind(error)])}
                  <Button variant="outline" size="xs" onClick={() => regenerate()}>
                    <RotateCcw />
                    {t('retry')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </ChatActionsProvider>

      <Separator />

      <form onSubmit={handleSubmit} className="flex shrink-0 items-center gap-2 p-3">
        <Input
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('inputPlaceholder')}
          aria-label={t('inputPlaceholder')}
          enterKeyHint="send"
          autoComplete="off"
          className="h-10 flex-1"
        />
        <Button
          type="submit"
          size="icon-lg"
          aria-label={t('send')}
          disabled={draft.trim().length === 0 || isBusy}
        >
          <SendHorizonal />
        </Button>
      </form>
    </div>
  );
}
