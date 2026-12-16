import { NextRequest, NextResponse } from "next/server";

const PYTHON_ENGINE_URL = process.env.PYTHON_ENGINE_URL ?? "http://127.0.0.1:8000";

// POST /api/backtest
// Proxies the technical-only backtest request to the Python engine.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ticker = typeof body?.ticker === "string" ? body.ticker.trim().toUpperCase() : "";

    if (!ticker) {
      return NextResponse.json({ error: "ticker is required" }, { status: 400 });
    }

    const upstream = await fetch(`${PYTHON_ENGINE_URL}/api/v1/backtest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ticker,
        start_date: body.start_date ?? "2018-01-01",
        end_date: body.end_date ?? null,
        upper_threshold: body.upper_threshold ?? 60,
        cost_bps: body.cost_bps ?? 10,
      }),
      signal: AbortSignal.timeout(60000),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return NextResponse.json(
        { error: data?.detail || data?.error || "Backtest failed" },
        { status: upstream.status }
      );
    }

    return NextResponse.json(data);
  } catch (err) {
    console.error("[backtest] error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
