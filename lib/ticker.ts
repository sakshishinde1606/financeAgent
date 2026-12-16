export const TICKER_SYMBOL_PATTERN = /^[A-Z0-9]{1,20}([-=.][A-Z0-9]{1,6})?$/;

export function normalizeRawTicker(query: string): string | null {
  const trimmed = query.trim();
  return TICKER_SYMBOL_PATTERN.test(trimmed) ? trimmed.toUpperCase() : null;
}

export function isValidTickerSymbol(ticker: string): boolean {
  return TICKER_SYMBOL_PATTERN.test(ticker);
}
