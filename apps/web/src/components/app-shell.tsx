'use client';

import { Sparkles, Table2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { BrandMark } from '@/components/brand-mark';
import { CopilotSidebar } from '@/components/copilot-sidebar';
import { KpiCards } from '@/components/kpi-cards';
import { LanguageSwitcher } from '@/components/language-switcher';
import { ResizableSidebar } from '@/components/resizable-sidebar';
import { ThemeToggle } from '@/components/theme-toggle';
import { WarehouseTabs } from '@/components/warehouse-tabs';
import { cn } from '@/lib/utils';

type MobileView = 'data' | 'copilot';

const MOBILE_VIEWS = [
  { view: 'data', icon: Table2 },
  { view: 'copilot', icon: Sparkles },
] as const;

export function AppShell() {
  const t = useTranslations('Dashboard');
  const [mobileView, setMobileView] = useState<MobileView>('data');

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-card px-4 pt-[env(safe-area-inset-top)] lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark className="size-8 shrink-0" />
          <span className="truncate font-semibold tracking-tight">{t('appName')}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>

      {/* Both views stay mounted on mobile so the conversation survives switching tabs. */}
      <div className="flex min-h-0 flex-1">
        <main
          className={cn(
            'min-w-0 flex-1 overflow-y-auto p-4 @container lg:block lg:p-6',
            mobileView !== 'data' && 'hidden'
          )}
        >
          <div className="mx-auto max-w-6xl">
            <div className="mb-4 lg:mb-5">
              <h1 className="text-xl font-semibold tracking-tight lg:text-2xl">{t('title')}</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">{t('subtitle')}</p>
            </div>
            <KpiCards />
            <WarehouseTabs />
          </div>
        </main>

        <ResizableSidebar className={cn(mobileView !== 'copilot' && 'hidden lg:flex')}>
          <CopilotSidebar isVisible={mobileView === 'copilot'} />
        </ResizableSidebar>
      </div>

      <nav
        aria-label={t('nav.label')}
        className="grid shrink-0 grid-cols-2 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {MOBILE_VIEWS.map(({ view, icon: Icon }) => {
          const isActive = mobileView === view;

          return (
            <button
              key={view}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setMobileView(view)}
              className={cn(
                'flex h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors',
                isActive ? 'text-primary' : 'text-muted-foreground'
              )}
            >
              <Icon className="size-5" />
              {t(`nav.${view}`)}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
