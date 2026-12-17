import Groq from "groq-sdk";
import { tavily } from "@tavily/core";
import YahooFinance from "yahoo-finance2";
import { evaluateAlerts, insertScore, pruneOld } from "@/lib/db";
import { isValidTickerSymbol, normalizeRawTicker, resolveLocalTicker } from "@/lib/ticker";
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
const GROQ_MODEL = "openai/gpt-oss-120b";

const groq = new Groq({ apiKey: groqApiKey });
const tvly = tavily({ apiKey: tavilyApiKey });
const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"], versionCheck: false });
// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface MLTelemetry {
  feature_importance_ranking: string[];
  lexicon_sentiment_score: number;
  prob_up: number | null;
  anomaly_flag: boolean;
}

export interface QuantData {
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

export interface TickerResolutionAttempt {
  stage: string;
  ok: boolean;
  detail?: string;
}

export interface TickerSuggestion {
  symbol: string;
  name?: string;
  quoteType?: string;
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
      tried?: TickerResolutionAttempt[];
      suggestions?: TickerSuggestion[];
    };

interface YahooQuoteResult {
  symbol?: string;
  shortname?: string;
  longname?: string;
  quoteType?: string;
}

interface YahooSearchResult {
  quotes?: YahooQuoteResult[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function logStageError(stage: string, query: string, error: unknown): void {
  console.error("[ticker] stage failed", { stage, query, error: errorMessage(error) });
}

async function verifyYahooTicker(ticker: string, query: string): Promise<{ ok: boolean; detail: string }> {
  try {
    const quote = (await yahooFinance.quote(ticker, {}, { validateResult: false })) as
      | { symbol?: string; quoteType?: string }
      | undefined;
    const quoteType = String(quote?.quoteType ?? "").toUpperCase();
    if (!quote?.symbol || quoteType === "NONE") {
      return { ok: false, detail: "No Yahoo quote found for " + ticker };
    }
    return { ok: true, detail: "Yahoo verified " + quote.symbol };
  } catch (error) {
    logStageError("yahoo.quote", query, error);
    return { ok: false, detail: errorMessage(error) };
  }
}

async function searchYahooTicker(query: string): Promise<{ quotes: YahooQuoteResult[]; suggestions: TickerSuggestion[] }> {
  const result = (await yahooFinance.search(
    query,
    { quotesCount: 5, newsCount: 0 },
    { validateResult: false }
  )) as YahooSearchResult;
  const quotes = Array.isArray(result?.quotes) ? result.quotes : [];
  const suggestions = quotes
    .filter((quote) => typeof quote?.symbol === "string" && quote.symbol.trim().length > 0)
    .map((quote) => ({
      symbol: quote.symbol!.trim().toUpperCase(),
      name: quote.shortname || quote.longname || undefined,
      quoteType: quote.quoteType ? String(quote.quoteType).toUpperCase() : undefined,
    }))
    .slice(0, 3);
  return { quotes, suggestions };
}

function pickBestYahooQuote(
  quotes: YahooQuoteResult[],
  assetType: string | null,
  searchQuery: string
): YahooQuoteResult | null {
  const valid = quotes.filter((quote) => typeof quote?.symbol === "string" && quote.symbol.trim().length > 0);
  if (valid.length === 0) return null;
  const exact = valid.find((quote) => quote.symbol!.trim().toUpperCase() === searchQuery.trim().toUpperCase());
  if (exact) return exact;
  const preferredTypes =
    assetType === "CRYPTO" ? ["CRYPTOCURRENCY"]
    : assetType === "COMMODITY" ? ["FUTURE", "INDEX"]
    : assetType === "ETF" ? ["ETF"]
    : assetType === "EQUITY" ? ["EQUITY"]
    : [];
  for (const type of preferredTypes) {
    const match = valid.find((quote) => String(quote.quoteType ?? "").toUpperCase() === type);
    if (match) return match;
  }
  return valid[0];
}

type TickerResolution =
  | { ok: true; ticker: string }
  | { ok: false; details: string; tried: TickerResolutionAttempt[]; suggestions: TickerSuggestion[] };

// ---------------------------------------------------------------------------
// Ticker resolution: local map -> raw ticker verify -> Groq -> Yahoo
// ---------------------------------------------------------------------------
export async function resolveTickerFromQuery(query: string): Promise<TickerResolution> {
  const tried: TickerResolutionAttempt[] = [];
  const suggestions: TickerSuggestion[] = [];

  const localTicker = resolveLocalTicker(query);
  if (localTicker) {
    tried.push({ stage: "local_map", ok: true, detail: localTicker });
    return { ok: true, ticker: localTicker };
  }

  if (!query.trim()) {
    tried.push({ stage: "local_map", ok: true, detail: "SPY (no asset provided)" });
    return { ok: true, ticker: "SPY" };
  }

  const rawTicker = normalizeRawTicker(query);
  if (rawTicker) {
    const verification = await verifyYahooTicker(rawTicker, query);
    tried.push({ stage: "raw_ticker.verify", ok: verification.ok, detail: verification.detail });
    if (verification.ok) {
      tried.push({ stage: "raw_ticker", ok: true, detail: rawTicker });
      return { ok: true, ticker: rawTicker };
    }
  }

  let extractedName: string | null = null;
  let assetType: string | null = null;
  try {
    const extractPrompt = [
      "You are a financial query parser.",
      "Extract the company name, stock name, or financial asset from the user query.",
      "Rules:",
      "- Return ONLY a JSON object: {\"name\": \"EXTRACTED NAME\", \"type\": \"EQUITY|CRYPTO|COMMODITY|ETF|UNKNOWN\"}",
      "- Extract the raw name as mentioned - do not convert to ticker symbols",
      "- If the query is a question like \"is X safe to buy\", extract X",
      "- If no company or asset is mentioned, return {\"name\": \"NONE\", \"type\": \"UNKNOWN\"}",
      "- Never return explanations, only the JSON object",
    ].join("\n");
    const nameCompletion = await groq.chat.completions.create({
      messages: [
        { role: "system", content: extractPrompt },
        { role: "user", content: "Extract asset name from: \"" + query + "\"" },
      ],
      model: GROQ_MODEL,
      temperature: 0,
      response_format: { type: "json_object" },
      max_completion_tokens: 300,
      reasoning_effort: 'low',
    });
    const nameRaw = nameCompletion.choices[0]?.message?.content;
    if (!nameRaw) throw new Error("Groq returned empty name extraction response");
    const nameParsed = JSON.parse(nameRaw);
    const name = typeof nameParsed?.name === "string" ? nameParsed.name.trim() : "";
    assetType = typeof nameParsed?.type === "string" ? nameParsed.type.trim().toUpperCase() : null;
    if (!name || name.toUpperCase() === "NONE") {
      tried.push({ stage: "groq.extractName", ok: true, detail: "No asset name extracted" });
    } else {
      extractedName = name;
      tried.push({ stage: "groq.extractName", ok: true, detail: name });
    }
  } catch (error) {
    logStageError("groq.extractName", query, error);
    tried.push({ stage: "groq.extractName", ok: false, detail: errorMessage(error) });
  }

  const searchQuery = extractedName ?? query.trim();
  if (searchQuery) {
    try {
      const search = await searchYahooTicker(searchQuery);
      suggestions.push(...search.suggestions);
      const best = pickBestYahooQuote(search.quotes, assetType, searchQuery);
      tried.push({
        stage: "yahoo.search",
        ok: Boolean(best?.symbol),
        detail: best?.symbol ? "Matched " + best.symbol : "No quotes returned",
      });
      if (best?.symbol) {
        const symbol = best.symbol.trim().toUpperCase();
        const verification = await verifyYahooTicker(symbol, query);
        tried.push({ stage: "yahoo.quote", ok: verification.ok, detail: verification.detail });
        if (verification.ok) return { ok: true, ticker: symbol };
      }
    } catch (error) {
      logStageError("yahoo.search", searchQuery, error);
      tried.push({ stage: "yahoo.search", ok: false, detail: errorMessage(error) });
    }
  }

  if (extractedName) {
    try {
      const tickerPrompt = [
        "You are a financial ticker extraction engine.",
        "Return ONLY a JSON object: {\"ticker\": \"SYMBOL\"}",
        "Use Yahoo Finance format. For Indian NSE stocks append .NS, BSE append .BO.",
        "If unknown, return {\"ticker\": \"\"}.",
      ].join("\n");
      const tickerCompletion = await groq.chat.completions.create({
        messages: [
          { role: "system", content: tickerPrompt },
          { role: "user", content: "Ticker symbol for: \"" + extractedName + "\"" },
        ],
        model: GROQ_MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        max_completion_tokens: 200,
        reasoning_effort: 'low',
      });
      const tickerRaw = tickerCompletion.choices[0]?.message?.content;
      if (!tickerRaw) throw new Error("Groq returned empty ticker extraction response");
      const tickerParsed = JSON.parse(tickerRaw);
      const llmTicker = typeof tickerParsed?.ticker === "string" ? tickerParsed.ticker.trim().toUpperCase() : "";
      if (llmTicker && llmTicker !== "SPY" && isValidTickerSymbol(llmTicker)) {
        const verification = await verifyYahooTicker(llmTicker, query);
        tried.push({ stage: "groq.extractTicker", ok: verification.ok, detail: llmTicker });
        tried.push({ stage: "yahoo.quote", ok: verification.ok, detail: verification.detail });
        if (verification.ok) return { ok: true, ticker: llmTicker };
      } else {
        tried.push({ stage: "groq.extractTicker", ok: false, detail: "No valid ticker extracted" });
      }
    } catch (error) {
      logStageError("groq.extractTicker", extractedName, error);
      tried.push({ stage: "groq.extractTicker", ok: false, detail: errorMessage(error) });
    }
  }

  const uniqueSuggestions = Array.from(
    new Map(suggestions.map((item) => [item.symbol, item])).values()
  ).slice(0, 3);
  return {
    ok: false,
    details: "Could not resolve a ticker for \"" + query + "\".",
    tried,
    suggestions: uniqueSuggestions,
  };
}

// ---------------------------------------------------------------------------
// News fetch - runs in parallel with ticker resolution
// ---------------------------------------------------------------------------
async function fetchNews(query: string): Promise<string> {
  try {
    const newsSearch = await tvly.search(
      query + " market news analysis",
      { topic: "news", days: 2, maxResults: 4 }
    );
    return newsSearch.results
      .map((res) => "[Headline: " + res.title + "]\nContext: " + res.content)
      .join("\n\n");
  } catch (error) {
    console.error("[analyze] stage failed", { stage: "tavily.news", query, error: errorMessage(error) });
    return "Recent macroeconomic news stream currently unavailable.";
  }
}

// ---------------------------------------------------------------------------
// Python quant engine fetch
// ---------------------------------------------------------------------------
export type QuantFetchOutcome =
  | { ok: true; data: QuantData }
  | { ok: false; status: number; error: string; details?: string };

function parseEngineErrorBody(body: string, status: number): string {
  try {
    const parsed = JSON.parse(body);
    const detail = parsed?.detail ?? parsed?.error;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (detail !== undefined) return JSON.stringify(detail);
  } catch (error) {
    console.error("[analyze] stage failed", {
      stage: "parseEngineErrorBody",
      query: String(status),
      error: errorMessage(error),
    });
  }
  return body.trim() || `Quant engine returned HTTP ${status}`;
}

export async function fetchQuantData(assetTicker: string, newsContext: string): Promise<QuantFetchOutcome> {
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
      const body = await response.text();
      console.error(
        `[quant-engine] ${response.status} for ticker ${assetTicker}: ${body}`
      );
      const details = parseEngineErrorBody(body, response.status);
      if (response.status === 404) {
        return { ok: false, status: 404, error: "Ticker not found", details };
      }
      return { ok: false, status: 502, error: "Quant engine error", details };
    }

    const raw = await response.json();
    if (raw.status !== "success") {
      const details = "Quant engine returned unexpected status: " + String(raw.status);
      console.error("[quant-engine] " + details + " for ticker " + assetTicker);
      return { ok: false, status: 502, error: "Quant engine error", details };
    }

    return {
      ok: true,
      data: {
        ticker: raw.ticker,
        live_price: raw.live_price ?? fallback.live_price,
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
      },
    };
  } catch (err) {
    const details = err instanceof Error ? err.message : String(err);
    console.error("FastAPI engine unreachable for ticker " + assetTicker + ":", err);
    return { ok: false, status: 502, error: "Quant engine error", details };
  }
}

export interface NewsItem {
  title: string;
  snippet: string;
  url: string;
}

export async function searchNews(query: string, maxResults = 5): Promise<NewsItem[]> {
  const newsSearch = await tvly.search(query, { topic: "news", days: 7, maxResults });
  return newsSearch.results.slice(0, maxResults).map((res) => ({
    title: res.title,
    snippet: res.content,
    url: res.url,
  }));
}

export type MacroFetchOutcome =
  | { ok: true; data: QuantData["macro_telemetry"] }
  | { ok: false; status: number; error: string; details?: string };

export async function fetchMacroTelemetry(): Promise<MacroFetchOutcome> {
  try {
    const response = await fetch(PYTHON_ENGINE_URL + "/api/v1/macro", {
      method: "GET",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const body = await response.text();
      return { ok: false, status: 502, error: "Quant engine macro error", details: parseEngineErrorBody(body, response.status) };
    }
    const raw = await response.json();
    return {
      ok: true,
      data: {
        us_10y_yield: raw.us_10y_yield,
        vix_close: raw.vix_close,
        dxy: raw.dxy,
        dxy_regime: raw.dxy_regime,
        put_call_ratio: raw.put_call_ratio,
        options_regime: raw.options_regime,
        liquidity_regime: raw.liquidity_regime,
        volatility_regime: raw.volatility_regime,
      },
    };
  } catch (err) {
    return { ok: false, status: 502, error: "Quant engine macro error", details: err instanceof Error ? err.message : String(err) };
  }
}

// ---------------------------------------------------------------------------
// Shared analysis pipeline
// ---------------------------------------------------------------------------
export async function analyzeAsset(query: string): Promise<AnalyzeOutcome> {
  try {
    const [resolution, activeNewsContext] = await Promise.all([
      resolveTickerFromQuery(query),
      fetchNews(query),
    ]);

    if (!resolution.ok) {
      return {
        ok: false,
        status: 404,
        error: "Could not resolve a ticker",
        details: resolution.details,
        tried: resolution.tried,
        suggestions: resolution.suggestions,
        received_query: query,
      };
    }

    const assetTicker = resolution.ticker;
    const quantOutcome = await fetchQuantData(assetTicker, activeNewsContext);
    if (!quantOutcome.ok) {
      return {
        ok: false,
        status: quantOutcome.status,
        error: quantOutcome.error,
        ...(quantOutcome.details !== undefined ? { details: quantOutcome.details } : {}),
        resolved_ticker: assetTicker,
        received_query: query,
      };
    }
    const quantData = quantOutcome.data;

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
    } catch (error) {
      console.error("[analyze] stage failed", {
        stage: "db.persistScore",
        query: quantData.ticker,
        error: errorMessage(error),
      });
    }

    try {
      await evaluateAlerts({
        ticker: quantData.ticker,
        score: quantData.composite_sentiment_score,
        rsi: quantData.metrics.rsi,
        macd_status: quantData.metrics.macd_status,
        anomaly: quantData.ml_telemetry.anomaly_flag,
      });
    } catch (error) {
      console.error("[analyze] stage failed", {
        stage: "db.evaluateAlerts",
        query: quantData.ticker,
        error: errorMessage(error),
      });
    }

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