"use client";

import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Bell, BellOff, Plus, Trash2, X, Check, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";

const P = {
  green: "#3ecf8e", red: "#f0524f", amber: "#f0a050",
  blue: "#5b8dee", teal: "#2ec4b6",
  text: "#dde1ec", dim: "#8b92a8", faint: "#454c61",
};

interface AlertItem {
  id: number; ticker: string; alert_type: string;
  condition: string; threshold: number | null;
  triggered: number; triggered_at: string | null; created_at: string;
}

interface AlertEvent {
  id: number; alert_id: number; ticker: string;
  alert_type: string; message: string;
  value: number | null; threshold: number | null;
  seen: number; triggered_at: string;
}

interface WatchedTicker {
  id: number; ticker: string; created_at: string;
}

const ALERT_OPTIONS = [
  { type: "ANOMALY",      label: "Unusual activity detected",    needsThreshold: false },
  { type: "SCORE_BELOW",  label: "Score drops below...",         needsThreshold: true  },
  { type: "SCORE_ABOVE",  label: "Score rises above...",         needsThreshold: true  },
  { type: "RSI_BELOW",    label: "RSI drops below...",           needsThreshold: true  },
  { type: "RSI_ABOVE",    label: "RSI rises above...",           needsThreshold: true  },
  { type: "MACD_BEARISH", label: "MACD turns bearish",           needsThreshold: false },
  { type: "MACD_BULLISH", label: "MACD turns bullish",           needsThreshold: false },
];

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

// ── Alert event card ──────────────────────────
function EventCard({ event, onSeen }: { event: AlertEvent; onSeen: () => void }) {
  return (
    <motion.div initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
      style={{
        padding: "12px 14px", borderRadius: 12,
        background: event.seen ? "rgba(255,255,255,0.02)" : "rgba(240,160,80,0.07)",
        border: `1px solid ${event.seen ? "rgba(255,255,255,0.05)" : "rgba(240,160,80,0.2)"}`,
        display: "flex", gap: 12, alignItems: "flex-start"
      }}>
      <div style={{
        width: 28, height: 28, borderRadius: 8, flexShrink: 0,
        background: event.seen ? "rgba(255,255,255,0.04)" : "rgba(240,160,80,0.12)",
        border: `1px solid ${event.seen ? "rgba(255,255,255,0.06)" : "rgba(240,160,80,0.25)"}`,
        display: "flex", alignItems: "center", justifyContent: "center"
      }}>
        <AlertTriangle style={{ width: 13, height: 13, color: event.seen ? P.faint : P.amber }} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
            fontWeight: 600, color: P.blue, letterSpacing: "0.06em"
          }}>
            {event.ticker}
          </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>
            {timeAgo(event.triggered_at)}
          </span>
        </div>
        <p style={{
          fontFamily: "'Instrument Sans', sans-serif", fontSize: 13,
          color: event.seen ? P.dim : P.text, marginTop: 3, lineHeight: 1.5
        }}>
          {event.message}
        </p>
      </div>
      {!event.seen && (
        <button onClick={onSeen} style={{
          width: 24, height: 24, borderRadius: 6, cursor: "pointer", flexShrink: 0,
          background: "rgba(62,207,142,0.1)", border: "1px solid rgba(62,207,142,0.2)",
          display: "flex", alignItems: "center", justifyContent: "center", color: P.green
        }}>
          <Check style={{ width: 11, height: 11 }} />
        </button>
      )}
    </motion.div>
  );
}

