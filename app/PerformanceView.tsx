"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer,
} from "recharts";
import { Loader2, Play } from "lucide-react";
import type { BacktestResult } from "@/app/types";

const P = {
  green: "#3ecf8e",
  red: "#f0524f",
  amber: "#f0a050",
  blue: "#5b8dee",
  teal: "#2ec4b6",
  text: "#dde1ec",
  dim: "#8b92a8",
  faint: "#454c61",
};

const formatPercent = (value: number | null) =>
  value == null ? "—" : `${(value * 100).toFixed(2)}%`;

const formatNumber = (value: number | null, digits = 2) =>
  value == null ? "—" : value.toFixed(digits);

const inputStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.04)",
  border: "1px solid rgba(255,255,255,0.09)",
  borderRadius: 10,
  padding: "9px 12px",
  fontFamily: "'IBM Plex Mono', monospace",
  fontSize: 12,
  color: P.text,
  outline: "none",
  width: "100%",
};

const labelStyle: React.CSSProperties = {
  fontFamily: "'IBM Plex Mono', monospace",
  fontSize: 10,
  color: P.faint,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  display: "block",
  marginBottom: 6,
};

function MetricRow({
  label,
  strategy,
  buyHold,
}: {
  label: string;
  strategy: string;
  buyHold: string;
}) {
  return (
    <tr>
      <td style={{ padding: "10px 0", fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.dim }}>
        {label}
      </td>
      <td style={{ padding: "10px 0", textAlign: "right", fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: P.green }}>
        {strategy}
      </td>
      <td style={{ padding: "10px 0", textAlign: "right", fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: P.blue }}>
        {buyHold}
      </td>
    </tr>
  );
}

