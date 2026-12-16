"use client";

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  BarChart3, TrendingUp, TrendingDown, Minus,
  AlertTriangle, Loader2, ChevronRight, X, RefreshCw
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, ResponsiveContainer,
  Cell, Tooltip, ReferenceLine
} from "recharts";
import type { AnalysisResult } from "@/app/types";

const P = {
  green: "#3ecf8e", red: "#f0524f", amber: "#f0a050",
  blue: "#5b8dee", teal: "#2ec4b6",
  text: "#dde1ec", dim: "#8b92a8", faint: "#454c61",
};

const scoreColor = (s: number) => s >= 62 ? P.green : s <= 38 ? P.red : P.amber;
const getSentiment = (s: number) => s >= 62 ? "Bullish" : s <= 38 ? "Bearish" : "Neutral";

interface SectorResult {
  sector: { id: string; name: string; description: string; color: string };
  summary: {
    avg_score: number; sentiment: string;
    bullish_count: number; bearish_count: number; neutral_count: number;
    anomaly_count: number; total_analyzed: number;
    avg_lexicon_sentiment: number; top_pick: string; top_score: number;
    weakest_pick: string; weakest_score: number;
  };
  assets: AnalysisResult[];
}

interface SectorInfo {
  id: string; name: string; description: string;
  color: string; tickers: string[];
}

// ── Custom bar tooltip ──────────────────────────────
interface BarTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: AnalysisResult }>;
}

function BarTooltip({ active, payload }: BarTooltipProps) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const color = scoreColor(d.sentiment_score);
  return (
    <div style={{
      background: "#13161e", border: "1px solid rgba(255,255,255,0.1)",
      borderRadius: 10, padding: "10px 14px", minWidth: 130
    }}>
      <p style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 14, color: P.text, marginBottom: 4 }}>
        {d.ticker}
      </p>
      <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color, marginBottom: 2 }}>
        Score {d.sentiment_score}
      </p>
      <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 12, color: P.dim }}>
        ${d.live_price?.toFixed(2)}
      </p>
      {d.ml_telemetry?.anomaly_flag && (
        <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.red, marginTop: 4 }}>⚠ Unusual activity</p>
      )}
    </div>
  );
}

// ── Sector selector card ────────────────────────────
function SectorCard({
  sector, onClick, loading
}: {
  sector: SectorInfo;
  onClick: () => void;
  loading: boolean;
}) {
  return (
    <motion.button
      whileHover={{ scale: 1.02, y: -2 }}
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      disabled={loading}
      style={{
        background: "rgba(255,255,255,0.025)",
        border: `1px solid ${sector.color}25`,
        borderRadius: 16, padding: "18px 20px",
        cursor: loading ? "wait" : "pointer",
        textAlign: "left", width: "100%",
        transition: "border-color 0.2s",
        opacity: loading ? 0.6 : 1,
      }}
    >
      {/* Color accent line */}
      <div style={{
        width: 32, height: 3, borderRadius: 2,
        background: sector.color, marginBottom: 12,
        boxShadow: `0 0 10px ${sector.color}60`
      }} />

      <p style={{
        fontFamily: "'Syne', sans-serif", fontWeight: 800,
        fontSize: 16, color: P.text, marginBottom: 5,
        letterSpacing: "-0.01em"
      }}>
        {sector.name}
      </p>
      <p style={{
        fontFamily: "'Instrument Sans', sans-serif",
        fontSize: 12, color: P.faint, marginBottom: 12, lineHeight: 1.4
      }}>
        {sector.description}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {sector.tickers.slice(0, 5).map(t => (
          <span key={t} style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
            padding: "2px 7px", borderRadius: 4,
            background: `${sector.color}10`,
            border: `1px solid ${sector.color}20`,
            color: sector.color
          }}>
            {t}
          </span>
        ))}
        {sector.tickers.length > 5 && (
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
            color: P.faint, alignSelf: "center"
          }}>
            +{sector.tickers.length - 5} more
          </span>
        )}
      </div>

      <div style={{
        display: "flex", alignItems: "center", gap: 5,
        marginTop: 14
      }}>
        {loading
          ? <Loader2 style={{ width: 13, height: 13, color: P.faint }} className="spin" />
          : <ChevronRight style={{ width: 13, height: 13, color: P.faint }} />}
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>
          {loading ? "Analyzing..." : `Analyze ${sector.tickers.length} assets`}
        </span>
      </div>
    </motion.button>
  );
}

