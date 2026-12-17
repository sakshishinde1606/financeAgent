import type { BacktestResult } from "@/app/types";

const PYTHON_ENGINE_URL = process.env.PYTHON_ENGINE_URL ?? "http://127.0.0.1:8000";

export interface BacktestParams {
  ticker: string;
  start_date?: string;
  end_date?: string | null;
  upper_threshold?: number;
  cost_bps?: number;
}

export type BacktestOutcome =
  | { ok: true; data: BacktestResult }
  | { ok: false; status: number; error: string };

export async function runBacktest(params: BacktestParams): Promise<BacktestOutcome> {
  try {
    const upstream = await fetch(PYTHON_ENGINE_URL + "/api/v1/backtest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ticker: params.ticker,
        start_date: params.start_date ?? "2018-01-01",
        end_date: params.end_date ?? null,
        upper_threshold: params.upper_threshold ?? 60,
        cost_bps: params.cost_bps ?? 10,
      }),
      signal: AbortSignal.timeout(60000),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return {
        ok: false,
        status: upstream.status,
        error: data?.detail || data?.error || "Backtest failed",
      };
    }

    return { ok: true, data: data as BacktestResult };
  } catch (err) {
    console.error("[backtest] error:", err);
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