export default function PerformanceView() {
  const [ticker, setTicker] = useState("SPY");
  const [startDate, setStartDate] = useState("2018-01-01");
  const [endDate, setEndDate] = useState("2025-12-31");
  const [threshold, setThreshold] = useState("60");
  const [costBps, setCostBps] = useState("10");
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runBacktest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const parsedCost = Number(costBps);
      const res = await fetch("/api/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: ticker.trim().toUpperCase(),
          start_date: startDate,
          end_date: endDate,
          upper_threshold: Number(threshold) || 60,
          cost_bps: Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : 10,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Backtest failed (" + res.status + ")");
      setResult(data as BacktestResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, [ticker, startDate, endDate, threshold, costBps]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void runBacktest();
    }, 0);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const m = result?.metrics.strategy;
  const bh = result?.metrics.buy_and_hold;

  return (
    <div style={{ width: "100%", maxWidth: 1100, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 28, color: P.text, letterSpacing: "-0.02em", margin: 0 }}>
            Performance
          </h1>
          <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.dim, margin: "6px 0 0", maxWidth: 720, lineHeight: 1.55 }}>
            Walk-forward backtest of the technical-only score (RSI, MACD, Bollinger). Long above the upper threshold, flat otherwise; signal executes on the next bar&apos;s open.
          </p>
        </div>
      </div>

      <div style={{ background: "rgba(240,160,80,0.08)", border: "1px solid rgba(240,160,80,0.25)", borderRadius: 12, padding: "10px 14px", fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: P.amber, lineHeight: 1.6 }}>
        Past performance is not indicative of future results. This is a hypothetical backtest using technical indicators only; historical news sentiment, macro telemetry, and options flow are not included.
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); void runBacktest(); }}
        style={{ background: "rgba(255,255,255,0.026)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 16, padding: "16px 18px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 12, alignItems: "end" }}
      >
        <div>
          <label style={labelStyle} htmlFor="bt-ticker">Ticker</label>
          <input id="bt-ticker" style={inputStyle} value={ticker} onChange={(e) => setTicker(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle} htmlFor="bt-start">Start date</label>
          <input id="bt-start" type="date" style={inputStyle} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle} htmlFor="bt-end">End date</label>
          <input id="bt-end" type="date" style={inputStyle} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle} htmlFor="bt-threshold">Upper threshold</label>
          <input id="bt-threshold" type="number" min={1} max={95} style={inputStyle} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle} htmlFor="bt-cost">Cost (bps)</label>
          <input id="bt-cost" type="number" min={0} step={1} style={inputStyle} value={costBps} onChange={(e) => setCostBps(e.target.value)} />
        </div>
        <button
          type="submit"
          disabled={loading}
          style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "10px 16px", borderRadius: 10, border: "none", cursor: loading ? "wait" : "pointer", background: "linear-gradient(130deg," + P.blue + "," + P.teal + ")", color: "#fff", fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 13 }}
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
          Run
        </button>
      </form>

      {error && (
        <div style={{ background: "rgba(240,82,79,0.1)", border: "1px solid rgba(240,82,79,0.3)", borderRadius: 12, padding: "12px 16px", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: P.red }}>
          {error}
        </div>
      )}

      {loading && !result && (
        <div style={{ padding: "40px 0", textAlign: "center", color: P.dim, fontFamily: "'IBM Plex Mono', monospace", fontSize: 12 }}>
          Running backtest...
        </div>
      )}

      {result && (
        <>
          <div style={{ background: "rgba(255,255,255,0.026)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 16, padding: "18px 20px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              <span style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 15, color: P.text }}>
                {result.ticker} equity curve
              </span>
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>
                {result.evaluation_start} to {result.evaluation_end} · {result.bars} bars · {result.strategy.cost_bps} bps per change
              </span>
            </div>
            <div style={{ width: "100%", height: 340 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={result.equity_curve} margin={{ top: 8, right: 18, bottom: 8, left: 4 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="date" minTickGap={50} tick={{ fill: P.faint, fontSize: 10, fontFamily: "'IBM Plex Mono', monospace" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: P.faint, fontSize: 10, fontFamily: "'IBM Plex Mono', monospace" }} axisLine={false} tickLine={false} domain={["auto", "auto"]} tickFormatter={(value) => Number(value).toFixed(2)} />
                  <Tooltip content={<EquityTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace" }} />
                  <Line type="monotone" dataKey="strategy" name="Strategy" stroke={P.green} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="buy_and_hold" name="Buy & Hold" stroke={P.blue} strokeWidth={1.5} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {m && bh && (
            <div style={{ background: "rgba(255,255,255,0.026)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 16, padding: "18px 20px" }}>
              <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 15, color: P.text, marginBottom: 6 }}>
                Metrics
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                    <th style={{ textAlign: "left", padding: "6px 0", fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint, fontWeight: 500 }}>Metric</th>
                    <th style={{ textAlign: "right", padding: "6px 0", fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.green, fontWeight: 500 }}>Strategy</th>
                    <th style={{ textAlign: "right", padding: "6px 0", fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.blue, fontWeight: 500 }}>Buy &amp; Hold</th>
                  </tr>
                </thead>
                <tbody>
                  <MetricRow label="Total return" strategy={formatPercent(m.total_return)} buyHold={formatPercent(bh.total_return)} />
                  <MetricRow label="CAGR" strategy={formatPercent(m.cagr)} buyHold={formatPercent(bh.cagr)} />
                  <MetricRow label="Sharpe" strategy={formatNumber(m.sharpe)} buyHold={formatNumber(bh.sharpe)} />
                  <MetricRow label="Max drawdown" strategy={formatPercent(m.max_drawdown)} buyHold={formatPercent(bh.max_drawdown)} />
                  <MetricRow label="Win rate" strategy={formatPercent(m.win_rate)} buyHold={formatPercent(bh.win_rate)} />
                  <MetricRow label="Trades" strategy={String(m.number_of_trades)} buyHold={String(bh.number_of_trades)} />
                  <MetricRow label="Final equity (start = 1)" strategy={formatNumber(m.final_equity, 3)} buyHold={formatNumber(bh.final_equity, 3)} />
                </tbody>
              </table>
              <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 11, color: P.faint, margin: "14px 0 0", lineHeight: 1.6 }}>
                {result.strategy.score_method} {result.strategy.cost_model}; {result.strategy.signal_execution}. Buy-and-hold enters at the first evaluation open and pays the same one-way cost.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EquityTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: { date: string; strategy: number; buy_and_hold: number } }>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div style={{ background: "#13161e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 10, padding: "10px 14px" }}>
      <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: P.text, margin: "0 0 4px" }}>{point.date}</p>
      <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: P.green, margin: 0 }}>Strategy: {Number(point.strategy).toFixed(3)}</p>
      <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: P.blue, margin: 0 }}>Buy &amp; Hold: {Number(point.buy_and_hold).toFixed(3)}</p>
    </div>
  );
}