// ── Per-ticker alert manager ──────────────────
function TickerAlerts({ ticker, onRemoveTicker }: { ticker: string; onRemoveTicker: () => void }) {
  const [alerts, setAlerts]     = useState<AlertItem[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [adding, setAdding]     = useState(false);
  const [selType, setSelType]   = useState(ALERT_OPTIONS[0].type);
  const [threshold, setThreshold] = useState("");

  const loadAlerts = useCallback(async () => {
    const res = await fetch(`/api/watchlist?action=alerts&ticker=${ticker}`);
    const j = await res.json();
    setAlerts(j.alerts || []);
  }, [ticker]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const res = await fetch(`/api/watchlist?action=alerts&ticker=${ticker}`);
      const j = await res.json();
      if (!cancelled) setAlerts(j.alerts || []);
    };
    void run();
    return () => { cancelled = true; };
  }, [ticker]);

  const addAlert = async () => {
    const opt = ALERT_OPTIONS.find(o => o.type === selType)!;
    await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_alert", ticker,
        alert_type: selType,
        threshold: opt.needsThreshold ? parseFloat(threshold) : undefined,
      }),
    });
    setAdding(false);
    setThreshold("");
    loadAlerts();
  };

  const removeAlert = async (id: number) => {
    await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_alert", id }),
    });
    loadAlerts();
  };

  const activeAlerts  = alerts.filter(a => !a.triggered);
  const firedAlerts   = alerts.filter(a => a.triggered);

  return (
    <div style={{
      background: "rgba(255,255,255,0.025)",
      border: "1px solid rgba(255,255,255,0.07)",
      borderRadius: 14, overflow: "hidden"
    }}>
      {/* Header */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "12px 14px", cursor: "pointer",
        borderBottom: expanded ? "1px solid rgba(255,255,255,0.06)" : "none"
      }}
        onClick={() => setExpanded(v => !v)}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{
            fontFamily: "'Syne', sans-serif", fontWeight: 700,
            fontSize: 14, color: P.text, letterSpacing: "-0.01em"
          }}>
            {ticker}
          </span>
          {activeAlerts.length > 0 && (
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
              padding: "2px 7px", borderRadius: 5,
              background: "rgba(91,141,238,0.12)",
              border: "1px solid rgba(91,141,238,0.25)", color: P.blue
            }}>
              {activeAlerts.length} active
            </span>
          )}
          {firedAlerts.length > 0 && (
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
              padding: "2px 7px", borderRadius: 5,
              background: "rgba(240,160,80,0.1)",
              border: "1px solid rgba(240,160,80,0.25)", color: P.amber
            }}>
              {firedAlerts.length} fired
            </span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button onClick={e => { e.stopPropagation(); onRemoveTicker(); }} style={{
            width: 24, height: 24, borderRadius: 6, cursor: "pointer",
            background: "rgba(240,82,79,0.08)", border: "1px solid rgba(240,82,79,0.2)",
            display: "flex", alignItems: "center", justifyContent: "center", color: P.red
          }}>
            <X style={{ width: 11, height: 11 }} />
          </button>
          {expanded
            ? <ChevronUp style={{ width: 14, height: 14, color: P.faint }} />
            : <ChevronDown style={{ width: 14, height: 14, color: P.faint }} />}
        </div>
      </div>

      {/* Body */}
      <AnimatePresence>
        {expanded && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }} style={{ overflow: "hidden" }}>
            <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>

              {/* Active alerts */}
              {activeAlerts.map(alert => (
                <div key={alert.id} style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "8px 12px", borderRadius: 9,
                  background: "rgba(91,141,238,0.06)",
                  border: "1px solid rgba(91,141,238,0.15)"
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Bell style={{ width: 12, height: 12, color: P.blue, flexShrink: 0 }} />
                    <span style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.dim }}>
                      {alert.condition}
                    </span>
                  </div>
                  <button onClick={() => removeAlert(alert.id)} style={{
                    width: 22, height: 22, borderRadius: 6, cursor: "pointer",
                    background: "none", border: "1px solid rgba(255,255,255,0.08)",
                    display: "flex", alignItems: "center", justifyContent: "center", color: P.faint
                  }}>
                    <Trash2 style={{ width: 10, height: 10 }} />
                  </button>
                </div>
              ))}

              {/* Fired alerts */}
              {firedAlerts.map(alert => (
                <div key={alert.id} style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "8px 12px", borderRadius: 9,
                  background: "rgba(240,160,80,0.05)",
                  border: "1px solid rgba(240,160,80,0.15)"
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Check style={{ width: 12, height: 12, color: P.amber, flexShrink: 0 }} />
                    <span style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.faint }}>
                      {alert.condition}
                    </span>
                    {alert.triggered_at && (
                      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>
                        · {timeAgo(alert.triggered_at)}
                      </span>
                    )}
                  </div>
                  <button onClick={() => removeAlert(alert.id)} style={{
                    width: 22, height: 22, borderRadius: 6, cursor: "pointer",
                    background: "none", border: "1px solid rgba(255,255,255,0.06)",
                    display: "flex", alignItems: "center", justifyContent: "center", color: P.faint
                  }}>
                    <Trash2 style={{ width: 10, height: 10 }} />
                  </button>
                </div>
              ))}

              {alerts.length === 0 && (
                <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.faint, textAlign: "center", padding: "8px 0" }}>
                  No alerts set — add one below
                </p>
              )}

              {/* Add alert form */}
              {!adding ? (
                <button onClick={() => setAdding(true)} style={{
                  display: "flex", alignItems: "center", gap: 7,
                  padding: "8px 12px", borderRadius: 9, cursor: "pointer",
                  background: "rgba(255,255,255,0.03)",
                  border: "1px dashed rgba(255,255,255,0.1)",
                  fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.faint,
                  width: "100%", justifyContent: "center"
                }}>
                  <Plus style={{ width: 13, height: 13 }} />
                  Add alert
                </button>
              ) : (
                <div style={{
                  padding: "12px", borderRadius: 10,
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  display: "flex", flexDirection: "column", gap: 10
                }}>
                  {/* Alert type selector */}
                  <select value={selType} onChange={e => setSelType(e.target.value)}
                    style={{
                      background: "rgba(255,255,255,0.05)",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 8, padding: "8px 12px",
                      fontFamily: "'Instrument Sans', sans-serif", fontSize: 13,
                      color: P.text, outline: "none", width: "100%"
                    }}>
                    {ALERT_OPTIONS.map(o => (
                      <option key={o.type} value={o.type}
                        style={{ background: "#13161e" }}>
                        {o.label}
                      </option>
                    ))}
                  </select>

                  {/* Threshold input */}
                  {ALERT_OPTIONS.find(o => o.type === selType)?.needsThreshold && (
                    <input
                      type="number" placeholder="Enter value (e.g. 30)"
                      value={threshold} onChange={e => setThreshold(e.target.value)}
                      style={{
                        background: "rgba(255,255,255,0.05)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        borderRadius: 8, padding: "8px 12px",
                        fontFamily: "'IBM Plex Mono', monospace", fontSize: 13,
                        color: P.text, outline: "none", width: "100%"
                      }}
                    />
                  )}

                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={addAlert} style={{
                      flex: 1, padding: "8px", borderRadius: 8, cursor: "pointer",
                      background: `linear-gradient(130deg, ${P.blue}, ${P.teal})`,
                      border: "none", fontFamily: "'Syne', sans-serif",
                      fontWeight: 700, fontSize: 13, color: "#fff"
                    }}>
                      Set Alert
                    </button>
                    <button onClick={() => setAdding(false)} style={{
                      padding: "8px 14px", borderRadius: 8, cursor: "pointer",
                      background: "rgba(255,255,255,0.04)",
                      border: "1px solid rgba(255,255,255,0.08)",
                      fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.faint
                    }}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Main watchlist panel ──────────────────────
export default function WatchlistPanel({ onClose }: { onClose?: () => void }) {
  const [watchlist, setWatchlist]   = useState<WatchedTicker[]>([]);
  const [events, setEvents]         = useState<AlertEvent[]>([]);
  const [unseenCount, setUnseenCount] = useState(0);
  const [tab, setTab]               = useState<"alerts"|"events">("alerts");
  const [addInput, setAddInput]     = useState("");

  const load = useCallback(async () => {
    const [wRes, eRes] = await Promise.all([
      fetch("/api/watchlist"),
      fetch("/api/watchlist?action=all_events"),
    ]);
    const [wJson, eJson] = await Promise.all([wRes.json(), eRes.json()]);
    setWatchlist(wJson.watchlist || []);
    setEvents(eJson.events || []);
    setUnseenCount((eJson.events || []).filter((e: AlertEvent) => !e.seen).length);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const [wRes, eRes] = await Promise.all([
        fetch("/api/watchlist"),
        fetch("/api/watchlist?action=all_events"),
      ]);
      const [wJson, eJson] = await Promise.all([wRes.json(), eRes.json()]);
      if (cancelled) return;
      setWatchlist(wJson.watchlist || []);
      setEvents(eJson.events || []);
      setUnseenCount((eJson.events || []).filter((e: AlertEvent) => !e.seen).length);
    };
    void run();
    // Poll for new events every 30s while panel is open
    const interval = setInterval(() => { void run(); }, 30000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  const addTicker = async () => {
    if (!addInput.trim()) return;
    await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "add_ticker", ticker: addInput.trim().toUpperCase() }),
    });
    setAddInput("");
    load();
  };

  const removeTicker = async (ticker: string) => {
    await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove_ticker", ticker }),
    });
    load();
  };

  const markAllSeen = async () => {
    const ids = events.filter(e => !e.seen).map(e => e.id);
    if (!ids.length) return;
    await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_seen", ids }),
    });
    load();
  };

  const markOneSeen = async (id: number) => {
    await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_seen", ids: [id] }),
    });
    load();
  };

  return (
    <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 20 }}
      style={{
        width: "100%", maxWidth: 420,
        background: "#13161e",
        border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: 20, overflow: "hidden",
        display: "flex", flexDirection: "column",
        maxHeight: "85vh"
      }}>

      {/* Panel header */}
      <div style={{
        padding: "18px 20px 14px",
        borderBottom: "1px solid rgba(255,255,255,0.06)",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        flexShrink: 0
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Bell style={{ width: 16, height: 16, color: P.blue }} />
          <span style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 16, color: P.text, letterSpacing: "-0.01em" }}>
            Watchlist & Alerts
          </span>
          {unseenCount > 0 && (
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
              padding: "2px 8px", borderRadius: 10,
              background: "rgba(240,160,80,0.15)",
              border: "1px solid rgba(240,160,80,0.3)", color: P.amber,
              fontWeight: 600
            }}>
              {unseenCount} new
            </span>
          )}
        </div>
        {onClose && (
          <button onClick={onClose} style={{
            width: 28, height: 28, borderRadius: 8, cursor: "pointer",
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
            display: "flex", alignItems: "center", justifyContent: "center", color: P.faint
          }}>
            <X style={{ width: 13, height: 13 }} />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div style={{
        display: "flex", gap: 0,
        borderBottom: "1px solid rgba(255,255,255,0.06)",
        flexShrink: 0
      }}>
        {([
          { id: "alerts" as const, label: "Alerts" },
          { id: "events" as const, label: `Fired${unseenCount > 0 ? ` (${unseenCount})` : ""}` },
        ] as const).map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            style={{
              flex: 1, padding: "10px", cursor: "pointer",
              background: "none", border: "none",
              fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 13,
              color: tab === t.id ? P.text : P.faint,
              borderBottom: `2px solid ${tab === t.id ? P.blue : "transparent"}`,
              transition: "all 0.15s"
            }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable body */}
      <div style={{ flex: 1, overflowY: "auto", padding: "16px" }}>

        {tab === "alerts" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>

            {/* Add ticker */}
            <div style={{
              display: "flex", gap: 8, marginBottom: 6,
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 12, padding: "6px 6px 6px 14px"
            }}>
              <input type="text" placeholder="Add ticker to watch (e.g. TSLA)"
                value={addInput} onChange={e => setAddInput(e.target.value.toUpperCase())}
                onKeyDown={e => { if (e.key === "Enter") addTicker(); }}
                style={{
                  flex: 1, background: "none", border: "none", outline: "none",
                  fontFamily: "'IBM Plex Mono', monospace", fontSize: 13,
                  color: P.text, caretColor: P.blue
                }}
              />
              <button onClick={addTicker} style={{
                padding: "7px 14px", borderRadius: 9, cursor: "pointer",
                background: `linear-gradient(130deg, ${P.blue}, ${P.teal})`,
                border: "none", fontFamily: "'Syne', sans-serif",
                fontWeight: 700, fontSize: 12, color: "#fff"
              }}>
                Watch
              </button>
            </div>

            {watchlist.length === 0 && (
              <div style={{ textAlign: "center", padding: "24px 0" }}>
                <BellOff style={{ width: 28, height: 28, color: P.faint, margin: "0 auto 10px" }} />
                <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 14, color: P.faint }}>
                  No tickers being watched yet
                </p>
              </div>
            )}

            {watchlist.map(w => (
              <TickerAlerts
                key={w.ticker}
                ticker={w.ticker}
                onRemoveTicker={() => removeTicker(w.ticker)}
              />
            ))}
          </div>
        )}

        {tab === "events" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {unseenCount > 0 && (
              <button onClick={markAllSeen} style={{
                width: "100%", padding: "8px", borderRadius: 9, cursor: "pointer",
                background: "rgba(62,207,142,0.07)",
                border: "1px solid rgba(62,207,142,0.2)",
                fontFamily: "'Syne', sans-serif", fontWeight: 600, fontSize: 12,
                color: P.green, marginBottom: 4
              }}>
                Mark all as read
              </button>
            )}

            {events.length === 0 && (
              <div style={{ textAlign: "center", padding: "24px 0" }}>
                <Bell style={{ width: 28, height: 28, color: P.faint, margin: "0 auto 10px" }} />
                <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 14, color: P.faint }}>
                  No alerts fired yet
                </p>
                <p style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 12, color: P.faint, opacity: 0.7, marginTop: 6 }}>
                  Set up alerts in the Alerts tab and they&apos;ll appear here when triggered
                </p>
              </div>
            )}

            <AnimatePresence>
              {events.map(event => (
                <EventCard key={event.id} event={event} onSeen={() => markOneSeen(event.id)} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ── Bell icon for header — shows unseen count ─
export function WatchlistBell({ onClick }: { onClick: () => void }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch("/api/watchlist?action=events");
        const j = await res.json();
        setCount(j.count || 0);
      } catch {}
    };
    check();
    const iv = setInterval(check, 30000);
    return () => clearInterval(iv);
  }, []);

  return (
    <button onClick={onClick} style={{
      position: "relative", width: 34, height: 34, borderRadius: 10,
      cursor: "pointer", background: "rgba(255,255,255,0.04)",
      border: count > 0 ? "1px solid rgba(240,160,80,0.3)" : "1px solid rgba(255,255,255,0.07)",
      display: "flex", alignItems: "center", justifyContent: "center",
      color: count > 0 ? P.amber : P.faint, transition: "all 0.2s"
    }}>
      <Bell style={{ width: 15, height: 15 }} />
      {count > 0 && (
        <span style={{
          position: "absolute", top: -4, right: -4,
          width: 16, height: 16, borderRadius: "50%",
          background: P.amber, color: "#000",
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 9, fontWeight: 800,
          display: "flex", alignItems: "center", justifyContent: "center",
          border: "2px solid #13161e"
        }}>
          {count > 9 ? "9+" : count}
        </span>
      )}
    </button>
  );
}
