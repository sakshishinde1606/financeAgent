import { describe, expect, it } from "vitest";
import { LOCAL_TICKER_MAP, isValidTickerSymbol, normalizeRawTicker, resolveLocalTicker } from "../lib/ticker";

describe("ticker symbol pattern", () => {
  it.each([
    "AAPL",
    "A",
    "MSFT",
    "BRK-B",
    "GC=F",
    "BTC-USD",
    "RELIANCE.NS",
    "ABCDEFGHIJKLMNOPQRST",
  ])("accepts valid symbol %s", (symbol) => {
    expect(isValidTickerSymbol(symbol)).toBe(true);
  });

  it.each([
    "",
    "aapl",
    "AAPL!",
    "A-B-C",
    "TOO-LONGSUFFIX",
    "ABCDEFGHIJKLMNOPQRSTU",
    "AAPL ",
    "hello world",
  ])("rejects invalid symbol %s", (symbol) => {
    expect(isValidTickerSymbol(symbol)).toBe(false);
  });
});

describe("normalizeRawTicker", () => {
  it("trims and uppercase-matches raw ticker queries", () => {
    expect(normalizeRawTicker("  AAPL  ")).toBe("AAPL");
    expect(normalizeRawTicker("BRK-B")).toBe("BRK-B");
    expect(normalizeRawTicker("btc-usd")).toBeNull();
  });

  it("returns null for natural-language queries", () => {
    expect(normalizeRawTicker("Should I buy Nvidia?")).toBeNull();
    expect(normalizeRawTicker("")).toBeNull();
    expect(normalizeRawTicker("   ")).toBeNull();
  });
});

describe('resolveLocalTicker', () => {
  it.each([
    ['nvidia', 'NVDA'],
    ['Apple', 'AAPL'],
    ['reliance industries', 'RELIANCE.NS'],
    ['Is tesla safe to buy', 'TSLA'],
    ['Bitcoin', 'BTC-USD'],
    ['gold', 'GC=F'],
    ['the market', 'SPY'],
    ['S&P 500', 'SPY'],
  ])('maps %s to %s', (query, ticker) => {
    expect(resolveLocalTicker(query)).toBe(ticker);
  });

  it('does not match unknown or partial words', () => {
    expect(resolveLocalTicker('asdfgh')).toBeNull();
    expect(resolveLocalTicker('pineapple')).toBeNull();
  });

  it('contains the common local ticker mappings', () => {
    expect(LOCAL_TICKER_MAP).toMatchObject({
      nvidia: 'NVDA',
      apple: 'AAPL',
      reliance: 'RELIANCE.NS',
      bitcoin: 'BTC-USD',
      gold: 'GC=F',
    });
  });
});

describe('strict raw ticker detection', () => {
  it('rejects uppercase company names covered by the local map', () => {
    expect(normalizeRawTicker('NVIDIA')).toBeNull();
    expect(normalizeRawTicker('TESLA')).toBeNull();
    expect(normalizeRawTicker('RELIANCE')).toBeNull();
  });

  it('rejects long or invalid raw symbols', () => {
    expect(normalizeRawTicker('ABCDEFG')).toBeNull();
    expect(normalizeRawTicker('RELIANCE.NS')).toBeNull();
    expect(normalizeRawTicker('asdfgh')).toBeNull();
  });
});