// ── Full sector result view ─────────────────────────
function SectorResult({
  result, onBack, onRefresh, loading
}: {
  result: SectorResult;
  onBack: () => void;
  onRefresh: () => void;
  loading: boolean;
}) {
  const { sector, summary, assets } = result;
  const color = sector.color;
  const sc = scoreColor(summary.avg_score);
  const sorted = [...assets].sort((a, b) => b.sentiment_score - a.sentiment_score);

  // Chart data
  const chartData = sorted.map(a => ({
    ticker:          a.ticker,
    sentiment_score: a.sentiment_score,
    live_price:      a.live_price,
    ml_telemetry:    a.ml_telemetry,
  }));

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} style={{ width: "100%" }}>

      {/* Back + header */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        marginBottom: 20
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <button onClick={onBack} style={{
            display: "flex", alignItems: "center", gap: 6,
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
            color: P.faint, cursor: "pointer", background: "none", border: "none"
          }}>
            ← Back
          </button>
          <div style={{ width: 1, height: 16, background: "rgba(255,255,255,0.1)" }} />
          <div style={{
            width: 10, height: 10, borderRadius: 2,
            background: color, boxShadow: `0 0 8px ${color}80`
          }} />
          <div>
            <span style={{
              fontFamily: "'Syne', sans-serif", fontWeight: 800,
              fontSize: 18, color: P.text, letterSpacing: "-0.02em"
            }}>
              {sector.name}
            </span>
            <span style={{
              fontFamily: "'Instrument Sans', sans-serif",
              fontSize: 13, color: P.faint, marginLeft: 10
            }}>
              {sector.description}
            </span>
          </div>
        </div>

        <button onClick={onRefresh} disabled={loading}
          style={{
            display: "flex", alignItems: "center", gap: 7,
            padding: "7px 14px", borderRadius: 10, cursor: "pointer",
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
            fontFamily: "'Syne', sans-serif", fontWeight: 600, fontSize: 12,
            color: P.faint, opacity: loading ? 0.5 : 1
          }}>
          <RefreshCw style={{ width: 13, height: 13 }} className={loading ? "spin" : ""} />
          Refresh
        </button>
      </div>

      {/* Summary tiles */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
        gap: 12, marginBottom: 20
      }}>
        {[
          { label: "Sector Score", value: String(summary.avg_score), color: sc, sub: summary.sentiment.toLowerCase() },
          { label: "Bullish",      value: String(summary.bullish_count),  color: P.green, sub: "assets" },
          { label: "Bearish",      value: String(summary.bearish_count),  color: P.red,   sub: "assets" },
          { label: "Neutral",      value: String(summary.neutral_count),  color: P.amber, sub: "assets" },
          { label: "Alerts",       value: String(summary.anomaly_count),  color: summary.anomaly_count > 0 ? P.red : P.green, sub: "flagged" },
          { label: "Top Pick",     value: summary.top_pick,   color: P.green, sub: `score ${summary.top_score}` },
          { label: "Weakest",      value: summary.weakest_pick, color: P.red, sub: `score ${summary.weakest_score}` },
          { label: "News Mood",    value: summary.avg_lexicon_sentiment > 0.1 ? "Positive" : summary.avg_lexicon_sentiment < -0.1 ? "Negative" : "Mixed",
            color: summary.avg_lexicon_sentiment > 0.1 ? P.green : summary.avg_lexicon_sentiment < -0.1 ? P.red : P.amber,
            sub: summary.avg_lexicon_sentiment.toFixed(3) },
        ].map(({ label, value, color: c, sub }) => (
          <div key={label} style={{
            background: "rgba(255,255,255,0.025)",
            border: "1px solid rgba(255,255,255,0.07)",
            borderRadius: 14, padding: "12px 14px"
          }}>
            <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: P.faint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 5 }}>
              {label}
            </p>
            <p style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 20, color: c, lineHeight: 1, letterSpacing: "-0.02em" }}>
              {value}
            </p>
            <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: P.faint, marginTop: 3 }}>
              {sub}
            </p>
          </div>
        ))}
      </div>

      {/* Bar chart */}
      <div style={{
        background: "rgba(255,255,255,0.025)",
        border: "1px solid rgba(255,255,255,0.07)",
        borderRadius: 18, padding: "20px 22px", marginBottom: 20
      }}>
        <p style={{
          fontFamily: "'Syne', sans-serif", fontWeight: 700,
          fontSize: 14, color: P.text, marginBottom: 16, letterSpacing: "-0.01em"
        }}>
          Score Comparison
        </p>
        <div style={{ height: 180 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 4, bottom: 4, left: 0, right: 4 }}>
              <XAxis dataKey="ticker"
                tick={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, fill: P.faint }}
                axisLine={false} tickLine={false}
              />
              <YAxis domain={[0, 100]} hide />
              <ReferenceLine y={62} stroke={P.green} strokeDasharray="3 4" strokeOpacity={0.3} />
              <ReferenceLine y={38} stroke={P.red}   strokeDasharray="3 4" strokeOpacity={0.3} />
              <Tooltip content={<BarTooltip />} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
              <Bar dataKey="sentiment_score" radius={[5, 5, 0, 0]} maxBarSize={52}>
                {chartData.map((entry, i) => (
                  <Cell key={i} fill={scoreColor(entry.sentiment_score)}
                    fillOpacity={0.85} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div style={{ display: "flex", gap: 16, marginTop: 8 }}>
          {[
            { color: P.green, label: "Bullish threshold (62)" },
            { color: P.red,   label: "Bearish threshold (38)" },
          ].map(({ color: c, label }) => (
            <div key={label} style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <div style={{ width: 16, height: 1.5, background: c, opacity: 0.5 }} />
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: P.faint }}>{label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Asset grid */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
        gap: 14
      }}>
        {sorted.map((asset, i) => {
          const aScore = asset.sentiment_score;
          const aColor = scoreColor(aScore);
          const ind    = asset.indicators || {};
          const ml     = asset.ml_telemetry || {};

          return (
            <motion.div key={asset.ticker}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              style={{
                background: "rgba(255,255,255,0.025)",
                border: `1px solid ${aColor}20`,
                borderRadius: 16, overflow: "hidden"
              }}>

              {/* Card top */}
              <div style={{
                padding: "14px 16px",
                borderBottom: "1px solid rgba(255,255,255,0.05)",
                background: `${aColor}07`,
                display: "flex", alignItems: "center", justifyContent: "space-between"
              }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 17, color: P.text, letterSpacing: "-0.01em" }}>
                      {asset.ticker}
                    </span>
                    {ml.anomaly_flag && (
                      <span style={{
                        fontFamily: "'IBM Plex Mono', monospace", fontSize: 9,
                        padding: "2px 6px", borderRadius: 4,
                        background: "rgba(240,82,79,0.12)",
                        border: "1px solid rgba(240,82,79,0.25)", color: P.red
                      }}>
                        ⚠ Alert
                      </span>
                    )}
                  </div>
                  <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: P.dim }}>
                    ${asset.live_price?.toFixed(2)}
                  </span>
                </div>

                {/* Score circle */}
                <div style={{
                  width: 48, height: 48, borderRadius: "50%",
                  background: `${aColor}12`,
                  border: `2px solid ${aColor}30`,
                  display: "flex", flexDirection: "column",
                  alignItems: "center", justifyContent: "center"
                }}>
                  <span style={{ fontFamily: "'Syne', sans-serif", fontWeight: 900, fontSize: 16, color: aColor, lineHeight: 1 }}>
                    {aScore}
                  </span>
                </div>
              </div>

              {/* Card body */}
              <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
                {[
                  {
                    label: "Trend",
                    value: ind.macd_status === "BULLISH" ? "Up" : ind.macd_status === "BEARISH" ? "Down" : "Flat",
                    color: ind.macd_status === "BULLISH" ? P.green : ind.macd_status === "BEARISH" ? P.red : P.faint
                  },
                  {
                    label: "Momentum",
                    value: ind.rsi >= 70 ? `Overbought ${ind.rsi?.toFixed(0)}` : ind.rsi <= 30 ? `Oversold ${ind.rsi?.toFixed(0)}` : `Neutral ${ind.rsi?.toFixed(0)}`,
                    color: ind.rsi >= 70 ? P.red : ind.rsi <= 30 ? P.green : P.dim
                  },
                  {
                    label: "News",
                    value: ml.lexicon_sentiment_score > 0.15 ? "Positive" : ml.lexicon_sentiment_score < -0.15 ? "Negative" : "Mixed",
                    color: ml.lexicon_sentiment_score > 0.15 ? P.green : ml.lexicon_sentiment_score < -0.15 ? P.red : P.amber
                  },
                  {
                    label: "Volatility",
                    value: ind.volatility_profile === "HIGH_VOLATILITY" ? "High" : "Normal",
                    color: ind.volatility_profile === "HIGH_VOLATILITY" ? P.red : P.green
                  },
                ].map(({ label, value, color: c }) => (
                  <div key={label} style={{
                    display: "flex", alignItems: "center",
                    justifyContent: "space-between", padding: "5px 0",
                    borderBottom: "1px solid rgba(255,255,255,0.04)"
                  }}>
                    <span style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 12, color: P.dim }}>
                      {label}
                    </span>
                    <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, fontWeight: 500, color: c }}>
                      {value}
                    </span>
                  </div>
                ))}

                {/* Key finding snippet */}
                {asset.key_findings?.[0] && (
                  <p style={{
                    fontFamily: "'Instrument Sans', sans-serif",
                    fontSize: 11, lineHeight: 1.55,
                    color: "rgba(255,255,255,0.3)",
                    marginTop: 4,
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical" as React.CSSProperties["WebkitBoxOrient"],
                    overflow: "hidden"
                  }}>
                    {asset.key_findings[0]}
                  </p>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>
    </motion.div>
  );
}

