import type Groq from "groq-sdk";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BacktestResult } from "../app/types";
import { runAgent, type AgentEvent } from "../lib/agent/agent";
import { executeTool } from "../lib/agent/tools";
import { fetchQuantData, resolveTickerFromQuery, type QuantData } from "@/lib/analyze";
import { runBacktest } from "@/lib/backtest";

vi.mock("@/lib/analyze", () => ({
  fetchMacroTelemetry: vi.fn(),
  fetchQuantData: vi.fn(),
  resolveTickerFromQuery: vi.fn(),
  searchNews: vi.fn(),
}));

vi.mock("@/lib/backtest", () => ({
  runBacktest: vi.fn(),
}));

vi.mock("@/lib/agent/tools", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/agent/tools")>();
  return { ...actual, executeTool: vi.fn() };
});

let realExecuteTool: typeof executeTool;

beforeAll(async () => {
  const actual = await vi.importActual<typeof import("../lib/agent/tools")>("@/lib/agent/tools");
  realExecuteTool = actual.executeTool;
});

beforeEach(() => {
  vi.mocked(executeTool).mockReset();
  vi.mocked(executeTool).mockImplementation(realExecuteTool);
  vi.mocked(resolveTickerFromQuery).mockReset();
  vi.mocked(fetchQuantData).mockReset();
  vi.mocked(runBacktest).mockReset();
});

function streamFrom(chunks: unknown[]) {
  return (async function* () {
    for (const chunk of chunks) yield chunk;
  })();
}

function makeClient(create: ReturnType<typeof vi.fn>): Groq {
  return { chat: { completions: { create } } } as unknown as Groq;
}

function toolCallChunk(name: string, args: string, id = "call_1") {
  return {
    choices: [
      {
        delta: {
          tool_calls: [
            { index: 0, id, type: "function", function: { name, arguments: args } },
          ],
        },
      },
    ],
  };
}

function contentChunk(content: string) {
  return { choices: [{ delta: { content } }] };
}

async function collect(events: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const result: AgentEvent[] = [];
  for await (const event of events) result.push(event);
  return result;
}

describe("runAgent", () => {
  it("executes tool calls, forwards tool messages, and returns a final answer", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce(
        streamFrom([toolCallChunk("get_quote_and_indicators", '{"ticker":"NVDA"}')])
      )
      .mockResolvedValueOnce(streamFrom([contentChunk("NVDA trades at 100.")]));
    vi.mocked(executeTool).mockResolvedValueOnce({
      ok: true,
      result: { ok: true, ticker: "NVDA", live_price: 100 },
      summary: "ok (NVDA)",
    });

    const events = await collect(
      runAgent([{ role: "user", content: "Analyze NVDA" }], { client: makeClient(create) })
    );

    expect(events).toContainEqual({
      type: "tool_call",
      name: "get_quote_and_indicators",
      args: { ticker: "NVDA" },
    });
    expect(events).toContainEqual({
      type: "tool_result",
      name: "get_quote_and_indicators",
      ok: true,
      summary: "ok (NVDA)",
    });
    expect(events.at(-1)).toMatchObject({
      type: "final",
      answer: "NVDA trades at 100.",
      tools_used: ["get_quote_and_indicators"],
      guardrail: { passed: true },
    });
    expect(create).toHaveBeenCalledTimes(2);

    const secondRequest = create.mock.calls[1][0] as {
      messages: Array<Record<string, unknown>>;
    };
    const toolMessage = secondRequest.messages.find((message) => message.role === "tool");
    expect(toolMessage).toMatchObject({ role: "tool", tool_call_id: "call_1" });
    expect(JSON.parse(String(toolMessage?.content))).toEqual({
      ok: true,
      ticker: "NVDA",
      live_price: 100,
    });
  });

  it("stops at the maximum iteration limit", async () => {
    const create = vi
      .fn()
      .mockImplementation(() => Promise.resolve(streamFrom([toolCallChunk("get_macro", "{}")])));
    vi.mocked(executeTool).mockResolvedValue({
      ok: true,
      result: { ok: true, vix: 18 },
      summary: "ok",
    });

    const events = await collect(
      runAgent([{ role: "user", content: "Check macro" }], { client: makeClient(create) })
    );

    expect(create).toHaveBeenCalledTimes(6);
    expect(events.some((event) => event.type === "final")).toBe(false);
    expect(events.at(-1)).toMatchObject({
      type: "error",
      message: expect.stringMatching(/maximum iteration limit \(6\)/i),
    });
  });

  it("continues the loop when a tool throws", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce(streamFrom([toolCallChunk("get_macro", "{}")]))
      .mockResolvedValueOnce(streamFrom([contentChunk("The tool failed.")]));
    vi.mocked(executeTool).mockRejectedValueOnce(new Error("boom"));

    const events = await collect(
      runAgent([{ role: "user", content: "Check macro" }], { client: makeClient(create) })
    );

    expect(events).toContainEqual({
      type: "tool_result",
      name: "get_macro",
      ok: false,
      summary: "Tool failed: boom",
    });
    expect(events.at(-1)).toMatchObject({
      type: "final",
      answer: "The tool failed.",
      tools_used: ["get_macro"],
    });

    const secondRequest = create.mock.calls[1][0] as {
      messages: Array<Record<string, unknown>>;
    };
    const toolMessage = secondRequest.messages.find((message) => message.role === "tool");
    expect(JSON.parse(String(toolMessage?.content))).toEqual({
      ok: false,
      error: "Tool get_macro failed: boom",
    });
  });

  it("returns validation errors as tool results and continues", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce(streamFrom([toolCallChunk("get_quote_and_indicators", "{}")]))
      .mockResolvedValueOnce(streamFrom([contentChunk("Could not retrieve the quote.")]));

    const events = await collect(
      runAgent([{ role: "user", content: "Analyze NVDA" }], { client: makeClient(create) })
    );

    expect(events).toContainEqual({
      type: "tool_result",
      name: "get_quote_and_indicators",
      ok: false,
      summary: expect.stringMatching(/Invalid arguments.*ticker/i),
    });
    expect(events.at(-1)).toMatchObject({ type: "final" });
  });
});

