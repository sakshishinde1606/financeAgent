"use client";
import { MiniScoreChart } from "./ScoreChart";
import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { RefreshCw, X, AlertTriangle } from "lucide-react";
import { AnalysisResult } from "./types";

// ─── Palette ────────────────────────────────
const P = {
  green: "#3ecf8e",
  red:   "#f0524f",
  amber: "#f0a050",
  blue:  "#5b8dee",
  teal:  "#2ec4b6",
  text:  "#dde1ec",
  dim:   "#8b92a8",
  faint: "#454c61",
};

const scoreColor   = (s: number) => s >= 62 ? P.green : s <= 38 ? P.red : P.amber;
const scoreBg      = (s: number) => s >= 62 ? "rgba(62,207,142,0.07)" : s <= 38 ? "rgba(240,82,79,0.07)" : "rgba(240,160,80,0.07)";
const scoreBorder  = (s: number) => s >= 62 ? "rgba(62,207,142,0.2)" : s <= 38 ? "rgba(240,82,79,0.2)" : "rgba(240,160,80,0.2)";
const getSentiment = (s: number) => s >= 62 ? "Bullish" : s <= 38 ? "Bearish" : "Neutral";
const getRisk      = (s: number) => s < 38 ? "High" : s < 62 ? "Medium" : "Low";
const riskColor    = (s: number) => s < 38 ? P.red : s < 62 ? P.amber : P.green;
const macdColor    = (v: string) => v === "BULLISH" ? P.green : v === "BEARISH" ? P.red : P.faint;
const rsiColor     = (v: number) => v >= 70 ? P.red : v <= 30 ? P.green : P.dim;
const finColor     = (v: number) => v > 0.15 ? P.green : v < -0.15 ? P.red : P.amber;

// ─── Score arc ───────────────────────────────
function ScoreArc({ score }: { score: number }) {
  const r = 30, sz = 76, circ = 2 * Math.PI * r;
  const color = scoreColor(score);
  return (
    <svg width={sz} height={sz} viewBox={`0 0 ${sz} ${sz}`}>
      <circle cx={sz/2} cy={sz/2} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="5"/>
      <motion.circle
        cx={sz/2} cy={sz/2} r={r} fill="none"
        stroke={color} strokeWidth="5" strokeLinecap="round"
        strokeDasharray={circ}
        initial={{ strokeDashoffset: circ }}
        animate={{ strokeDashoffset: circ - (score/100)*circ }}
        transition={{ duration: 1.2, ease: [0.22,1,0.36,1] }}
        transform={`rotate(-90 ${sz/2} ${sz/2})`}
        style={{ filter: `drop-shadow(0 0 5px ${color}55)` }}
      />
      <text x={sz/2} y={sz/2+5} textAnchor="middle"
        fontSize="16" fontWeight="800" fill={color}
        fontFamily="'Syne', sans-serif">
        {score}
      </text>
    </svg>
  );
}

// ─── Single metric row ───────────────────────
function MetRow({ label, value, color = P.dim }: { label: string; value: string; color?: string }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "9px 0",
      borderBottom: "1px solid rgba(255,255,255,0.05)"
    }}>
      <span style={{
        fontFamily: "'Instrument Sans', sans-serif",
        fontSize: 13, color: P.dim
      }}>
        {label}
      </span>
      <span style={{
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 12, fontWeight: 500, color
      }}>
        {value}
      </span>
    </div>
  );
}

// ─── Section label ───────────────────────────
function SLabel({ children }: { children: React.ReactNode }) {
  return (
    <p style={{
      fontFamily: "'IBM Plex Mono', monospace",
      fontSize: 10, fontWeight: 500,
      letterSpacing: "0.14em", textTransform: "uppercase",
      color: P.faint, marginBottom: 10
    }}>
      {children}
    </p>
  );
}

