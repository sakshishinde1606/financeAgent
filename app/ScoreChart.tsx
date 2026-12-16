"use client";

import React, { useEffect, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip,
  ResponsiveContainer, ReferenceLine
} from "recharts";
import { TrendingUp, TrendingDown, Minus, BarChart3, X, RefreshCw } from "lucide-react";

// ─── Types ────────────────────────────────────
interface ScoreRecord {
  id: number;
  ticker: string;
  score: number;
  live_price: number;
  rsi: number | null;
  macd_status: string | null;
  finbert: number | null; // legacy DB column name for lexicon sentiment score
  anomaly: number;
  recorded_at: string;
}

// ─── Palette ──────────────────────────────────
const P = {
  green: "#3ecf8e", red: "#f0524f", amber: "#f0a050",
  blue: "#5b8dee", teal: "#2ec4b6",
  text: "#dde1ec", dim: "#8b92a8", faint: "#454c61",
};

const scoreColor = (s: number) => s >= 62 ? P.green : s <= 38 ? P.red : P.amber;

// Format date for X axis
function fmtDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth()+1}/${d.getDate()}`;
}

// Format full date for tooltip
function fmtFull(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

// ─── Custom tooltip ───────────────────────────
interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ScoreRecord }>;
}

interface ScoreDotProps {
  key?: React.Key | null;
  payload?: ScoreRecord;
  cx?: number;
  cy?: number;
}

function ChartTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const d: ScoreRecord = payload[0].payload;
  const color = scoreColor(d.score);
  return (
    <div style={{
      background: "#13161e", border: "1px solid rgba(255,255,255,0.1)",
      borderRadius: 10, padding: "10px 14px", minWidth: 150
    }}>
      <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint, marginBottom: 6 }}>
        {fmtFull(d.recorded_at)}
      </p>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 4 }}>
        <span style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 22, color }}>
          {d.score}
        </span>
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>
          / 100
        </span>
      </div>
      <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: P.dim }}>
        ${d.live_price.toFixed(2)}
      </p>
      {d.rsi != null && (
        <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint, marginTop: 4 }}>
          RSI {d.rsi.toFixed(1)} · {d.macd_status}
        </p>
      )}
      {d.anomaly === 1 && (
        <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.red, marginTop: 4 }}>
          ⚠ Unusual activity
        </p>
      )}
    </div>
  );
}

// ─── Main chart component ─────────────────────
interface ScoreChartProps {
  ticker: string;
  currentScore: number;
  onClose?: () => void;
}

export default function ScoreChart({ ticker, currentScore, onClose }: ScoreChartProps) {
  const [records, setRecords] = useState<ScoreRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/history?ticker=${encodeURIComponent(ticker)}&days=${days}`);
      const json = await res.json();
      setRecords(json.records || []);
    } catch {
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [ticker, days]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const res = await fetch(`/api/history?ticker=${encodeURIComponent(ticker)}&days=${days}`);
        const json = await res.json();
        if (!cancelled) setRecords(json.records || []);
      } catch {
        if (!cancelled) setRecords([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [ticker, days]);

  const color = scoreColor(currentScore);

  // Stats from history
  const scores = records.map(r => r.score);
  const minScore = scores.length ? Math.min(...scores) : currentScore;
  const maxScore = scores.length ? Math.max(...scores) : currentScore;
  const avgScore = scores.length ? Math.round(scores.reduce((a,b)=>a+b,0)/scores.length) : currentScore;
  const firstScore = scores[0] ?? currentScore;
  const delta = currentScore - firstScore;
  const anomalyDays = records.filter(r => r.anomaly === 1).length;

  // Prepare chart data — deduplicate to one entry per day (latest of the day)
  const byDay: Record<string, ScoreRecord> = {};
  records.forEach(r => {
    const day = r.recorded_at.slice(0, 10);
    byDay[day] = r; // last entry wins
  });
  const chartData = Object.values(byDay).sort((a,b) => a.recorded_at.localeCompare(b.recorded_at));

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      style={{
        background: "rgba(255,255,255,0.025)",
        border: `1px solid ${color}25`,
        borderRadius: 20, padding: "22px 24px",
        position: "relative"
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 18 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
            <BarChart3 style={{ width: 15, height: 15, color }} />
            <span style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 16, color: P.text, letterSpacing: "-0.01em" }}>
              {ticker} Score History
            </span>
          </div>
          <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: P.faint }}>
            Last {days} days · {records.length} data point{records.length !== 1 ? "s" : ""}
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {/* Day selector */}
          {[7, 30, 90].map(d => (
            <button key={d} onClick={() => setDays(d)} style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
              padding: "4px 10px", borderRadius: 7, cursor: "pointer",
              background: days === d ? `${P.blue}18` : "rgba(255,255,255,0.04)",
              border: `1px solid ${days === d ? `${P.blue}35` : "rgba(255,255,255,0.07)"}`,
              color: days === d ? P.blue : P.faint,
              transition: "all 0.15s"
            }}>
              {d}d
            </button>
          ))}
          <button onClick={load} style={{
            width: 28, height: 28, borderRadius: 8, cursor: "pointer",
            background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
            display: "flex", alignItems: "center", justifyContent: "center", color: P.faint
          }}>
            <RefreshCw style={{ width: 12, height: 12 }} className={loading ? "spin" : ""} />
          </button>
          {onClose && (
            <button onClick={onClose} style={{
              width: 28, height: 28, borderRadius: 8, cursor: "pointer",
              background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
              display: "flex", alignItems: "center", justifyContent: "center", color: P.faint
            }}>
              <X style={{ width: 12, height: 12 }} />
            </button>
          )}
        </div>
      </div>

      {/* Stats row */}
      <div style={{
        display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))",
        gap: 10, marginBottom: 20
      }}>
        {[
          {
            label: "Current", value: String(currentScore),
            color,
            sub: delta > 0 ? `+${delta} vs start` : delta < 0 ? `${delta} vs start` : "No change"
          },
          { label: "30d High", value: String(maxScore), color: P.green, sub: "best score" },
          { label: "30d Low",  value: String(minScore), color: P.red,   sub: "worst score" },
          { label: "Average",  value: String(avgScore), color: P.amber, sub: `over ${records.length} entries` },
          { label: "Alerts",   value: String(anomalyDays), color: anomalyDays > 0 ? P.red : P.green, sub: "unusual days" },
        ].map(({ label, value, color: c, sub }) => (
          <div key={label} style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.05)",
            borderRadius: 12, padding: "10px 12px"
          }}>
            <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: P.faint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4 }}>
              {label}
            </p>
            <p style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 20, color: c, lineHeight: 1 }}>
              {value}
            </p>
            <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: P.faint, marginTop: 3 }}>
              {sub}
            </p>
          </div>
        ))}
      </div>

      {/* Chart */}
      {loading ? (
        <div style={{
          height: 180, display: "flex", alignItems: "center", justifyContent: "center",
          borderRadius: 12, background: "rgba(255,255,255,0.02)"
        }}>
          <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: P.faint }}>
            Loading...
          </p>
        </div>
      ) : chartData.length < 2 ? (
        <div style={{
          height: 180, display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center", gap: 8,
          borderRadius: 12, background: "rgba(255,255,255,0.02)",
          border: "1px dashed rgba(255,255,255,0.06)"
        }}>
          <p style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 14, color: P.faint }}>
            Not enough data yet
          </p>
          <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.faint, opacity: 0.7, textAlign: "center", maxWidth: 260 }}>
            Run another analysis for {ticker} and the chart will start building.
            Each analysis adds a data point.
          </p>
        </div>
      ) : (
        <div style={{ height: 180 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, bottom: 4, left: 0, right: 4 }}>
              <defs>
                <linearGradient id={`hg-${ticker}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>

              {/* Reference lines */}
              <ReferenceLine y={62} stroke={P.green} strokeDasharray="3 4" strokeOpacity={0.25} />
              <ReferenceLine y={38} stroke={P.red}   strokeDasharray="3 4" strokeOpacity={0.25} />

              <XAxis dataKey="recorded_at" tickFormatter={fmtDate}
                tick={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, fill: P.faint }}
                axisLine={false} tickLine={false} interval="preserveStartEnd" />

              <YAxis domain={[0, 100]} hide />

              <Tooltip content={<ChartTooltip />} />

              <Area
                type="monotone" dataKey="score"
                stroke={color} strokeWidth={2.5}
                fill={`url(#hg-${ticker})`}
                dot={(props: ScoreDotProps) => {
                  const r = props.payload;
                  if (!r || r.anomaly !== 1) return <g key={props.key} />;
                  return (
                    <circle key={props.key}
                      cx={props.cx} cy={props.cy} r={4}
                      fill={P.red} stroke="#13161e" strokeWidth={1.5}
                    />
                  );
                }}
                activeDot={{ r: 5, fill: color, stroke: "#13161e", strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Legend */}
      <div style={{ display: "flex", gap: 16, marginTop: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <div style={{ width: 20, height: 1.5, background: P.green, opacity: 0.4 }} />
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: P.faint }}>Bullish threshold</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <div style={{ width: 20, height: 1.5, background: P.red, opacity: 0.4 }} />
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: P.faint }}>Bearish threshold</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <div style={{ width: 8, height: 8, borderRadius: "50%", background: P.red }} />
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: P.faint }}>Anomaly</span>
        </div>
      </div>
    </motion.div>
  );
}

