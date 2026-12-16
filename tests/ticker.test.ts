import { describe, expect, it } from "vitest";
import { isValidTickerSymbol, normalizeRawTicker } from "../lib/ticker";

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
