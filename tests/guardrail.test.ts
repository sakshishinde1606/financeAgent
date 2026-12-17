import { describe, expect, it } from "vitest";
import { checkGuardrail, extractNumbers } from "../lib/agent/guardrail";

describe("checkGuardrail", () => {
  it("flags invented numbers not present in tool results", () => {
    const result = checkGuardrail("The current price is 250.", [{ price: 100 }]);

    expect(result.passed).toBe(false);
    expect(result.ungrounded).toEqual(["250"]);
  });

  it("accepts grounded dollar values, comma formatting, percentages, and years", () => {
    const result = checkGuardrail(
      "In 2026, revenue was $1,250.50, up 5.2%.",
      [{ revenue: 1250.5, growth: 0.052 }]
    );

    expect(result.passed).toBe(true);
    expect(result.ungrounded).toEqual([]);
  });

  it("extracts formatted numbers and percentage tokens", () => {
    expect(extractNumbers("$1,250.50 and 5.2%")).toEqual([
      { raw: "$1,250.50", value: 1250.5, decimals: 2, percent: false },
      { raw: "5.2%", value: 5.2, decimals: 1, percent: true },
    ]);
  });
});
