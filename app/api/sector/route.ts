import { NextRequest, NextResponse } from "next/server";
import { SECTORS, detectSector } from "@/lib/sectors";
import { insertScore, evaluateAlerts } from "@/lib/db";

const PYTHON_ENGINE_URL = process.env.PYTHON_ENGINE_URL ?? "http://127.0.0.1:8000";

// Fetch analysis for a single ticker from Python engine
// Reuses the same pipeline as your main analyze route
async function analyzeTicker(ticker: string): Promise<any | null> {
  try {
    // Get news for this ticker
    const newsRes = await fetch(
      `${process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000"}/api/analyze`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: ticker }),
        signal: AbortSignal.timeout(25000),
      }
    );
    if (!newsRes.ok) return null;
    const data = await newsRes.json();
    if (data.error) return null;
    return data;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const { query, sector_id } = await req.json();

    // Resolve which sector to analyze
    let sector = sector_id
      ? SECTORS.find(s => s.id === sector_id)
      : query
        ? detectSector(query)
        : null;

    if (!sector) {
      return NextResponse.json(
        { error: "Could not identify a sector from that query. Try 'semiconductors', 'crypto', 'energy', etc." },
        { status: 400 }
      );
    }

    // Run all tickers in parallel — capped at 6 concurrent to avoid rate limits
    const BATCH_SIZE = 6;
    const results: any[] = [];

    for (let i = 0; i < sector.tickers.length; i += BATCH_SIZE) {
      const batch = sector.tickers.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(ticker => analyzeTicker(ticker))
      );
      results.push(...batchResults.filter(Boolean));
    }

    if (results.length === 0) {
      return NextResponse.json({ error: "No data returned for this sector." }, { status: 503 });
    }

    // Persist scores and evaluate alerts for each ticker
    for (const r of results) {
      if (!r.ticker || !r.sentiment_score) continue;
      try {
        insertScore({
          ticker:      r.ticker,
          score:       r.sentiment_score,
          live_price:  r.live_price,
          rsi:         r.indicators?.rsi,
          macd_status: r.indicators?.macd_status,
          finbert:     r.ml_telemetry?.finbert_sentiment_score,
          anomaly:     r.ml_telemetry?.anomaly_flag,
        });
        evaluateAlerts({
          ticker:      r.ticker,
          score:       r.sentiment_score,
          rsi:         r.indicators?.rsi ?? 50,
          macd_status: r.indicators?.macd_status ?? "NEUTRAL",
          anomaly:     r.ml_telemetry?.anomaly_flag ?? false,
        });
      } catch {}
    }

    // Aggregate sector-level stats
    const scores        = results.map(r => r.sentiment_score);
    const avgScore      = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
    const bullishCount  = results.filter(r => r.sentiment_score >= 62).length;
    const bearishCount  = results.filter(r => r.sentiment_score <= 38).length;
    const anomalyCount  = results.filter(r => r.ml_telemetry?.anomaly_flag).length;
    const sorted        = [...results].sort((a, b) => b.sentiment_score - a.sentiment_score);
    const topPick       = sorted[0];
    const weakestPick   = sorted[sorted.length - 1];

    // Sector sentiment label
    const sectorSentiment = avgScore >= 62 ? "BULLISH"
      : avgScore <= 38 ? "BEARISH"
      : "NEUTRAL";

    // Average FinBERT across sector
    const finberts = results
      .map(r => r.ml_telemetry?.finbert_sentiment_score)
      .filter(v => v != null);
    const avgFinbert = finberts.length
      ? finberts.reduce((a: number, b: number) => a + b, 0) / finberts.length
      : 0;

    return NextResponse.json({
      sector: {
        id:          sector.id,
        name:        sector.name,
        description: sector.description,
        color:       sector.color,
      },
      summary: {
        avg_score:       avgScore,
        sentiment:       sectorSentiment,
        bullish_count:   bullishCount,
        bearish_count:   bearishCount,
        neutral_count:   results.length - bullishCount - bearishCount,
        anomaly_count:   anomalyCount,
        total_analyzed:  results.length,
        avg_finbert:     parseFloat(avgFinbert.toFixed(4)),
        top_pick:        topPick?.ticker,
        top_score:       topPick?.sentiment_score,
        weakest_pick:    weakestPick?.ticker,
        weakest_score:   weakestPick?.sentiment_score,
      },
      assets: results,
    });

  } catch (err: any) {
    console.error("[sector] error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// GET — list available sectors
export async function GET() {
  return NextResponse.json({
    sectors: SECTORS.map(s => ({
      id: s.id, name: s.name,
      description: s.description,
      color: s.color,
      tickers: s.tickers,
    }))
  });
}