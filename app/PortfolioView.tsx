"use client";

import React from "react";
import { motion } from "framer-motion";
import {
  TrendingUp, TrendingDown, AlertTriangle, Brain,
  BarChart3, Globe, Minus, X, RefreshCw, ShieldAlert
} from "lucide-react";
import { AnalysisResult } from "./types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const scoreColor = (s: number) =>
  s >= 60 ? "#34d399" : s <= 40 ? "#f43f5e" : "#f59e0b";

const scoreBg = (s: number) =>
  s >= 60 ? "rgba(52,211,153,0.08)" : s <= 40 ? "rgba(244,63,94,0.08)" : "rgba(245,158,11,0.08)";

const scoreBorder = (s: number) =>
  s >= 60 ? "rgba(52,211,153,0.25)" : s <= 40 ? "rgba(244,63,94,0.25)" : "rgba(245,158,11,0.25)";

const macdColor = (s: string) =>
  s === "BULLISH" ? "#34d399" : s === "BEARISH" ? "#f43f5e" : "#64748b";

const rsiColor = (r: number) =>
  r >= 70 ? "#f43f5e" : r <= 30 ? "#34d399" : "#94a3b8";

const getSentiment = (s: number) =>
  s >= 65 ? "BULLISH" : s <= 35 ? "BEARISH" : "NEUTRAL";

const getRisk = (s: number) =>
  s < 35 ? "HIGH" : s < 60 ? "MED" : "LOW";

const riskColor = (s: number) =>
  s < 35 ? "#f43f5e" : s < 60 ? "#f59e0b" : "#34d399";

// Score arc SVG
function ScoreArc({ score }: { score: number }) {
  const r = 28;
  const circ = 2 * Math.PI * r;
  const offset = circ - (score / 100) * circ;
  const color = scoreColor(score);
  return (
    <svg width="72" height="72" viewBox="0 0 72 72">
      <circle cx="36" cy="36" r={r} fill="none" stroke="#1e293b" strokeWidth="6" />
      <circle
        cx="36" cy="36" r={r}
        fill="none"
        stroke={color}
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        transform="rotate(-90 36 36)"
        style={{ transition: "stroke-dashoffset 1s ease" }}
      />
      <text x="36" y="40" textAnchor="middle" fontSize="14" fontWeight="900" fill={color} fontFamily="monospace">
        {score}
      </text>
    </svg>
  );
}