describe("executeTool", () => {
  it("rejects invalid arguments with the tool's zod schema", async () => {
    const result = await executeTool("get_quote_and_indicators", {});

    expect(result.ok).toBe(false);
    expect(result.result).toMatchObject({ ok: false });
    expect(result.result.error).toMatch(/Invalid arguments.*ticker/i);
  });

  it("returns backtest metrics as explicit percentages rounded to two decimals", async () => {
    vi.mocked(resolveTickerFromQuery).mockResolvedValue({ ok: true, ticker: "SPY" });
    const data = {
      ticker: "SPY",
      start_date: "2020-01-01",
      end_date: "2026-01-01",
      evaluation_start: "2020-01-01",
      evaluation_end: "2026-01-01",
      bars: 100,
      strategy: {
        name: "test",
        upper_threshold: 60,
        cost_bps: 10,
        cost_model: "x",
        signal_execution: "x",
        score_method: "x",
      },
      disclaimer: "Past performance is not indicative of future results.",
      metrics: {
        strategy: {
          total_return: 0.12345,
          cagr: -0.001234,
          sharpe: 1.2345,
          max_drawdown: -0.08765,
          win_rate: 0.5678,
          number_of_trades: 7,
          final_equity: 1.12345,
        },
        buy_and_hold: {
          total_return: 0.25,
          cagr: 0.042,
          sharpe: 0.9,
          max_drawdown: -0.2,
          win_rate: 1,
          number_of_trades: 1,
          final_equity: 1.25,
        },
      },
      equity_curve: [],
      trades: [],
    } as BacktestResult;
    vi.mocked(runBacktest).mockResolvedValue({ ok: true, data });

    const result = await executeTool("run_backtest", {
      ticker: "SPY",
      start: "2020-01-01",
    });

    expect(result.ok).toBe(true);
    expect(result.result.metrics).toEqual({
      strategy_total_return_pct: 12.35,
      strategy_cagr_pct: -0.12,
      buy_hold_total_return_pct: 25,
      buy_hold_cagr_pct: 4.2,
      max_drawdown_pct: -8.77,
      win_rate_pct: 56.78,
      sharpe: 1.23,
      n_trades: 7,
    });
  });

  it("returns probability-up as a rounded percentage", async () => {
    vi.mocked(resolveTickerFromQuery).mockResolvedValue({ ok: true, ticker: "NVDA" });
    const data = {
      ticker: "NVDA",
      live_price: 120,
      composite_sentiment_score: 65,
      metrics: {
        rsi: 55,
        macd_status: "BULLISH",
        bollinger_zone: "MID",
        average_true_range: 2.5,
      },
      ml_telemetry: {
        feature_importance_ranking: ["rsi"],
        prob_up: 0.6134,
        anomaly_flag: false,
      },
    } as unknown as QuantData;
    vi.mocked(fetchQuantData).mockResolvedValue({ ok: true, data });

    const result = await executeTool("get_quote_and_indicators", { ticker: "NVDA" });

    expect(result.ok).toBe(true);
    expect(result.result).toMatchObject({ prob_up_pct: 61.34 });
    expect(result.result).not.toHaveProperty("prob_up");
  });
});
