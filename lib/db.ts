// lib/db.ts
// SQLite via better-sqlite3 — runs server-side only
// Install: npm install better-sqlite3 @types/better-sqlite3

import Database from "better-sqlite3";
import path from "path";
import fs from "fs";

// Store DB file in project root — persists across dev restarts
const DB_PATH = path.join(process.cwd(), "alphaquant.db");

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (_db) return _db;

  _db = new Database(DB_PATH);

  // WAL mode for better concurrent read performance
  _db.pragma("journal_mode = WAL");

  // Create tables if they don't exist
  _db.exec(`
    CREATE TABLE IF NOT EXISTS score_history (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker      TEXT    NOT NULL,
      score       INTEGER NOT NULL,
      live_price  REAL    NOT NULL,
      rsi         REAL,
      macd_status TEXT,
      finbert     REAL,
      anomaly     INTEGER DEFAULT 0,
      recorded_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    -- Index for fast per-ticker queries
    CREATE INDEX IF NOT EXISTS idx_ticker_time
      ON score_history(ticker, recorded_at DESC);
  `);
  _db.exec(`
    CREATE TABLE IF NOT EXISTS watchlist (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker     TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker       TEXT NOT NULL,
      alert_type   TEXT NOT NULL,
      condition    TEXT NOT NULL,
      threshold    REAL,
      triggered    INTEGER DEFAULT 0,
      triggered_at TEXT,
      created_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS alert_events (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id     INTEGER NOT NULL,
      ticker       TEXT NOT NULL,
      alert_type   TEXT NOT NULL,
      message      TEXT NOT NULL,
      value        REAL,
      threshold    REAL,
      seen         INTEGER DEFAULT 0,
      triggered_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_alerts_ticker ON alerts(ticker);
    CREATE INDEX IF NOT EXISTS idx_events_seen ON alert_events(seen, triggered_at DESC);
  `);
  return _db;
}

// ── Types ──────────────────────────────────────────────────
export interface ScoreRecord {
  id: number;
  ticker: string;
  score: number;
  live_price: number;
  rsi: number | null;
  macd_status: string | null;
  finbert: number | null;
  anomaly: number;
  recorded_at: string;
}

// ── Write a new score entry ────────────────────────────────
export function insertScore(data: {
  ticker: string;
  score: number;
  live_price: number;
  rsi?: number;
  macd_status?: string;
  finbert?: number;
  anomaly?: boolean;
}) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO score_history (ticker, score, live_price, rsi, macd_status, finbert, anomaly)
    VALUES (@ticker, @score, @live_price, @rsi, @macd_status, @finbert, @anomaly)
  `);
  stmt.run({
    ticker:      data.ticker.toUpperCase(),
    score:       data.score,
    live_price:  data.live_price,
    rsi:         data.rsi ?? null,
    macd_status: data.macd_status ?? null,
    finbert:     data.finbert ?? null,
    anomaly:     data.anomaly ? 1 : 0,
  });
}

// ── Read last N days of history for a ticker ──────────────
export function getHistory(ticker: string, days = 30): ScoreRecord[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT *
    FROM score_history
    WHERE ticker = ?
      AND recorded_at >= datetime('now', '-${days} days')
    ORDER BY recorded_at ASC
  `).all(ticker.toUpperCase()) as ScoreRecord[];
  return rows;
}

// ── Get latest score for each tracked ticker ──────────────
export function getAllLatest(): { ticker: string; score: number; live_price: number; recorded_at: string }[] {
  const db = getDb();
  return db.prepare(`
    SELECT ticker, score, live_price, recorded_at
    FROM score_history
    WHERE id IN (
      SELECT MAX(id) FROM score_history GROUP BY ticker
    )
    ORDER BY ticker ASC
  `).all() as any[];
}

// ── Prune records older than 90 days ─────────────────────
export function pruneOld(days = 90) {
  const db = getDb();
  db.prepare(`
    DELETE FROM score_history
    WHERE recorded_at < datetime('now', '-${days} days')
  `).run();
}

// ── Alert types ───────────────────────────────────────────
export type AlertType =
  | "SCORE_BELOW"
  | "SCORE_ABOVE"
  | "RSI_BELOW"
  | "RSI_ABOVE"
  | "ANOMALY"
  | "MACD_BEARISH"
  | "MACD_BULLISH";

export interface Alert {
  id: number;
  ticker: string;
  alert_type: AlertType;
  condition: string;
  threshold: number | null;
  triggered: number;
  triggered_at: string | null;
  created_at: string;
}

export interface AlertEvent {
  id: number;
  alert_id: number;
  ticker: string;
  alert_type: string;
  message: string;
  value: number | null;
  threshold: number | null;
  seen: number;
  triggered_at: string;
}

// ── Watchlist ─────────────────────────────────────────────
export function addToWatchlist(ticker: string) {
  const db = getDb();
  const exists = db.prepare("SELECT id FROM watchlist WHERE ticker = ?").get(ticker.toUpperCase());
  if (!exists) {
    db.prepare("INSERT INTO watchlist (ticker) VALUES (?)").run(ticker.toUpperCase());
  }
}

