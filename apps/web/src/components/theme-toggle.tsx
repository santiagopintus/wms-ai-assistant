'use client';

import { Moon, Sun } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';

type Theme = 'light' | 'dark';

const THEME_CHANGE_EVENT = 'themechange';

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove('light', 'dark');
  root.classList.add(theme);
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

function getStoredTheme(): string | null {
  try {
    return localStorage.getItem('theme');
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  // Follow the device until the user has picked a theme themselves.
  const handleSystemChange = (event: MediaQueryListEvent) => {
    if (!getStoredTheme()) applyTheme(event.matches ? 'dark' : 'light');
  };

  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  systemTheme.addEventListener('change', handleSystemChange);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
    systemTheme.removeEventListener('change', handleSystemChange);
  };
}

function getSnapshot(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function getServerSnapshot(): Theme {
  return 'light';
}

export function ThemeToggle() {
  const t = useTranslations('Dashboard.theme');
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? t('toDark') : t('toLight');

  // Switching locale remounts <html> without re-running the layout's inline
  // script, which would drop the theme class. Restore it before paint.
  useLayoutEffect(() => {
    const { classList } = document.documentElement;
    if (classList.contains('dark') || classList.contains('light')) return;
    const stored = getStoredTheme();
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme((stored ? stored === 'dark' : prefersDark) ? 'dark' : 'light');
  }, []);

  function handleClick() {
    try {
      localStorage.setItem('theme', next);
    } catch {
      // Storage can be blocked; the theme still applies for this page view.
    }
    applyTheme(next);
  }

  return (
    <Button variant="ghost" size="icon-sm" onClick={handleClick} aria-label={label} title={label}>
      {theme === 'dark' ? <Sun /> : <Moon />}
    </Button>
  );
}