// ─── Asset card ──────────────────────────────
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
  const ind   = result.indicators;
  const ml    = result.ml_telemetry;
  const mac   = result.macro_telemetry;

  const newsLabel = ml.finbert_sentiment_score > 0.2 ? "Positive"
    : ml.finbert_sentiment_score < -0.2 ? "Negative" : "Neutral";

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ delay: rank * 0.07 }}
      style={{
        background: "rgba(255,255,255,0.025)",
        border: `1px solid ${scoreBorder(score)}`,
        borderRadius: 20,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* ── Card header ── */}
      <div style={{
        background: scoreBg(score),
        borderBottom: `1px solid ${scoreBorder(score)}`,
        padding: "16px 18px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12
      }}>
        {/* Score + ticker */}
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <ScoreArc score={score} />
          <div>
            <div style={{
              fontFamily: "'Syne', sans-serif",
              fontWeight: 800, fontSize: 20,
              letterSpacing: "-0.02em", color: P.text,
              lineHeight: 1
            }}>
              {result.ticker}
            </div>
            <div style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 14, color: P.dim, marginTop: 3
            }}>
              ${result.live_price.toFixed(2)}
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 7, flexWrap: "wrap" }}>
              <span style={{
                fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 11,
                padding: "3px 9px", borderRadius: 6,
                background: `${scoreColor(score)}18`,
                color: scoreColor(score)
              }}>
                {getSentiment(score)}
              </span>
              <span style={{
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
                padding: "3px 9px", borderRadius: 6,
                background: `${riskColor(score)}12`,
                border: `1px solid ${riskColor(score)}25`,
                color: riskColor(score)
              }}>
                {getRisk(score)} Risk
              </span>
              {ml.anomaly_flag && (
                <span style={{
                  fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
                  padding: "3px 9px", borderRadius: 6,
                  background: "rgba(240,82,79,0.1)",
                  border: "1px solid rgba(240,82,79,0.25)",
                  color: P.red
                }}>
                  ⚠ Alert
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action buttons */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6, flexShrink: 0 }}>
          <button onClick={onRefresh}
            style={{
              width: 30, height: 30, borderRadius: 8, cursor: "pointer",
              background: "rgba(255,255,255,0.05)",
              border: "1px solid rgba(255,255,255,0.1)",
              display: "flex", alignItems: "center", justifyContent: "center",
              color: P.dim, transition: "all 0.15s"
            }}>
            <RefreshCw style={{ width: 13, height: 13 }}
              className={loading ? "spin" : ""} />
          </button>
          <button onClick={onRemove}
            style={{
              width: 30, height: 30, borderRadius: 8, cursor: "pointer",
              background: "rgba(240,82,79,0.05)",
              border: "1px solid rgba(240,82,79,0.15)",
              display: "flex", alignItems: "center", justifyContent: "center",
              color: P.red, transition: "all 0.15s"
            }}>
            <X style={{ width: 13, height: 13 }} />
          </button>
        </div>
      </div>

      {/* ── Card body ── */}
      <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 18 }}>

        {/* Price indicators */}
        <div>
          <SLabel>Price Indicators</SLabel>
          <MetRow label="Momentum (RSI)"
            value={ind.rsi >= 70 ? `Overbought ${ind.rsi.toFixed(0)}` : ind.rsi <= 30 ? `Oversold ${ind.rsi.toFixed(0)}` : `Neutral ${ind.rsi.toFixed(0)}`}
            color={rsiColor(ind.rsi)}
          />
          <MetRow label="Trend"
            value={ind.macd_status === "BULLISH" ? "Trending Up" : ind.macd_status === "BEARISH" ? "Trending Down" : "No Clear Trend"}
            color={macdColor(ind.macd_status)}
          />
          <MetRow label="Volatility"
            value={ind.volatility_profile === "HIGH_VOLATILITY" ? "High" : "Normal"}
            color={ind.volatility_profile === "HIGH_VOLATILITY" ? P.red : P.green}
          />
          <MetRow label="Volume"
            value={ind.volume_conviction === "HIGH_CONVICTION" ? "Above Avg" : "Below Avg"}
            color={ind.volume_conviction === "HIGH_CONVICTION" ? P.green : P.faint}
          />
        </div>

        {/* Signals */}
        <div>
          <SLabel>Signals</SLabel>
          <MetRow label="News Sentiment" value={newsLabel} color={finColor(ml.finbert_sentiment_score)} />
          <MetRow label="Price Pattern"
            value={ml.lstm_sequence_pattern.replace(/_/g, " ").toLowerCase().replace(/^\w/, c => c.toUpperCase())}
            color={ml.lstm_sequence_pattern.includes("BULLISH") ? P.green : ml.lstm_sequence_pattern.includes("BEARISH") ? P.red : P.dim}
          />
          <MetRow label="Unusual Activity"
            value={ml.anomaly_flag ? "Detected" : "None"}
            color={ml.anomaly_flag ? P.red : P.green}
          />
        </div>

        {/* Market context */}
        <div>
          <SLabel>Market Context</SLabel>
          <MetRow label="Fear Index (VIX)"
            value={mac.vix_close.toFixed(1)}
            color={mac.vix_close > 20 ? P.red : P.green}
          />
          <MetRow label="Bond Yield (10Y)"
            value={`${mac.us_10y_yield.toFixed(2)}%`}
            color={mac.us_10y_yield > 4.2 ? P.amber : P.green}
          />
          <MetRow label="Dollar"
            value={mac.dxy_regime === "STRONG_DOLLAR" ? "Strong" : "Weak"}
            color={mac.dxy_regime === "STRONG_DOLLAR" ? P.amber : P.green}
          />
        </div>
        {/* History chart */}
        <div style={{
          paddingTop: 14,
          borderTop: "1px solid rgba(255,255,255,0.05)"
        }}>
          <MiniScoreChart ticker={result.ticker} currentScore={score} />
        </div>
      </div>
    </motion.div>
  );
}

