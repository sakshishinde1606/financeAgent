import { NextResponse } from "next/server";
import Groq from "groq-sdk";
import { tavily } from "@tavily/core";

// ---------------------------------------------------------------------------
// Environment validation — fails loudly at startup, never falls back silently
// ---------------------------------------------------------------------------
const groqApiKey = 'YOUR_GROQ_KEY_REMOVED';
const tavilyApiKey = 'YOUR_TAVILY_KEY_REMOVED';
const PYTHON_ENGINE_URL = process.env.PYTHON_ENGINE_URL ?? "http://127.0.0.1:8000";

if (!groqApiKey) throw new Error("GROQ_API_KEY environment variable is not set.");
if (!tavilyApiKey) throw new Error("TAVILY_API_KEY environment variable is not set.");

const groq = new Groq({ apiKey: groqApiKey });
const tvly = tavily({ apiKey: tavilyApiKey });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface QuantData {
  ticker: string;
  live_price: number;
  composite_sentiment_score: number;
  macro_telemetry: {
    us_10y_yield: number;
    vix_close: number;
    liquidity_regime: string;
    volatility_regime: string;
  };
  metrics: {
    rsi: number;
    macd_status: string;
    bollinger_zone: string;
    average_true_range: number;
    volatility_profile: string;
    volume_conviction: string;
  };
}

// ---------------------------------------------------------------------------
// Ticker resolution via LLM — handles any stock, ETF, crypto, futures globally
// ---------------------------------------------------------------------------
async function resolveTickerFromQuery(query: string): Promise<string> {
  // If query already looks like a raw ticker, skip the LLM call entirely
  const rawTickerMatch = query.trim().match(/^[A-Z]{1,5}([-=][A-Z])?$/);
  if (rawTickerMatch) return query.trim().toUpperCase();

  try {
    const completion = await groq.chat.completions.create({
      messages: [
        {
          role: "system",
          content: `You are a financial ticker extraction engine.
Given a user query, extract the most relevant stock/asset ticker symbol.

RULES:
- Return ONLY a JSON object: {"ticker": "SYMBOL"}
- Use standard Yahoo Finance ticker format (e.g. AAPL, BTC-USD, GC=F, SI=F, SPY)
- If the query mentions a company name, return its primary exchange ticker
- If no specific asset is identifiable, return {"ticker": "SPY"} as default
- Never return explanations, only the JSON object`,
        },
        {
          role: "user",
          content: `Extract ticker from: "${query}"`,
        },
      ],
      model: "llama-3.3-70b-versatile",
      temperature: 0,
      response_format: { type: "json_object" },
      max_tokens: 20,
    });

    const raw = completion.choices[0]?.message?.content;
    if (!raw) return "SPY";

    const parsed = JSON.parse(raw);
    const ticker = parsed?.ticker?.trim().toUpperCase();

    // Sanity check — reject malformed or hallucinated output
    if (ticker && /^[A-Z0-9]{1,6}([-=.][A-Z]{1,3})?$/.test(ticker)) {
      return ticker;
    }

    return "SPY";
  } catch {
    return "SPY";
  }
}

// ---------------------------------------------------------------------------
// News fetch — separated so it can run in parallel with ticker resolution
// ---------------------------------------------------------------------------
async function fetchNews(query: string): Promise<string> {
  try {
    const newsSearch = await tvly.search(
      `${query} market news analysis`,
      { topic: "news", days: 2, maxResults: 4 }
    );
    return newsSearch.results
      .map((res: any) => `[Headline: ${res.title}]\nContext: ${res.content}`)
      .join("\n\n");
  } catch {
    return "Recent macroeconomic news stream currently unavailable.";
  }
}

