import { describe, expect, it } from "vitest";
import { createSseParser } from "../lib/sse";

describe("createSseParser", () => {
  it("parses events split across chunks", () => {
    const parser = createSseParser();

    expect(
      parser.push('data: {"type":"tool_call","name":"compare_tickers","args":{"tickers":["NV')
    ).toEqual([]);

    const events = parser.push('DA","AMD"]}}\r\n\r\n');

    expect(events).toEqual([
      {
        type: "tool_call",
        name: "compare_tickers",
        args: { tickers: ["NVDA", "AMD"] },
      },
    ]);
  });

  it("ignores malformed lines and invalid JSON without breaking later events", () => {
    const parser = createSseParser();

    expect(
      parser.push(": keepalive\nnot an sse field\ndata: {broken json}\n\n")
    ).toEqual([]);

    expect(parser.push('data: {"type":"token","text":"Hello"}\n\n')).toEqual([
      { type: "token", text: "Hello" },
    ]);
  });

  it("parses a final event and flushes an unterminated frame", () => {
    const finalEvent = {
      type: "final",
      answer: "NVDA is neutral.",
      tools_used: ["get_quote_and_indicators"],
      guardrail: { ungrounded: ["12"], passed: false },
    };
    const parser = createSseParser();

    expect(parser.push("data: " + JSON.stringify(finalEvent))).toEqual([]);
    expect(parser.flush()).toEqual([finalEvent]);
  });
});