// ─── Comparison bar ───────────────────────────
function CompBar({ label, items }: {
  label: string;
  items: { ticker: string; value: number; color: string; display: string }[]
}) {
  const max = Math.max(...items.map(i => i.value), 1);
  return (
    <div style={{ marginBottom: 24 }}>
      <p style={{
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase",
        color: P.faint, marginBottom: 12
      }}>
        {label}
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.map(item => (
          <div key={item.ticker} style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11, color: P.dim, width: 52, flexShrink: 0
            }}>
              {item.ticker}
            </span>
            <div style={{
              flex: 1, height: 5, background: "rgba(255,255,255,0.05)",
              borderRadius: 3, overflow: "hidden"
            }}>
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${(item.value/max)*100}%` }}
                transition={{ duration: 0.9, ease: "easeOut" }}
                style={{ height: "100%", borderRadius: 3, background: item.color }}
              />
            </div>
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11, color: item.color, width: 40, textAlign: "right", flexShrink: 0
            }}>
              {item.display}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Portfolio summary ────────────────────────
function Summary({ results }: { results: AnalysisResult[] }) {
  const avg     = Math.round(results.reduce((a, r) => a + r.sentiment_score, 0) / results.length);
  const bullish = results.filter(r => r.sentiment_score >= 62).length;
  const bearish = results.filter(r => r.sentiment_score <= 38).length;
  const alerts  = results.filter(r => r.ml_telemetry.anomaly_flag).length;
  const top     = [...results].sort((a, b) => b.sentiment_score - a.sentiment_score)[0];
  const worst   = [...results].sort((a, b) => a.sentiment_score - b.sentiment_score)[0];

  const tiles = [
    { label: "Portfolio Score", value: `${avg}`, sub: "average", color: scoreColor(avg) },
    { label: "Bullish",         value: `${bullish}/${results.length}`, sub: "assets", color: P.green },
    { label: "Bearish",         value: `${bearish}/${results.length}`, sub: "assets", color: P.red },
    { label: "Alerts",          value: `${alerts}`, sub: "flagged", color: alerts > 0 ? P.red : P.green },
    { label: "Best Signal",     value: top.ticker,  sub: `score ${top.sentiment_score}`, color: P.green },
    { label: "Watch Closely",   value: worst.ticker, sub: `score ${worst.sentiment_score}`, color: P.red },
  ];

  return (
    <div style={{
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
      gap: 12, marginBottom: 20
    }}>
      {tiles.map(({ label, value, sub, color }) => (
        <div key={label} style={{
          background: "rgba(255,255,255,0.025)",
          border: "1px solid rgba(255,255,255,0.07)",
          borderRadius: 14, padding: "14px 16px"
        }}>
          <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint, marginBottom: 6, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            {label}
          </p>
          <p style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 20, color, lineHeight: 1, letterSpacing: "-0.02em" }}>
            {value}
          </p>
          <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint, marginTop: 4 }}>
            {sub}
          </p>
        </div>
      ))}
    </div>
  );
}

// ─── Main export ──────────────────────────────
export default function PortfolioView({
  results, onRemove, onRefresh, loadingTickers, onAddTicker
}: {
  results: AnalysisResult[];
  onRemove: (ticker: string) => void;
  onRefresh: (ticker: string) => void;
  loadingTickers: Set<string>;
  onAddTicker: (q: string) => void;
}) {
  const [input, setInput] = React.useState("");
  const sorted = [...results].sort((a, b) => b.sentiment_score - a.sentiment_score);

  const submit = () => {
    if (input.trim()) {
      onAddTicker(input.trim());
      setInput("");
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} style={{ width: "100%" }}>

      {/* Summary row */}
      {results.length >= 2 && <Summary results={results} />}

      {/* Add ticker input */}
      <div style={{
        display: "flex", alignItems: "center", gap: 10,
        marginBottom: 24,
        background: "rgba(255,255,255,0.03)",
        border: "1px solid rgba(255,255,255,0.09)",
        borderRadius: 14, padding: "8px 8px 8px 18px"
      }}>
        <input
          type="text"
          placeholder="Add a ticker or question — e.g. AAPL, gold, Bitcoin..."
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") submit(); }}
          style={{
            flex: 1, background: "none", border: "none", outline: "none",
            fontFamily: "'Instrument Sans', sans-serif",
            fontSize: 14, color: P.text,
            caretColor: P.blue
          }}
        />
        <button
          onClick={submit}
          style={{
            background: `linear-gradient(130deg, ${P.blue}, ${P.teal})`,
            border: "none", borderRadius: 10,
            padding: "9px 20px", cursor: "pointer",
            fontFamily: "'Syne', sans-serif",
            fontWeight: 700, fontSize: 13, color: "#fff",
            flexShrink: 0, transition: "opacity 0.15s"
          }}
          onMouseEnter={e => (e.currentTarget.style.opacity = "0.85")}
          onMouseLeave={e => (e.currentTarget.style.opacity = "1")}
        >
          + Add
        </button>
      </div>

      {/* Asset cards grid */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
        gap: 16,
        marginBottom: 32
      }}>
        <AnimatePresence>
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
        </AnimatePresence>

        {/* Empty slot */}
        {results.length < 10 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            onClick={() => document.querySelector<HTMLInputElement>('input[placeholder*="Add a ticker"]')?.focus()}
            style={{
              minHeight: 200, borderRadius: 20, cursor: "pointer",
              border: "2px dashed rgba(255,255,255,0.07)",
              display: "flex", flexDirection: "column",
              alignItems: "center", justifyContent: "center", gap: 8,
              transition: "border-color 0.2s"
            }}
            whileHover={{ borderColor: "rgba(91,141,238,0.3)" }}
          >
            <div style={{
              width: 36, height: 36, borderRadius: "50%",
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(255,255,255,0.08)",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 20, color: P.faint
            }}>
              +
            </div>
            <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.faint }}>
              Add asset
            </p>
          </motion.div>
        )}
      </div>

      {/* Comparison section */}
      {results.length >= 2 && (
        <div style={{
          background: "rgba(255,255,255,0.025)",
          border: "1px solid rgba(255,255,255,0.07)",
          borderRadius: 20, padding: "24px 28px"
        }}>
          <p style={{
            fontFamily: "'Syne', sans-serif", fontWeight: 700,
            fontSize: 16, color: P.text, marginBottom: 24, letterSpacing: "-0.01em"
          }}>
            Side-by-Side Comparison
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 32 }}>
            <CompBar
              label="Overall Score"
              items={sorted.map(r => ({
                ticker: r.ticker,
                value: r.sentiment_score,
                color: scoreColor(r.sentiment_score),
                display: String(r.sentiment_score)
              }))}
            />
            <CompBar
              label="Price Momentum (RSI)"
              items={sorted.map(r => ({
                ticker: r.ticker,
                value: r.indicators.rsi,
                color: rsiColor(r.indicators.rsi),
                display: r.indicators.rsi.toFixed(0)
              }))}
            />
            <CompBar
              label="News Sentiment"
              items={sorted.map(r => ({
                ticker: r.ticker,
                value: Math.abs(r.ml_telemetry.finbert_sentiment_score) * 100,
                color: r.ml_telemetry.finbert_sentiment_score >= 0 ? P.green : P.red,
                display: r.ml_telemetry.finbert_sentiment_score > 0 ? `+${r.ml_telemetry.finbert_sentiment_score.toFixed(2)}` : r.ml_telemetry.finbert_sentiment_score.toFixed(2)
              }))}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}