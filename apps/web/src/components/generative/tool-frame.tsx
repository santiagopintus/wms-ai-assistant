'use client';

import { AlertTriangle, RotateCcw, SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ToolName } from 'wms-contracts';

import { useChatActions } from '@/components/generative/chat-actions';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** Card around every generated component, sized for the resizable sidebar. */
export function ToolFrame({
  toolName,
  subtitle,
  badge,
  children,
  className,
}: {
  toolName: ToolName;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations('Dashboard.copilot.tools');

  return (
    <section
      aria-label={t(`title.${toolName}`)}
      data-tool={toolName}
      className={cn(
        'min-w-0 rounded-xl border bg-card p-3 text-card-foreground shadow-xs @container',
        className
      )}
    >
      <header className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{t(`title.${toolName}`)}</h3>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {badge}
      </header>
      {children}
    </section>
  );
}

export function ToolSkeleton({ toolName }: { toolName: ToolName }) {
  const t = useTranslations('Dashboard.copilot.tools');

  return (
    <ToolFrame toolName={toolName}>
      <div role="status" aria-label={t('loading')} className="flex flex-col gap-2">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
      </div>
    </ToolFrame>
  );
}

export function ToolError({
  toolName,
  message,
  kind = 'error',
}: {
  toolName: ToolName;
  message?: string;
  kind?: 'error' | 'invalid';
}) {
  const t = useTranslations('Dashboard.copilot.tools');
  const { retry, isBusy } = useChatActions();

  return (
    <ToolFrame toolName={toolName} className="border-destructive/30 bg-destructive/5">
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"
      >
        <p className="flex min-w-0 items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">
            {kind === 'invalid' ? t('invalid') : t('error')}
          </span>
        </p>
        <Button variant="outline" size="xs" onClick={retry} disabled={isBusy}>
          <RotateCcw />
          {t('retry')}
        </Button>
      </div>
      {message && (
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none">{t('details')}</summary>
          <p className="mt-1 font-mono break-words whitespace-pre-wrap">{message}</p>
        </details>
      )}
    </ToolFrame>
  );
}

export function ToolEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-4 text-sm text-muted-foreground">
      <SearchX className="size-4 shrink-0" />
      {children}
    </p>
  );
}