// Inline bar for relative comparison
function CompBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  return (
    <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
      <motion.div
        className="h-full rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.8, ease: "easeOut" }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Portfolio card — one column per asset
// ---------------------------------------------------------------------------
function AssetCard({
  result, rank, onRemove, onRefresh, loading
}: {
  result: AnalysisResult;
  rank: number;
  onRemove: () => void;
  onRefresh: () => void;
  loading: boolean;
}) {
  const score = result.sentiment_score;
  const ind = result.indicators;
  const ml = result.ml_telemetry;
  const mac = result.macro_telemetry;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ delay: rank * 0.08 }}
      className="relative flex flex-col bg-slate-900/70 border rounded-2xl overflow-hidden backdrop-blur-xl"
      style={{ borderColor: scoreBorder(score) }}
    >
      {/* Rank badge */}
      <div
        className="absolute top-3 left-3 w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black font-mono"
        style={{ background: scoreBg(score), border: `1px solid ${scoreBorder(score)}`, color: scoreColor(score) }}
      >
        {rank + 1}
      </div>

      {/* Actions */}
      <div className="absolute top-3 right-3 flex items-center gap-1">
        <button
          onClick={onRefresh}
          className="w-6 h-6 rounded-md bg-slate-800/80 border border-slate-700 flex items-center justify-center hover:bg-slate-700 transition-all"
        >
          <RefreshCw className={`w-3 h-3 text-slate-400 ${loading ? "animate-spin" : ""}`} />
        </button>
        <button
          onClick={onRemove}
          className="w-6 h-6 rounded-md bg-slate-800/80 border border-slate-700 flex items-center justify-center hover:bg-rose-500/20 hover:border-rose-500/40 transition-all"
        >
          <X className="w-3 h-3 text-slate-400 hover:text-rose-400" />
        </button>
      </div>

      {/* Header */}
      <div className="pt-10 pb-4 px-4 flex flex-col items-center border-b border-slate-800/60">
        <ScoreArc score={score} />
        <div className="mt-2 text-center">
          <div className="text-xl font-black text-white tracking-tight">{result.ticker}</div>
          <div className="text-base font-bold text-slate-300">${result.live_price.toFixed(2)}</div>
        </div>
        <div className="flex items-center gap-1.5 mt-2">
          <span
            className="text-[10px] font-black font-mono px-2 py-0.5 rounded"
            style={{ background: scoreBg(score), color: scoreColor(score) }}
          >
            {getSentiment(score)}
          </span>
          <span
            className="text-[10px] font-bold font-mono px-2 py-0.5 rounded border"
            style={{ borderColor: riskColor(score) + "40", color: riskColor(score) }}
          >
            {getRisk(score)} RISK
          </span>
          {ml.anomaly_flag && (
            <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded border border-rose-500/30 text-rose-400 bg-rose-500/5 animate-pulse">
              ⚠
            </span>
          )}
        </div>
      </div>

      {/* Technical */}
      <div className="px-4 py-3 border-b border-slate-800/60 space-y-2">
        <p className="text-[9px] font-black font-mono text-slate-600 uppercase tracking-widest">Technicals</p>
        <div className="space-y-1.5">
          {/* RSI */}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-slate-500">RSI</span>
            <span className="text-[10px] font-bold font-mono" style={{ color: rsiColor(ind.rsi) }}>
              {ind.rsi.toFixed(1)}
            </span>
          </div>
          {/* RSI bar */}
          <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
            <motion.div
              className="h-full rounded-full"
              style={{ background: rsiColor(ind.rsi) }}
              initial={{ width: 0 }}
              animate={{ width: `${ind.rsi}%` }}
              transition={{ duration: 0.8 }}
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-slate-500">MACD</span>
            <span className="text-[10px] font-bold font-mono" style={{ color: macdColor(ind.macd_status) }}>
              {ind.macd_status}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-slate-500">Bollinger</span>
            <span className="text-[10px] font-bold font-mono" style={{
              color: ind.bollinger_zone === "OVERBOUGHT" ? "#f43f5e" : ind.bollinger_zone === "OVERSOLD" ? "#34d399" : "#64748b"
            }}>
              {ind.bollinger_zone}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-slate-500">ATR</span>
            <span className="text-[10px] font-mono text-slate-400">{ind.average_true_range.toFixed(3)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-slate-500">Volume</span>
            <span className="text-[10px] font-bold font-mono" style={{
              color: ind.volume_conviction === "HIGH_CONVICTION" ? "#34d399" : "#64748b"
            }}>
              {ind.volume_conviction.replace("_", " ")}
            </span>
          </div>
        </div>
      </div>

      {/* ML */}
      <div className="px-4 py-3 border-b border-slate-800/60 space-y-1.5">
        <p className="text-[9px] font-black font-mono text-slate-600 uppercase tracking-widest">ML Layer</p>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-500">FinBERT</span>
          <span
            className="text-[10px] font-bold font-mono"
            style={{ color: ml.finbert_sentiment_score > 0.15 ? "#34d399" : ml.finbert_sentiment_score < -0.15 ? "#f43f5e" : "#f59e0b" }}
          >
            {ml.finbert_sentiment_score > 0 ? "+" : ""}{ml.finbert_sentiment_score.toFixed(3)}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-500">LSTM</span>
          <span className="text-[10px] font-mono text-slate-400 text-right max-w-[110px] truncate">
            {ml.lstm_sequence_pattern.replace(/_/g, " ")}
          </span>
        </div>
        {/* Top 3 features */}
        <div className="flex flex-wrap gap-1 pt-0.5">
          {ml.feature_importance_ranking.slice(0, 3).map((f, i) => (
            <span
              key={f}
              className="text-[9px] font-mono px-1.5 py-0.5 rounded"
              style={{
                background: i === 0 ? "rgba(244,114,182,0.1)" : "rgba(255,255,255,0.03)",
                color: i === 0 ? "#f472b6" : "#475569",
                border: `1px solid ${i === 0 ? "rgba(244,114,182,0.2)" : "rgba(255,255,255,0.05)"}`
              }}
            >
              {f}
            </span>
          ))}
        </div>
      </div>

      {/* Macro snapshot */}
      <div className="px-4 py-3 space-y-1.5">
        <p className="text-[9px] font-black font-mono text-slate-600 uppercase tracking-widest">Macro</p>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-500">VIX</span>
          <span className="text-[10px] font-mono" style={{ color: mac.vix_close > 20 ? "#f43f5e" : "#34d399" }}>
            {mac.vix_close.toFixed(1)}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-500">10Y</span>
          <span className="text-[10px] font-mono" style={{ color: mac.us_10y_yield > 4.2 ? "#f59e0b" : "#34d399" }}>
            {mac.us_10y_yield.toFixed(2)}%
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-500">DXY</span>
          <span className="text-[10px] font-mono text-slate-400">{mac.dxy.toFixed(1)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-500">P/C Ratio</span>
          <span className="text-[10px] font-mono" style={{
            color: mac.options_regime === "BEARISH_HEDGING" ? "#f43f5e" : mac.options_regime === "BULLISH_COMPLACENCY" ? "#f59e0b" : "#64748b"
          }}>
            {mac.put_call_ratio.toFixed(2)}
          </span>
        </div>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Comparative bar chart row — shows all tickers side by side for one metric
// ---------------------------------------------------------------------------
function CompRow({ label, items }: { label: string; items: { ticker: string; value: number; color: string }[] }) {
  const max = Math.max(...items.map(i => i.value));
  return (
    <div className="space-y-1.5">
      <p className="text-[10px] font-mono text-slate-500 uppercase tracking-widest">{label}</p>
      {items.map(item => (
        <div key={item.ticker} className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-slate-400 w-16 shrink-0">{item.ticker}</span>
          <CompBar value={item.value} max={max} color={item.color} />
          <span className="text-[10px] font-mono w-10 text-right shrink-0" style={{ color: item.color }}>
            {item.value.toFixed(1)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Portfolio summary bar
// ---------------------------------------------------------------------------
function PortfolioSummary({ results }: { results: AnalysisResult[] }) {
  const avgScore = Math.round(results.reduce((a, r) => a + r.sentiment_score, 0) / results.length);
  const bullish = results.filter(r => r.sentiment_score >= 65).length;
  const bearish = results.filter(r => r.sentiment_score <= 35).length;
  const anomalies = results.filter(r => r.ml_telemetry.anomaly_flag).length;
  const topPick = [...results].sort((a, b) => b.sentiment_score - a.sentiment_score)[0];
  const worstPick = [...results].sort((a, b) => a.sentiment_score - b.sentiment_score)[0];

  return (
    <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-4">
      {[
        { label: "Portfolio Score", value: `${avgScore}`, sub: "avg composite", color: scoreColor(avgScore) },
        { label: "Bullish", value: `${bullish}/${results.length}`, sub: "assets ≥65", color: "#34d399" },
        { label: "Bearish", value: `${bearish}/${results.length}`, sub: "assets ≤35", color: "#f43f5e" },
        { label: "Anomalies", value: `${anomalies}`, sub: "flagged", color: anomalies > 0 ? "#f43f5e" : "#34d399" },
        { label: "Top Pick", value: topPick.ticker, sub: `score ${topPick.sentiment_score}`, color: "#34d399" },
        { label: "Watch Out", value: worstPick.ticker, sub: `score ${worstPick.sentiment_score}`, color: "#f43f5e" },
      ].map(({ label, value, sub, color }) => (
        <div key={label} className="bg-slate-900/60 border border-slate-800 rounded-xl p-3 backdrop-blur">
          <p className="text-[9px] font-mono text-slate-600 uppercase tracking-widest mb-1">{label}</p>
          <p className="text-lg font-black font-mono" style={{ color }}>{value}</p>
          <p className="text-[9px] font-mono text-slate-600">{sub}</p>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------
export default function PortfolioView({
  results,
  onRemove,
  onRefresh,
  loadingTickers,
  onAddTicker,
}: {
  results: AnalysisResult[];
  onRemove: (ticker: string) => void;
  onRefresh: (ticker: string) => void;
  loadingTickers: Set<string>;
  onAddTicker: (q: string) => void;
}) {
  const [addInput, setAddInput] = React.useState("");

  const sorted = [...results].sort((a, b) => b.sentiment_score - a.sentiment_score);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full space-y-4"
    >
      {/* Summary */}
      {results.length >= 2 && <PortfolioSummary results={results} />}

      {/* Add ticker bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 flex items-center bg-slate-900/80 border border-slate-800 focus-within:border-sky-500/40 rounded-xl px-3 py-2 transition-all">
          <input
            type="text"
            placeholder="Add ticker or query (e.g. AAPL, gold inflation, Bitcoin...)"
            value={addInput}
            onChange={e => setAddInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && addInput.trim()) {
                onAddTicker(addInput.trim());
                setAddInput("");
              }
            }}
            className="w-full bg-transparent text-sm text-slate-200 placeholder-slate-600 outline-none font-mono"
          />
        </div>
        <button
          onClick={() => { if (addInput.trim()) { onAddTicker(addInput.trim()); setAddInput(""); } }}
          className="px-4 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs rounded-xl uppercase tracking-wider transition-all"
        >
          + Add
        </button>
      </div>

      {/* Asset cards grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {sorted.map((r, i) => (
          <AssetCard
            key={r.ticker}
            result={r}
            rank={i}
            onRemove={() => onRemove(r.ticker)}
            onRefresh={() => onRefresh(r.ticker)}
            loading={loadingTickers.has(r.ticker)}
          />
        ))}

        {/* Empty add slot */}
        {results.length < 10 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center justify-center border-2 border-dashed border-slate-800 rounded-2xl p-6 text-center min-h-[200px] hover:border-sky-500/30 hover:bg-sky-500/3 transition-all cursor-pointer group"
            onClick={() => document.querySelector<HTMLInputElement>('input[placeholder*="Add ticker"]')?.focus()}
          >
            <div className="w-8 h-8 rounded-full border border-slate-700 group-hover:border-sky-500/40 flex items-center justify-center mb-2 transition-all">
              <span className="text-slate-600 group-hover:text-sky-400 text-lg transition-all">+</span>
            </div>
            <p className="text-[11px] font-mono text-slate-600 group-hover:text-slate-400 transition-all">Add asset</p>
          </motion.div>
        )}
      </div>

      {/* Comparative analysis — only show when 2+ assets */}
      {results.length >= 2 && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 backdrop-blur space-y-5">
          <p className="text-[10px] font-black font-mono text-slate-500 uppercase tracking-widest">
            Comparative Analysis
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <CompRow
              label="Composite Score"
              items={sorted.map(r => ({ ticker: r.ticker, value: r.sentiment_score, color: scoreColor(r.sentiment_score) }))}
            />
            <CompRow
              label="RSI (14)"
              items={sorted.map(r => ({ ticker: r.ticker, value: r.indicators.rsi, color: rsiColor(r.indicators.rsi) }))}
            />
            <CompRow
              label="FinBERT Sentiment"
              items={sorted.map(r => ({
                ticker: r.ticker,
                value: Math.abs(r.ml_telemetry.finbert_sentiment_score) * 100,
                color: r.ml_telemetry.finbert_sentiment_score > 0 ? "#34d399" : "#f43f5e"
              }))}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}