// ─── Small inline chart for dashboard ────────
// Drop this anywhere you want a compact score history
export function MiniScoreChart({ ticker, currentScore }: { ticker: string; currentScore: number }) {
  const [records, setRecords] = useState<ScoreRecord[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetch(`/api/history?ticker=${encodeURIComponent(ticker)}&days=30`)
      .then(r => r.json())
      .then(j => setRecords(j.records || []))
      .catch(() => {});
  }, [ticker]);

  const color = scoreColor(currentScore);
  const scores = records.map(r => r.score);
  const delta = scores.length >= 2 ? currentScore - scores[0] : 0;

  return (
    <>
      <button onClick={() => setOpen(v => !v)}
        style={{
          display: "flex", alignItems: "center", gap: 6,
          padding: "5px 12px", borderRadius: 8, cursor: "pointer",
          background: open ? `${P.blue}12` : "rgba(255,255,255,0.04)",
          border: `1px solid ${open ? `${P.blue}30` : "rgba(255,255,255,0.08)"}`,
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
          color: open ? P.blue : P.faint, transition: "all 0.15s"
        }}>
        <BarChart3 style={{ width: 12, height: 12 }} />
        History
        {scores.length > 0 && (
          <span style={{ color: delta >= 0 ? P.green : P.red }}>
            {delta >= 0 ? "▲" : "▼"}{Math.abs(delta)}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            style={{ overflow: "hidden", marginTop: 12 }}
          >
            <ScoreChart ticker={ticker} currentScore={currentScore} onClose={() => setOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
