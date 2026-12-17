import { NextRequest, NextResponse } from "next/server";
import { runBacktest } from "@/lib/backtest";

// POST /api/backtest
// Proxies the technical-only backtest request to the Python engine.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ticker = typeof body?.ticker === "string" ? body.ticker.trim().toUpperCase() : "";

    if (!ticker) {
      return NextResponse.json({ error: "ticker is required" }, { status: 400 });
    }

    const outcome = await runBacktest({
      ticker,
      start_date: body.start_date ?? "2018-01-01",
      end_date: body.end_date ?? null,
      upper_threshold: body.upper_threshold ?? 60,
      cost_bps: body.cost_bps ?? 10,
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    return NextResponse.json(outcome.data);
  } catch (err) {
    console.error("[backtest] route error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