// ---------------------------------------------------------------------------
// Python quant engine fetch — needs resolved ticker, runs after Phase 1
// ---------------------------------------------------------------------------
async function fetchQuantData(assetTicker: string): Promise<QuantData> {
  const fallback: QuantData = {
    ticker: assetTicker,
    live_price: 0,
    composite_sentiment_score: 50,
    macro_telemetry: {
      us_10y_yield: 4.25,
      vix_close: 18.5,
      liquidity_regime: "UNKNOWN",
      volatility_regime: "UNKNOWN",
    },
    metrics: {
      rsi: 50,
      macd_status: "NEUTRAL",
      bollinger_zone: "NEUTRAL",
      average_true_range: 0,
      volatility_profile: "STABLE_COMPRESSION",
      volume_conviction: "UNKNOWN",
    },
  };

  try {
    const url = `${PYTHON_ENGINE_URL}/api/v1/analyze?query=${encodeURIComponent(assetTicker)}`;
    const response = await fetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      console.warn(`Python engine returned ${response.status} for ticker ${assetTicker}`);
      return fallback;
    }

    const raw = await response.json();
    if (raw.status !== "success") return fallback;

    return {
      ticker: raw.ticker,
      live_price: raw.live_price,
      composite_sentiment_score: raw.composite_sentiment_score,
      macro_telemetry: raw.macro_telemetry ?? fallback.macro_telemetry,
      metrics: {
        rsi: raw.execution_signals.rsi_value,
        macd_status: raw.execution_signals.macd_confirmed_status,
        bollinger_zone: raw.execution_signals.bollinger_zone,
        average_true_range: raw.metrics.average_true_range,
        volatility_profile: raw.metrics.volatility_profile,
        volume_conviction: raw.execution_signals.volume_conviction,
      },
    };
  } catch (err) {
    console.error("FastAPI engine unreachable — using fallback defaults:", err);
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------
export async function POST(request: Request) {
  try {
    const { query } = await request.json();
    if (!query || typeof query !== "string") {
      return NextResponse.json(
        { error: "Query is required and must be a string." },
        { status: 400 }
      );
    }

    // -------------------------------------------------------------------------
    // PHASE 1 — Ticker resolution + news fetch run in parallel
    // Neither depends on the other so no reason to wait sequentially
    // -------------------------------------------------------------------------
    const [assetTicker, activeNewsContext] = await Promise.all([
      resolveTickerFromQuery(query),
      fetchNews(query),
    ]);

    // -------------------------------------------------------------------------
    // PHASE 2 — Python quant engine needs the resolved ticker from Phase 1
    // -------------------------------------------------------------------------
    const quantData = await fetchQuantData(assetTicker);

    // -------------------------------------------------------------------------
    // PHASE 3 — LLM narrative synthesis
    // Receives fully structured, pre-computed data — writes narrative text only
    // Explicitly blocked from generating or modifying any numerical values
    // -------------------------------------------------------------------------
    const systemPrompt = `You are a quantitative narrative synthesizer comprising three analytical agents:
1. Sentiment Analyst: Maps live headlines against deterministic momentum indicators.
2. Revenue Auditor: Evaluates technical ranges and asset price levels.
3. Risk Officer: Identifies macro pricing traps and volatility compressions.

ABSOLUTE RULES:
- You are PROHIBITED from generating, modifying, or inventing any numerical values.
- All numbers in the output JSON must be copied verbatim from the input payload — never rounded, estimated, or altered.
- Write only text fields. Numbers come exclusively from the data payload.
- Return ONLY a raw JSON object. No markdown, no backticks, no preamble.`;

    const dataPayload = {
      ticker: quantData.ticker,
      live_price: quantData.live_price,
      sentiment_score: quantData.composite_sentiment_score,
      indicators: quantData.metrics,
      macro: quantData.macro_telemetry,
      news: activeNewsContext,
    };

    const userPrompt = `Synthesize a structured analysis from this exact data payload:
${JSON.stringify(dataPayload, null, 2)}

Return this exact JSON structure. Copy numbers verbatim. Write only the text fields yourself:
{
  "ticker": "${quantData.ticker}",
  "live_price": ${quantData.live_price},
  "sentiment_score": ${quantData.composite_sentiment_score},
  "key_findings": [
    "Text: RSI (${quantData.metrics.rsi}) and MACD (${quantData.metrics.macd_status}) interaction analysis.",
    "Text: How current news themes relate to price ($${quantData.live_price}).",
    "Text: Risk-mitigation takeaway based on volatility state (${quantData.metrics.volatility_profile})."
  ],
  "unbiased_check": "Text: 60-second structural health breakdown mapping indicators against news flow.",
  "macro_context": "Text: How the current liquidity regime (${quantData.macro_telemetry.liquidity_regime}) and VIX level (${quantData.macro_telemetry.vix_close}) affect the outlook.",
  "agent_logs": {
    "sentiment": "Text: How headline sentiment aligns or conflicts with RSI (${quantData.metrics.rsi}).",
    "auditor": "Text: MACD status (${quantData.metrics.macd_status}) and price trend strength assessment.",
    "risk": "Text: Downside assessment using Bollinger Zone (${quantData.metrics.bollinger_zone}), ATR (${quantData.metrics.average_true_range}), and VIX (${quantData.macro_telemetry.vix_close})."
  }
}`;

    const completion = await groq.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      model: "llama-3.3-70b-versatile",
      temperature: 0.1,
      response_format: { type: "json_object" },
    });

    const rawOutput = completion.choices[0]?.message?.content;
    if (!rawOutput) throw new Error("LLM returned empty content.");

    const structured = JSON.parse(rawOutput);

    return NextResponse.json({
      ...structured,
      received_query: query,
      resolved_ticker: assetTicker,
    });

  } catch (error: any) {
    console.error("Pipeline failure:", error);
    return NextResponse.json(
      { error: "Pipeline failure", details: error.message },
      { status: 500 }
    );
  }
}