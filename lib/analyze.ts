import Groq from "groq-sdk";
import { tavily } from "@tavily/core";
import { evaluateAlerts, insertScore, pruneOld } from "@/lib/db";
import { isValidTickerSymbol, normalizeRawTicker } from "@/lib/ticker";
import type { AnalysisResult } from "@/app/types";

console.log("ENV CHECK:", {
  groq: process.env.GROQ_API_KEY ? "loaded" : "MISSING",
  tavily: process.env.TAVILY_API_KEY ? "loaded" : "MISSING",
});

const groqApiKey = process.env.GROQ_API_KEY;
const tavilyApiKey = process.env.TAVILY_API_KEY;

if (!groqApiKey) throw new Error("GROQ_API_KEY not set");
if (!tavilyApiKey) throw new Error("TAVILY_API_KEY not set");

const PYTHON_ENGINE_URL = process.env.PYTHON_ENGINE_URL ?? "http://127.0.0.1:8000";

const groq = new Groq({ apiKey: groqApiKey });
const tvly = tavily({ apiKey: tavilyApiKey });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface MLTelemetry {
  feature_importance_ranking: string[];
  lexicon_sentiment_score: number;
  prob_up: number | null;
  anomaly_flag: boolean;
}

interface QuantData {
  ticker: string;
  live_price: number;
  composite_sentiment_score: number;
  macro_telemetry: {
    us_10y_yield: number;
    vix_close: number;
    dxy: number;
    dxy_regime: string;
    put_call_ratio: number;
    options_regime: string;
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
  ml_telemetry: MLTelemetry;
}

export type AnalyzeOutcome =
  | { ok: true; data: AnalysisResult }
  | {
      ok: false;
      status: number;
      error: string;
      details?: string;
      resolved_ticker?: string;
      received_query?: string;
    };

async function verifyYahooTicker(ticker: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=5d`,
      { signal: AbortSignal.timeout(3000), headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!res.ok) return false;
    const data = await res.json();
    return !!data?.chart?.result?.[0];
  } catch {
    return false;
  }
}

async function searchYahooTicker(query: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=5&newsCount=0`,
      { signal: AbortSignal.timeout(3000), headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { quotes?: Array<{ quoteType?: string; symbol?: string }> };
    const quotes = data?.quotes;
    if (!quotes || quotes.length === 0) return null;
    const preferred = quotes.find((q) => q.quoteType === "EQUITY")
      ?? quotes.find((q) => q.quoteType === "ETF")
      ?? quotes[0];
    return preferred?.symbol ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Ticker resolution via LLM; handles stocks, ETFs, crypto, futures globally
// ---------------------------------------------------------------------------
async function resolveTickerFromQuery(query: string): Promise<string> {
  const rawTicker = normalizeRawTicker(query);
  if (rawTicker) return rawTicker;

  try {
    const nameCompletion = await groq.chat.completions.create({
      messages: [
        {
          role: "system",
          content: `You are a financial query parser.
Extract the company name, stock name, or financial asset from the user query.

RULES:
- Return ONLY a JSON object: {"name": "EXTRACTED NAME", "type": "EQUITY|CRYPTO|COMMODITY|ETF|UNKNOWN"}
- Extract the raw name as mentioned - do not convert to ticker symbols
- If the query is a question like "is X safe to buy", extract X
- If no company or asset is mentioned, return {"name": "SP500", "type": "ETF"}
- Never return explanations, only the JSON object`,
        },
        {
          role: "user",
          content: `Extract asset name from: "${query}"`,
        },
      ],
      model: "llama-3.3-70b-versatile",
      temperature: 0,
      response_format: { type: "json_object" },
      max_tokens: 50,
    });

    const nameRaw = nameCompletion.choices[0]?.message?.content;
    if (!nameRaw) return "SPY";

    const nameParsed = JSON.parse(nameRaw);
    const extractedName = nameParsed?.name?.trim();
    const assetType = nameParsed?.type?.trim();

    console.log(`[Ticker Debug] Extracted name: "${extractedName}", type: "${assetType}"`);

    if (!extractedName || extractedName === "SP500") return "SPY";

    const searchResult = await searchYahooTicker(extractedName);
    console.log(`[Ticker Debug] Yahoo search for "${extractedName}": "${searchResult}"`);

    if (searchResult) {
      const verified = await verifyYahooTicker(searchResult);
      console.log(`[Ticker Debug] Verified "${searchResult}": ${verified}`);
      if (verified) return searchResult;
    }

    const tickerCompletion = await groq.chat.completions.create({
      messages: [
        {
          role: "system",
          content: `You are a financial ticker extraction engine.
Return ONLY a JSON object: {"ticker": "SYMBOL"}
Use Yahoo Finance format. For Indian NSE stocks append .NS, BSE append .BO.
If unknown, return {"ticker": "SPY"}.`,
        },
        {
          role: "user",
          content: `Ticker symbol for: "${extractedName}"`,
        },
      ],
      model: "llama-3.3-70b-versatile",
      temperature: 0,
      response_format: { type: "json_object" },
      max_tokens: 30,
    });

    const tickerRaw = tickerCompletion.choices[0]?.message?.content;
    if (!tickerRaw) return "SPY";

    const tickerParsed = JSON.parse(tickerRaw);
    const llmTicker = tickerParsed?.ticker?.trim().toUpperCase();

    if (!llmTicker || !isValidTickerSymbol(llmTicker)) return "SPY";

    const finalVerified = await verifyYahooTicker(llmTicker);
    console.log(`[Ticker Debug] LLM fallback ticker "${llmTicker}" verified: ${finalVerified}`);

    return finalVerified ? llmTicker : "SPY";

  } catch {
    return "SPY";
  }
}

// ---------------------------------------------------------------------------
// News fetch - runs in parallel with ticker resolution
// ---------------------------------------------------------------------------
async function fetchNews(query: string): Promise<string> {
  try {
    const newsSearch = await tvly.search(
      `${query} market news analysis`,
      { topic: "news", days: 2, maxResults: 4 }
    );
    return newsSearch.results
      .map((res) => `[Headline: ${res.title}]\nContext: ${res.content}`)
      .join("\n\n");
  } catch {
    return "Recent macroeconomic news stream currently unavailable.";
  }
}

// ---------------------------------------------------------------------------
// Python quant engine fetch
// ---------------------------------------------------------------------------
async function fetchQuantData(assetTicker: string, newsContext: string): Promise<QuantData> {
  const fallback: QuantData = {
    ticker: assetTicker,
    live_price: 0,
    composite_sentiment_score: 50,
    macro_telemetry: {
      us_10y_yield: 4.25,
      vix_close: 18.5,
      dxy: 104.0,
      dxy_regime: "STRONG_DOLLAR",
      put_call_ratio: 1.0,
      options_regime: "NEUTRAL",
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
    ml_telemetry: {
      feature_importance_ranking: ["RSI", "VOLUME", "ATR"],
      lexicon_sentiment_score: 0.0,
      prob_up: null,
      anomaly_flag: false,
    },
  };

  try {
    const url = `${PYTHON_ENGINE_URL}/api/v1/analyze`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticker: assetTicker, news: newsContext }),
      signal: AbortSignal.timeout(30000),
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
      ml_telemetry: {
        feature_importance_ranking: raw.ml_signals?.feature_importance_ranking ?? fallback.ml_telemetry.feature_importance_ranking,
        lexicon_sentiment_score: raw.ml_signals?.lexicon_sentiment_score ?? fallback.ml_telemetry.lexicon_sentiment_score,
        prob_up: raw.ml_signals?.prob_up ?? fallback.ml_telemetry.prob_up,
        anomaly_flag: raw.ml_signals?.anomaly_flag ?? fallback.ml_telemetry.anomaly_flag,
      },
    };
  } catch (err) {
    console.error("FastAPI engine unreachable - using fallback defaults:", err);
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Shared analysis pipeline
// ---------------------------------------------------------------------------
export async function analyzeAsset(query: string): Promise<AnalyzeOutcome> {
  try {
    const [assetTicker, activeNewsContext] = await Promise.all([
      resolveTickerFromQuery(query),
      fetchNews(query),
    ]);

    const quantData = await fetchQuantData(assetTicker, activeNewsContext);
    if (quantData.live_price === 0) {
      return {
        ok: false,
        status: 404,
        error: "Ticker not found",
        details: `Could not retrieve market data for '${assetTicker}'. The symbol may be incorrect or unavailable on Yahoo Finance.`,
        resolved_ticker: assetTicker,
        received_query: query,
      };
    }

    const systemPrompt = `You are a quantitative narrative synthesizer writing three perspectives (sentiment, auditor, risk) in one response.
The quantitative inputs are computed upstream by the Python engine and supplied in the payload:
- Sentiment: a keyword-lexicon news sentiment score from recent headlines, plus RSI and MACD momentum indicators.
- Auditor: technical indicators (RSI, MACD, Bollinger bands, ATR, volume) and the LightGBM feature-importance ranking.
- Risk: macro telemetry (yields, VIX, DXY, put/call ratio), the Isolation Forest anomaly flag, and volatility metrics.
There are no separate agent processes or tools; you write all three narrative sections yourself from the supplied payload.

ABSOLUTE RULES:
- You are PROHIBITED from generating, modifying, or inventing any numerical values.
- All numbers and boolean states in the output JSON must be copied verbatim from the input payload - never rounded, estimated, or altered.
- Write only text fields. Numbers come exclusively from the data payload.
- Return ONLY a raw JSON object. No markdown, no backticks, no preamble.`;

    const dataPayload = {
      ticker: quantData.ticker,
      live_price: quantData.live_price,
      sentiment_score: quantData.composite_sentiment_score,
      indicators: quantData.metrics,
      macro: quantData.macro_telemetry,
      ml_telemetry: quantData.ml_telemetry,
      news: activeNewsContext,
    };

    const userPrompt = `Synthesize a structured analysis from this exact data payload:
${JSON.stringify(dataPayload, null, 2)}

Return this exact JSON structure. Copy numbers and flags verbatim. Write only the text fields yourself:
{
  "ticker": "${quantData.ticker}",
  "live_price": ${quantData.live_price},
  "sentiment_score": ${quantData.composite_sentiment_score},
  "key_findings": [
    "RSI (${quantData.metrics.rsi}) and MACD (${quantData.metrics.macd_status}) interaction analysis alongside the computed indicators and feature-importance ranking.",
    "How current news themes relate to price ($${quantData.live_price}) and the keyword-lexicon news sentiment score (${quantData.ml_telemetry.lexicon_sentiment_score}).",
    "Risk-mitigation takeaway based on volatility profile (${quantData.metrics.volatility_profile}) and Isolation Forest anomaly status (Flagged: ${quantData.ml_telemetry.anomaly_flag})."
  ],
  "unbiased_check": "60-second structural health breakdown mapping top indicators [${quantData.ml_telemetry.feature_importance_ranking.join(", ")}] against directional data pipeline markers.",
  "macro_context": "How the current liquidity regime (${quantData.macro_telemetry.liquidity_regime}) and VIX level (${quantData.macro_telemetry.vix_close}) affect the outlook.",
  "agent_logs": {
    "sentiment": "How headline sentiment aligns or conflicts with RSI (${quantData.metrics.rsi}) and the keyword-lexicon sentiment score (${quantData.ml_telemetry.lexicon_sentiment_score}).",
    "auditor": "MACD status (${quantData.metrics.macd_status}) and algorithmic ranking importance ranking of metrics.",
    "risk": "Downside assessment using Bollinger Zone (${quantData.metrics.bollinger_zone}), ATR (${quantData.metrics.average_true_range}), VIX (${quantData.macro_telemetry.vix_close}), and anomaly flags."
  }
}`;

    const completion = await groq.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      model: "openai/gpt-oss-120b",
      temperature: 0.1,
      response_format: { type: "json_object" },
    });

    const rawOutput = completion.choices[0]?.message?.content;
    if (!rawOutput) throw new Error("LLM returned empty content.");

    const structured = JSON.parse(rawOutput);

    // Persist the score directly.
    try {
      await insertScore({
        ticker: quantData.ticker,
        score: quantData.composite_sentiment_score,
        live_price: quantData.live_price,
        rsi: quantData.metrics.rsi,
        macd_status: quantData.metrics.macd_status,
        finbert: quantData.ml_telemetry.lexicon_sentiment_score,
        anomaly: quantData.ml_telemetry.anomaly_flag,
      });
      await pruneOld(90);
    } catch {}

    try {
      await evaluateAlerts({
        ticker: quantData.ticker,
        score: quantData.composite_sentiment_score,
        rsi: quantData.metrics.rsi,
        macd_status: quantData.metrics.macd_status,
        anomaly: quantData.ml_telemetry.anomaly_flag,
      });
    } catch {}

    return {
      ok: true,
      data: {
        key_findings: structured.key_findings,
        unbiased_check: structured.unbiased_check,
        macro_context: structured.macro_context,
        agent_logs: structured.agent_logs,

        ticker: quantData.ticker,
        live_price: quantData.live_price,
        sentiment_score: quantData.composite_sentiment_score,
        indicators: quantData.metrics,
        macro_telemetry: quantData.macro_telemetry,
        ml_telemetry: quantData.ml_telemetry,

        received_query: query,
        resolved_ticker: assetTicker,
      },
    };
  } catch (error) {
    console.error("Pipeline failure:", error);
    return {
      ok: false,
      status: 500,
      error: "Pipeline failure",
      details: error instanceof Error ? error.message : String(error),
    };
  }
}