// ── Main component ──────────────────────────────────
export default function SectorDashboard({ onClose }: { onClose?: () => void }) {
  const [sectors, setSectors]       = useState<SectorInfo[]>([]);
  const [result, setResult]         = useState<SectorResult | null>(null);
  const [loadingId, setLoadingId]   = useState<string | null>(null);
  const [customQuery, setCustomQuery] = useState("");
  const [error, setError]           = useState("");

  useEffect(() => {
    fetch("/api/sector")
      .then(r => r.json())
      .then(j => setSectors(j.sectors || []))
      .catch(() => {});
  }, []);

  const analyze = async (sectorId?: string, query?: string) => {
    setError("");
    const id = sectorId || "custom";
    setLoadingId(id);

    try {
      const res = await fetch("/api/sector", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sector_id: sectorId, query }),
      });
      const json = await res.json();
      if (json.error) { setError(json.error); setLoadingId(null); return; }
      setResult(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div style={{
      width: "100%",
      background: "#0d0f14",
      minHeight: "100%"
    }}>

      {/* Header */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        marginBottom: 24
      }}>
        <div>
          <h2 style={{
            fontFamily: "'Syne', sans-serif", fontWeight: 800,
            fontSize: 22, color: P.text, letterSpacing: "-0.02em", marginBottom: 4
          }}>
            Sector Analysis
          </h2>
          <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.faint }}>
            Run a full ML analysis across an entire sector at once
          </p>
        </div>
        {onClose && (
          <button onClick={onClose} style={{
            width: 32, height: 32, borderRadius: 10, cursor: "pointer",
            background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
            display: "flex", alignItems: "center", justifyContent: "center", color: P.faint
          }}>
            <X style={{ width: 14, height: 14 }} />
          </button>
        )}
      </div>

      <AnimatePresence mode="wait">

        {/* Sector selector */}
        {!result && (
          <motion.div key="selector"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>

            {/* Natural language input */}
            <div style={{
              display: "flex", gap: 10, marginBottom: 28,
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(255,255,255,0.09)",
              borderRadius: 14, padding: "8px 8px 8px 18px"
            }}>
              <input
                type="text"
                placeholder='Or type a theme — "how are chips doing", "crypto outlook", "energy sector"...'
                value={customQuery}
                onChange={e => setCustomQuery(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && customQuery.trim()) analyze(undefined, customQuery); }}
                style={{
                  flex: 1, background: "none", border: "none", outline: "none",
                  fontFamily: "'Instrument Sans', sans-serif", fontSize: 14,
                  color: P.text, caretColor: P.blue
                }}
              />
              <button
                onClick={() => { if (customQuery.trim()) analyze(undefined, customQuery); }}
                disabled={!!loadingId}
                style={{
                  background: `linear-gradient(130deg, ${P.blue}, ${P.teal})`,
                  border: "none", borderRadius: 10, padding: "9px 20px",
                  fontFamily: "'Syne', sans-serif", fontWeight: 700,
                  fontSize: 13, color: "#fff", cursor: "pointer",
                  opacity: loadingId ? 0.6 : 1
                }}>
                {loadingId === "custom" ? "Running..." : "Analyze →"}
              </button>
            </div>

            {error && (
              <div style={{
                padding: "12px 16px", borderRadius: 12, marginBottom: 16,
                background: "rgba(240,82,79,0.08)", border: "1px solid rgba(240,82,79,0.2)"
              }}>
                <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.red }}>
                  {error}
                </p>
              </div>
            )}

            {/* Sector grid */}
            <div style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
              gap: 14
            }}>
              {sectors.map(sector => (
                <SectorCard
                  key={sector.id}
                  sector={sector}
                  loading={loadingId === sector.id}
                  onClick={() => analyze(sector.id)}
                />
              ))}
            </div>
          </motion.div>
        )}

        {/* Results */}
        {result && (
          <motion.div key="result"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <SectorResult
              result={result}
              onBack={() => setResult(null)}
              onRefresh={() => analyze(result.sector.id)}
              loading={!!loadingId}
            />
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}
