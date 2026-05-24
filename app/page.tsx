"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search, Loader2, CheckCircle2, Circle,
  TrendingUp, TrendingDown, AlertTriangle, ArrowUpRight,
  ShieldAlert, Cpu, Activity, Zap, BarChart3, Globe,
  Eye, Brain, Waves
} from "lucide-react";
import { ResponsiveContainer, RadialBarChart, RadialBar } from "recharts";

// ---------------------------------------------------------------------------
// Full data contract matching your backend response exactly
// ---------------------------------------------------------------------------
interface AnalysisResult {
  ticker: string;
  live_price: number;
  sentiment_score: number;
  key_findings: string[];
  unbiased_check: string;
  macro_context: string;
  agent_logs: {
    sentiment: string;
    auditor: string;
    risk: string;
  };
  // Raw backend fields
  resolved_ticker: string;
  received_query: string;
  // Mapped from fetchQuantData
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
  indicators: {
    rsi: number;
    macd_status: string;
    bollinger_zone: string;
    average_true_range: number;
    volatility_profile: string;
    volume_conviction: string;
  };
  ml_telemetry: {
    lstm_sequence_pattern: string;
    feature_importance_ranking: string[];
    finbert_sentiment_score: number;
    anomaly_flag: boolean;
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const getRiskLevel = (score: number) =>
  score < 35 ? "HIGH" : score < 60 ? "MEDIUM" : "LOW";

const getSentimentLabel = (score: number) =>
  score >= 65 ? "BULLISH" : score <= 35 ? "BEARISH" : "NEUTRAL";

const rsiColor = (rsi: number) =>
  rsi >= 70 ? "#f43f5e" : rsi <= 30 ? "#34d399" : "#94a3b8";

const scoreColor = (score: number) =>
  score >= 60 ? "#34d399" : score <= 40 ? "#f43f5e" : "#f59e0b";

const macdColor = (s: string) =>
  s === "BULLISH" ? "#34d399" : s === "BEARISH" ? "#f43f5e" : "#94a3b8";

const bbColor = (z: string) =>
  z === "OVERSOLD" ? "#34d399" : z === "OVERBOUGHT" ? "#f43f5e" : "#94a3b8";

const finbertColor = (s: number) =>
  s > 0.2 ? "#34d399" : s < -0.2 ? "#f43f5e" : "#f59e0b";

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------
function MetricPill({
  label, value, color = "#94a3b8"
}: { label: string; value: string; color?: string }) {
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-slate-800/50 last:border-0">
      <span className="text-[11px] font-mono text-slate-500 uppercase tracking-wider">{label}</span>
      <span className="text-[11px] font-bold font-mono" style={{ color }}>{value}</span>
    </div>
  );
}

function SectionHeader({ icon: Icon, label, accent = "#38bdf8" }: {
  icon: React.ElementType; label: string; accent?: string;
}) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
      <span className="text-[10px] font-black uppercase tracking-[0.15em] text-slate-500">{label}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export default function Home() {
  const [view, setView] = useState<"search" | "loading" | "dashboard">("search");
  const [query, setQuery] = useState("");
  const [loadingStep, setLoadingStep] = useState(0);
  const [data, setData] = useState<AnalysisResult | null>(null);

  const samples = ["TSLA", "Gold inflation hedge", "NVDA AI rally", "Bitcoin halving"];

  const reset = () => { setView("search"); setQuery(""); setData(null); };

  const startAnalysis = async (q: string) => {
    if (!q.trim()) return;
    setQuery(q);
    setView("loading");
    setLoadingStep(0);

    const apiPromise = fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q }),
    }).then((res) => {
      if (!res.ok) throw new Error(`Backend error ${res.status}`);
      return res.json();
    });

    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    try {
      await delay(900); setLoadingStep(1);
      await delay(900); setLoadingStep(2);
      const [raw] = await Promise.all([apiPromise, delay(600)]);

      if (raw.error) throw new Error(raw.details || raw.error);

      // Map backend response — handle both flat and nested structures
      const mapped: AnalysisResult = {
        ticker: raw.ticker || raw.resolved_ticker || "N/A",
        live_price: raw.live_price ?? 0,
        sentiment_score: raw.sentiment_score ?? 50,
        key_findings: raw.key_findings || [],
        unbiased_check: raw.unbiased_check || "",
        macro_context: raw.macro_context || "",
        agent_logs: raw.agent_logs || { sentiment: "", auditor: "", risk: "" },
        resolved_ticker: raw.resolved_ticker || "",
        received_query: raw.received_query || q,
        macro_telemetry: raw.macro_telemetry || {
          us_10y_yield: 0, vix_close: 0, dxy: 0,
          dxy_regime: "UNKNOWN", put_call_ratio: 1,
          options_regime: "NEUTRAL", liquidity_regime: "UNKNOWN",
          volatility_regime: "UNKNOWN"
        },
        indicators: raw.indicators || {
          rsi: 50, macd_status: "NEUTRAL", bollinger_zone: "NEUTRAL",
          average_true_range: 0, volatility_profile: "UNKNOWN",
          volume_conviction: "UNKNOWN"
        },
        ml_telemetry: raw.ml_telemetry || {
          lstm_sequence_pattern: "UNKNOWN",
          feature_importance_ranking: [],
          finbert_sentiment_score: 0,
          anomaly_flag: false
        },
      };

      setData(mapped);
      setView("dashboard");
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Could not reach backend. Is your dev server running?");
      setView("search");
    }
  };

  return (
    <main
      className="min-h-screen text-slate-100 flex flex-col font-sans"
      style={{ background: "linear-gradient(135deg, #020817 0%, #0a0f1e 50%, #020817 100%)" }}
    >
      {/* Subtle grid overlay */}
      <div
        className="fixed inset-0 pointer-events-none opacity-[0.03]"
        style={{
          backgroundImage: "linear-gradient(#38bdf8 1px, transparent 1px), linear-gradient(90deg, #38bdf8 1px, transparent 1px)",
          backgroundSize: "40px 40px"
        }}
      />

      {/* HEADER */}
      <header className="border-b border-slate-800/40 bg-slate-950/60 backdrop-blur-xl px-6 py-3.5 flex justify-between items-center sticky top-0 z-50">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center">
            <Cpu className="w-4 h-4 text-sky-400" />
          </div>
          <span className="font-black text-sm tracking-[0.2em] uppercase bg-gradient-to-r from-sky-400 via-blue-400 to-violet-400 bg-clip-text text-transparent">
            AlphaQuant
          </span>
          <span className="text-[10px] font-mono text-slate-600 border border-slate-800 rounded px-1.5 py-0.5 ml-1">
            v3.0
          </span>
        </div>
        {view === "dashboard" && (
          <button
            onClick={reset}
            className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 transition-all text-slate-400 hover:text-slate-200 font-mono"
          >
            ← NEW QUERY
          </button>
        )}
      </header>

      {/* VIEWS */}
      <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-8 w-full max-w-7xl mx-auto">
        <AnimatePresence mode="wait">

          {/* ── SEARCH ── */}
          {view === "search" && (
            <motion.div
              key="search"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.35 }}
              className="w-full max-w-xl text-center space-y-10 py-16"
            >
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-sky-500/20 bg-sky-500/5 text-sky-400 text-[11px] font-mono uppercase tracking-widest mb-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" />
                  Live ML Pipeline Active
                </div>
                <h1 className="text-4xl md:text-5xl font-black tracking-tight leading-[1.05]">
                  <span className="text-white">Financial</span>
                  <br />
                  <span className="bg-gradient-to-r from-sky-400 to-violet-400 bg-clip-text text-transparent">
                    Intelligence Engine
                  </span>
                </h1>
                <p className="text-slate-400 text-sm max-w-sm mx-auto leading-relaxed">
                  FinBERT · LSTM · LightGBM · Isolation Forest
                  <br />
                  Real indicators. No hallucinated scores.
                </p>
              </div>

              <form
                onSubmit={(e) => { e.preventDefault(); startAnalysis(query); }}
                className="relative flex items-center bg-slate-900/80 border border-slate-700/60 focus-within:border-sky-500/50 rounded-xl p-2 shadow-2xl shadow-sky-950/50 transition-all"
              >
                <Search className="w-4 h-4 text-slate-500 ml-3 shrink-0" />
                <input
                  type="text"
                  placeholder="Ask anything — ticker, question, theme..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full bg-transparent border-0 outline-none px-3 py-2.5 text-slate-200 placeholder-slate-600 text-sm"
                />
                <button
                  type="submit"
                  className="bg-sky-500 hover:bg-sky-400 active:scale-95 text-slate-950 font-black px-5 py-2.5 rounded-lg text-xs tracking-wider uppercase transition-all"
                >
                  Run
                </button>
              </form>

              <div className="flex flex-wrap justify-center gap-2">
                {samples.map((s) => (
                  <button
                    key={s}
                    onClick={() => startAnalysis(s)}
                    className="text-[11px] px-3 py-1.5 bg-slate-900/60 border border-slate-800 rounded-full text-slate-500 hover:text-sky-400 hover:border-sky-500/30 transition-all font-mono"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          {/* ── LOADING ── */}
          {view === "loading" && (
            <motion.div
              key="loading"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="w-full max-w-md bg-slate-900/70 border border-slate-800 rounded-2xl p-7 backdrop-blur-xl shadow-2xl space-y-5"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                <div>
                  <p className="text-[10px] font-mono text-sky-400 uppercase tracking-[0.2em]">Pipeline Active</p>
                  <p className="text-sm font-bold text-slate-200 mt-0.5">Processing "{query}"</p>
                </div>
                <Loader2 className="w-5 h-5 text-sky-500 animate-spin" />
              </div>

              {[
                { step: 0, icon: "🌐", text: "Resolving ticker + fetching Tavily news stream..." },
                { step: 1, icon: "🧠", text: "Python engine: RSI · MACD · Bollinger · ATR · FinBERT · LSTM · IsoForest · LightGBM..." },
                { step: 2, icon: "📐", text: "LLM synthesizing narrative from pre-computed data payload..." },
              ].map(({ step, icon, text }) => (
                <div
                  key={step}
                  className={`flex items-start gap-3 transition-opacity duration-500 ${loadingStep >= step ? "opacity-100" : "opacity-20"}`}
                >
                  {loadingStep > step ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : loadingStep === step ? (
                    <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                  )}
                  <p className={`text-xs font-mono leading-relaxed ${loadingStep >= step ? "text-slate-300" : "text-slate-600"}`}>
                    {icon} {text}
                  </p>
                </div>
              ))}
            </motion.div>
          )}

          {/* ── DASHBOARD ── */}
          {view === "dashboard" && data && (
            <motion.div
              key="dashboard"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="w-full space-y-4"
            >
              {/* TOP BAR — ticker summary */}
              <div className="flex flex-wrap items-center gap-3 bg-slate-900/60 border border-slate-800 rounded-xl px-5 py-3.5 backdrop-blur">
                <div className="flex items-baseline gap-2 mr-2">
                  <span className="text-2xl font-black text-white tracking-tight">{data.ticker}</span>
                  <span className="text-lg font-bold text-slate-300">${data.live_price.toFixed(2)}</span>
                </div>
                <div className="h-5 w-px bg-slate-800" />
                {[
                  { label: "Sentiment", value: getSentimentLabel(data.sentiment_score), color: scoreColor(data.sentiment_score) },
                  { label: "Risk", value: `${getRiskLevel(data.sentiment_score)} RISK`, color: getRiskLevel(data.sentiment_score) === "HIGH" ? "#f43f5e" : getRiskLevel(data.sentiment_score) === "MEDIUM" ? "#f59e0b" : "#34d399" },
                  { label: "Regime", value: data.macro_telemetry.liquidity_regime.replace("_", " "), color: data.macro_telemetry.liquidity_regime === "RESTRICTIVE_LIQUIDITY" ? "#f59e0b" : "#34d399" },
                  { label: "Volatility", value: data.macro_telemetry.volatility_regime.replace("_", " "), color: data.macro_telemetry.volatility_regime === "RISK_OFF" ? "#f43f5e" : "#34d399" },
                  ...(data.ml_telemetry.anomaly_flag ? [{ label: "Anomaly", value: "⚠ FLAGGED", color: "#f43f5e" }] : []),
                ].map(({ label, value, color }) => (
                  <span key={label} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] font-mono">
                    <span className="text-slate-500">{label}:</span>
                    <span className="font-bold" style={{ color }}>{value}</span>
                  </span>
                ))}
                <div className="ml-auto text-[10px] font-mono text-slate-600">
                  Query: "{data.received_query}"
                </div>
              </div>

              {/* MAIN GRID */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

                {/* ── COL 1: Score + Technical Indicators ── */}
                <div className="space-y-4">

                  {/* Sentiment Score */}
                  <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-5 backdrop-blur">
                    <SectionHeader icon={Activity} label="Composite Score" />
                    <div className="h-36 relative flex items-center justify-center">
                      <ResponsiveContainer width="100%" height="100%">
                        <RadialBarChart
                          cx="50%" cy="65%"
                          innerRadius="72%" outerRadius="100%"
                          barSize={11}
                          data={[{ value: data.sentiment_score, fill: scoreColor(data.sentiment_score) }]}
                          startAngle={180} endAngle={0}
                        >
                          <RadialBar background={{ fill: "#1e293b" }} dataKey="value" cornerRadius={6} />
                        </RadialBarChart>
                      </ResponsiveContainer>
                      <div className="absolute bottom-4 text-center">
                        <span className="text-4xl font-black" style={{ color: scoreColor(data.sentiment_score) }}>
                          {data.sentiment_score}
                        </span>
                        <span className="text-slate-600 text-xs block font-mono">/ 100</span>
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-500 font-mono text-center mt-1 leading-relaxed">
                      RSI · MACD · BB · FinBERT · DXY · Put/Call
                    </p>
                  </div>

                  {/* Technical Indicators */}
                  <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 backdrop-blur">
                    <SectionHeader icon={BarChart3} label="Technical Indicators" />
                    <div className="space-y-0.5">
                      <MetricPill label="RSI (14)" value={data.indicators.rsi.toFixed(1)} color={rsiColor(data.indicators.rsi)} />
                      <MetricPill label="MACD" value={data.indicators.macd_status} color={macdColor(data.indicators.macd_status)} />
                      <MetricPill label="Bollinger" value={data.indicators.bollinger_zone} color={bbColor(data.indicators.bollinger_zone)} />
                      <MetricPill label="ATR" value={data.indicators.average_true_range.toFixed(4)} />
                      <MetricPill label="Volatility" value={data.indicators.volatility_profile.replace("_", " ")} color={data.indicators.volatility_profile === "HIGH_VOLATILITY" ? "#f43f5e" : "#34d399"} />
                      <MetricPill label="Volume" value={data.indicators.volume_conviction.replace("_", " ")} color={data.indicators.volume_conviction === "HIGH_CONVICTION" ? "#34d399" : "#94a3b8"} />
                    </div>
                  </div>

                  {/* Macro Telemetry */}
                  <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 backdrop-blur">
                    <SectionHeader icon={Globe} label="Macro Telemetry" accent="#a78bfa" />
                    <div className="space-y-0.5">
                      <MetricPill label="10Y Yield" value={`${data.macro_telemetry.us_10y_yield}%`} color={data.macro_telemetry.us_10y_yield > 4.2 ? "#f59e0b" : "#34d399"} />
                      <MetricPill label="VIX" value={data.macro_telemetry.vix_close.toFixed(1)} color={data.macro_telemetry.vix_close > 20 ? "#f43f5e" : "#34d399"} />
                      <MetricPill label="DXY" value={`${data.macro_telemetry.dxy.toFixed(1)} · ${data.macro_telemetry.dxy_regime.replace("_", " ")}`} color={data.macro_telemetry.dxy_regime === "STRONG_DOLLAR" ? "#f59e0b" : "#34d399"} />
                      <MetricPill label="Put/Call" value={`${data.macro_telemetry.put_call_ratio.toFixed(2)} · ${data.macro_telemetry.options_regime.replace(/_/g, " ")}`} color={data.macro_telemetry.options_regime === "BEARISH_HEDGING" ? "#f43f5e" : "#34d399"} />
                    </div>
                  </div>
                </div>

                {/* ── COL 2: ML Layer + Agent Logs ── */}
                <div className="space-y-4">

                  {/* ML Telemetry */}
                  <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 backdrop-blur">
                    <SectionHeader icon={Brain} label="ML Layer" accent="#f472b6" />
                    <div className="space-y-0.5 mb-3">
                      <MetricPill
                        label="FinBERT"
                        value={`${data.ml_telemetry.finbert_sentiment_score > 0 ? "+" : ""}${data.ml_telemetry.finbert_sentiment_score.toFixed(4)}`}
                        color={finbertColor(data.ml_telemetry.finbert_sentiment_score)}
                      />
                      <MetricPill
                        label="LSTM Pattern"
                        value={data.ml_telemetry.lstm_sequence_pattern.replace(/_/g, " ")}
                        color={data.ml_telemetry.lstm_sequence_pattern.includes("BULLISH") ? "#34d399" : data.ml_telemetry.lstm_sequence_pattern.includes("BEARISH") ? "#f43f5e" : "#94a3b8"}
                      />
                      <MetricPill
                        label="Anomaly"
                        value={data.ml_telemetry.anomaly_flag ? "⚠ FLAGGED" : "NORMAL"}
                        color={data.ml_telemetry.anomaly_flag ? "#f43f5e" : "#34d399"}
                      />
                    </div>
                    {/* Feature importance ranking */}
                    {data.ml_telemetry.feature_importance_ranking.length > 0 && (
                      <div>
                        <p className="text-[10px] font-mono text-slate-600 uppercase tracking-widest mb-2">Feature Ranking</p>
                        <div className="flex flex-wrap gap-1.5">
                          {data.ml_telemetry.feature_importance_ranking.map((feat, i) => (
                            <span
                              key={feat}
                              className="text-[10px] font-mono px-2 py-0.5 rounded border"
                              style={{
                                borderColor: i === 0 ? "#f472b6" : i === 1 ? "#a78bfa" : "#334155",
                                color: i === 0 ? "#f472b6" : i === 1 ? "#a78bfa" : "#64748b",
                                background: i === 0 ? "rgba(244,114,182,0.05)" : i === 1 ? "rgba(167,139,250,0.05)" : "transparent"
                              }}
                            >
                              {i + 1}. {feat}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Agent Logs */}
                  <div className="space-y-3">
                    {[
                      { id: "01", label: "Sentiment Analyst", log: data.agent_logs.sentiment, color: "#38bdf8", icon: Eye },
                      { id: "02", label: "Revenue Auditor", log: data.agent_logs.auditor, color: "#a78bfa", icon: BarChart3 },
                      { id: "03", label: "Risk Officer", log: data.agent_logs.risk, color: "#fb7185", icon: ShieldAlert },
                    ].map(({ id, label, log, color, icon: Icon }) => (
                      <div key={id} className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 backdrop-blur">
                        <div className="flex items-center gap-2 mb-2">
                          <Icon className="w-3 h-3 shrink-0" style={{ color }} />
                          <span className="text-[10px] font-black font-mono uppercase tracking-widest" style={{ color }}>{id}. {label}</span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">{log}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* ── COL 3: Findings + Reality Check ── */}
                <div className="space-y-4">

                  {/* Key Findings */}
                  <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 backdrop-blur">
                    <SectionHeader icon={Zap} label="Key Findings" accent="#fbbf24" />
                    <div className="space-y-2.5">
                      {data.key_findings.map((finding, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-2.5 bg-slate-950/60 border border-slate-800/60 rounded-lg p-3 hover:border-slate-700 transition-colors"
                        >
                          <div
                            className="w-5 h-5 rounded flex items-center justify-center shrink-0 mt-0.5 text-[10px] font-black font-mono"
                            style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.2)", color: "#fbbf24" }}
                          >
                            {i + 1}
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">{finding}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Unbiased Check */}
                  {data.unbiased_check && (
                    <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 backdrop-blur">
                      <SectionHeader icon={Waves} label="Unbiased Reality Check" accent="#34d399" />
                      <p className="text-[11px] text-slate-300 leading-relaxed">{data.unbiased_check}</p>
                    </div>
                  )}

                  {/* Macro Context */}
                  {data.macro_context && (
                    <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 backdrop-blur">
                      <SectionHeader icon={TrendingUp} label="Macro Context" accent="#a78bfa" />
                      <p className="text-[11px] text-slate-300 leading-relaxed">{data.macro_context}</p>
                    </div>
                  )}

                  {/* Anomaly alert banner */}
                  {data.ml_telemetry.anomaly_flag && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 flex items-start gap-3"
                    >
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-rose-400 mb-1">Isolation Forest Alert</p>
                        <p className="text-[11px] text-rose-300/70 leading-relaxed">
                          Unusual price/volume interaction detected. Current session falls outside normal statistical distribution. Exercise elevated caution.
                        </p>
                      </div>
                    </motion.div>
                  )}
                </div>
              </div>
            </motion.div>
          )}

        </AnimatePresence>
      </div>
    </main>
  );
}