export function removeFromWatchlist(ticker: string) {
  const db = getDb();
  db.prepare("DELETE FROM watchlist WHERE ticker = ?").run(ticker.toUpperCase());
  db.prepare("DELETE FROM alerts WHERE ticker = ?").run(ticker.toUpperCase());
}

export function getWatchlist(): { id: number; ticker: string; created_at: string }[] {
  return getDb().prepare("SELECT * FROM watchlist ORDER BY created_at DESC").all() as any[];
}

// ── Alerts CRUD ───────────────────────────────────────────
export function createAlert(ticker: string, type: AlertType, threshold?: number) {
  const db = getDb();
  const labels: Record<AlertType, string> = {
    SCORE_BELOW:   `Score drops below ${threshold}`,
    SCORE_ABOVE:   `Score rises above ${threshold}`,
    RSI_BELOW:     `RSI drops below ${threshold}`,
    RSI_ABOVE:     `RSI rises above ${threshold}`,
    ANOMALY:       "Unusual activity detected",
    MACD_BEARISH:  "MACD turns bearish",
    MACD_BULLISH:  "MACD turns bullish",
  };
  db.prepare(`
    INSERT INTO alerts (ticker, alert_type, condition, threshold)
    VALUES (?, ?, ?, ?)
  `).run(ticker.toUpperCase(), type, labels[type], threshold ?? null);
}

export function deleteAlert(id: number) {
  getDb().prepare("DELETE FROM alerts WHERE id = ?").run(id);
}

export function getAlertsForTicker(ticker: string): Alert[] {
  return getDb().prepare(
    "SELECT * FROM alerts WHERE ticker = ? ORDER BY created_at DESC"
  ).all(ticker.toUpperCase()) as Alert[];
}

// ── Alert evaluation — called after every analysis ────────
export function evaluateAlerts(data: {
  ticker: string;
  score: number;
  rsi: number;
  macd_status: string;
  anomaly: boolean;
}) {
  const db = getDb();
  const alerts = db.prepare(
    "SELECT * FROM alerts WHERE ticker = ? AND triggered = 0"
  ).all(data.ticker.toUpperCase()) as Alert[];

  const insertEvent = db.prepare(`
    INSERT INTO alert_events (alert_id, ticker, alert_type, message, value, threshold)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const markTriggered = db.prepare(`
    UPDATE alerts SET triggered = 1, triggered_at = datetime('now') WHERE id = ?
  `);

  for (const alert of alerts) {
    let fired = false;
    let message = "";
    let value: number | null = null;

    switch (alert.alert_type) {
      case "SCORE_BELOW":
        if (alert.threshold != null && data.score <= alert.threshold) {
          fired = true;
          value = data.score;
          message = `${data.ticker} score dropped to ${data.score} (below ${alert.threshold})`;
        }
        break;
      case "SCORE_ABOVE":
        if (alert.threshold != null && data.score >= alert.threshold) {
          fired = true;
          value = data.score;
          message = `${data.ticker} score rose to ${data.score} (above ${alert.threshold})`;
        }
        break;
      case "RSI_BELOW":
        if (alert.threshold != null && data.rsi <= alert.threshold) {
          fired = true;
          value = data.rsi;
          message = `${data.ticker} RSI hit ${data.rsi.toFixed(1)} (below ${alert.threshold})`;
        }
        break;
      case "RSI_ABOVE":
        if (alert.threshold != null && data.rsi >= alert.threshold) {
          fired = true;
          value = data.rsi;
          message = `${data.ticker} RSI hit ${data.rsi.toFixed(1)} (above ${alert.threshold})`;
        }
        break;
      case "ANOMALY":
        if (data.anomaly) {
          fired = true;
          message = `${data.ticker} — unusual price/volume activity detected`;
        }
        break;
      case "MACD_BEARISH":
        if (data.macd_status === "BEARISH") {
          fired = true;
          message = `${data.ticker} MACD turned bearish`;
        }
        break;
      case "MACD_BULLISH":
        if (data.macd_status === "BULLISH") {
          fired = true;
          message = `${data.ticker} MACD turned bullish`;
        }
        break;
    }

    if (fired) {
      insertEvent.run(alert.id, data.ticker.toUpperCase(), alert.alert_type, message, value, alert.threshold);
      markTriggered.run(alert.id);
    }
  }
}

// ── Get unseen alert events ───────────────────────────────
export function getUnseenEvents(): AlertEvent[] {
  return getDb().prepare(
    "SELECT * FROM alert_events WHERE seen = 0 ORDER BY triggered_at DESC"
  ).all() as AlertEvent[];
}

export function markEventsSeen(ids: number[]) {
  if (!ids.length) return;
  const db = getDb();
  const stmt = db.prepare("UPDATE alert_events SET seen = 1 WHERE id = ?");
  ids.forEach(id => stmt.run(id));
}

export function getAllEvents(limit = 50): AlertEvent[] {
  return getDb().prepare(
    "SELECT * FROM alert_events ORDER BY triggered_at DESC LIMIT ?"
  ).all(limit) as AlertEvent[];
}