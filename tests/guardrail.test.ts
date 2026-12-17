import { describe, expect, it } from "vitest";
import { checkGuardrail, extractNumbers } from "../lib/agent/guardrail";

describe("checkGuardrail", () => {
  it("flags invented numbers not present in tool results", () => {
    const result = checkGuardrail("The current price is 250.", [{ price: 100 }]);

    expect(result.passed).toBe(false);
    expect(result.ungrounded).toEqual(["250"]);
  });

  it("normalizes non-breaking hyphens and strips date ranges", () => {
    const result = checkGuardrail("(2020\u201101\u201101 \u2192 2026\u201112\u201117)", []);

    expect(result.passed).toBe(true);
    expect(result.ungrounded).toEqual([]);
  });

  it("accepts grounded dollar values, comma formatting, percentages, and years", () => {
    const result = checkGuardrail(
      "In 2026, revenue was $1,250.50, up 5.2%.",
      [{ revenue: 1250.5, growth: 0.052 }]
    );

    expect(result.passed).toBe(true);
    expect(result.ungrounded).toEqual([]);
  });

  it("accepts comma-grouped percentages and dollar amounts", () => {
    const result = checkGuardrail("It reached 1,981 % and $123.28.", [
      { value: 1981, price: 123.28 },
    ]);

    expect(result.passed).toBe(true);
    expect(result.ungrounded).toEqual([]);
  });

  it("extracts formatted numbers and percentage tokens", () => {
    expect(extractNumbers("$1,250.50 and 5.2%")).toEqual([
      { raw: "$1,250.50", value: 1250.5, decimals: 2, percent: false },
      { raw: "5.2%", value: 5.2, decimals: 1, percent: true },
    ]);
  });

  it("strips trailing commas from extracted tokens", () => {
    expect(extractNumbers("17,")).toEqual([
      { raw: "17", value: 17, decimals: 0, percent: false },
    ]);
    const result = checkGuardrail("The readings were 17, 18, and 19.", [17, 18, 19]);

    expect(result.passed).toBe(true);
  });

  it("ignores list numbering and digits inside ticker symbols", () => {
    const result = checkGuardrail("1. 0700.HK held steady.\n2) 7203.T was flat.", []);

    expect(result.passed).toBe(true);
    expect(result.ungrounded).toEqual([]);
  });

  it("flags a percentage unit mismatch", () => {
    const result = checkGuardrail("CAGR was -0.0012%.", [{ strategy_cagr_pct: -0.12 }]);

    expect(result.passed).toBe(false);
    expect(result.ungrounded).toEqual(["-0.0012%"]);
  });
});
