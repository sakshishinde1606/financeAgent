export const TICKER_SYMBOL_PATTERN = /^[A-Z0-9]{1,20}([-=.][A-Z0-9]{1,6})?$/;
export const RAW_TICKER_PATTERN = /^[A-Z0-9]{1,6}(?:[.\-=][A-Z0-9]{1,6})?$/;

export const LOCAL_TICKER_MAP: Readonly<Record<string, string>> = {
  nvidia: "NVDA",
  apple: "AAPL",
  microsoft: "MSFT",
  tesla: "TSLA",
  amazon: "AMZN",
  google: "GOOGL",
  alphabet: "GOOGL",
  meta: "META",
  facebook: "META",
  reliance: "RELIANCE.NS",
  "reliance industries": "RELIANCE.NS",
  tcs: "TCS.NS",
  "tata consultancy services": "TCS.NS",
  infosys: "INFY.NS",
  "hdfc bank": "HDFCBANK.NS",
  hdfcbank: "HDFCBANK.NS",
  "icici bank": "ICICIBANK.NS",
  sbi: "SBIN.NS",
  bitcoin: "BTC-USD",
  ethereum: "ETH-USD",
  ether: "ETH-USD",
  gold: "GC=F",
  silver: "SI=F",
  oil: "CL=F",
  "crude oil": "CL=F",
  "s&p 500": "SPY",
  "s&p500": "SPY",
  sp500: "SPY",
  "the market": "SPY",
  "stock market": "SPY",
  "us market": "SPY",
};

export function normalizeRawTicker(query: string): string | null {
  const trimmed = query.trim();
  if (!trimmed || !RAW_TICKER_PATTERN.test(trimmed)) return null;
  if (resolveLocalTicker(trimmed)) return null;
  const base = trimmed.split(/[.\-=]/)[0];
  if (base.length > 6) return null;
  return trimmed.toUpperCase();
}

export function isValidTickerSymbol(ticker: string): boolean {
  return TICKER_SYMBOL_PATTERN.test(ticker);
}

const LOCAL_TICKER_KEYS = Object.keys(LOCAL_TICKER_MAP).sort(
  (left, right) => right.length - left.length
);

function normalizeQueryText(query: string): string {
  return query.toLowerCase().replace(/[^a-z0-9&]+/g, " ").trim();
}

export function resolveLocalTicker(query: string): string | null {
  const normalized = normalizeQueryText(query);
  if (!normalized) return null;

  const exact = LOCAL_TICKER_MAP[normalized];
  if (exact) return exact;

  const padded = " " + normalized + " ";
  for (const key of LOCAL_TICKER_KEYS) {
    if (padded.includes(" " + key + " ")) {
      return LOCAL_TICKER_MAP[key];
    }
  }

  return null;
}
