import { NextRequest, NextResponse } from "next/server";
import { SECTORS, detectSector } from "@/lib/sectors";
import { analyzeAsset } from "@/lib/analyze";
import type { AnalysisResult } from "@/app/types";

// Reuses the same in-process pipeline as the analyze route.
async function analyzeTicker(ticker: string): Promise<AnalysisResult | null> {
  const outcome = await analyzeAsset(ticker);
  return outcome.ok ? outcome.data : null;
}

export async function POST(req: NextRequest) {
  try {
    const { query, sector_id } = await req.json();

    // Resolve which sector to analyze
    const sector = sector_id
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
    const results: AnalysisResult[] = [];

    for (let i = 0; i < sector.tickers.length; i += BATCH_SIZE) {
      const batch = sector.tickers.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(ticker => analyzeTicker(ticker))
      );
      results.push(...batchResults.filter((r): r is AnalysisResult => r !== null));
    }

    if (results.length === 0) {
      return NextResponse.json({ error: "No data returned for this sector." }, { status: 503 });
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

    // Average keyword-lexicon news sentiment across sector
    const lexiconScores = results
      .map(r => r.ml_telemetry?.lexicon_sentiment_score)
      .filter(v => v != null);
    const avgLexiconSentiment = lexiconScores.length
      ? lexiconScores.reduce((a: number, b: number) => a + b, 0) / lexiconScores.length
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
        avg_lexicon_sentiment: parseFloat(avgLexiconSentiment.toFixed(4)),
        top_pick:        topPick?.ticker,
        top_score:       topPick?.sentiment_score,
        weakest_pick:    weakestPick?.ticker,
        weakest_score:   weakestPick?.sentiment_score,
      },
      assets: results,
    });

  } catch (err) {
    console.error("[sector] error:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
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
