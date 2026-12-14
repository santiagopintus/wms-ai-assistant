export function formatCurrency(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(value);
}

export function formatNumber(value: number, locale: string) {
  return new Intl.NumberFormat(locale).format(value);
}

/** Dates from the MCP server are calendar days ("YYYY-MM-DD"): format them in UTC so they don't shift. */
export function formatDay(day: string, locale: string, style: 'short' | 'medium' = 'short') {
  const date = parseDay(day);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    ...(style === 'medium' ? { year: 'numeric' } : {}),
  }).format(date);
}

export function parseDay(day: string) {
  return new Date(`${day.slice(0, 10)}T00:00:00Z`);
}
