// lib/db.ts — Vercel Postgres version
import { sql } from "@vercel/postgres";

// ── Create tables if they don't exist ─────────────────────
// Memoized per server process so the DDL runs once, even under concurrent queries.
let initDbPromise: Promise<void> | null = null;

export function initDb(): Promise<void> {
  if (!initDbPromise) {
    initDbPromise = createTables().catch((error) => {
      initDbPromise = null;
      throw error;
    });
  }
  return initDbPromise;
}

async function createTables() {
  await sql`
    CREATE TABLE IF NOT EXISTS score_history (
      id          SERIAL PRIMARY KEY,
      ticker      TEXT    NOT NULL,
      score       INTEGER NOT NULL,
      live_price  REAL    NOT NULL,
      rsi         REAL,
      macd_status TEXT,
      finbert     REAL, -- legacy column name; stores lexicon_sentiment_score
      anomaly     INTEGER DEFAULT 0,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_ticker_time
      ON score_history(ticker, recorded_at DESC)
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS watchlist (
      id         SERIAL PRIMARY KEY,
      ticker     TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS alerts (
      id           SERIAL PRIMARY KEY,
      ticker       TEXT NOT NULL,
      alert_type   TEXT NOT NULL,
      condition    TEXT NOT NULL,
      threshold    REAL,
      triggered    INTEGER DEFAULT 0,
      triggered_at TIMESTAMPTZ,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_alerts_ticker ON alerts(ticker)
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS alert_events (
      id           SERIAL PRIMARY KEY,
      alert_id     INTEGER NOT NULL,
      ticker       TEXT NOT NULL,
      alert_type   TEXT NOT NULL,
      message      TEXT NOT NULL,
      value        REAL,
      threshold    REAL,
      seen         INTEGER DEFAULT 0,
      triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_events_seen
      ON alert_events(seen, triggered_at DESC)
  `;
}

// ── Types ──────────────────────────────────────────────────
export type AlertType =
  | "SCORE_BELOW" | "SCORE_ABOVE"
  | "RSI_BELOW"   | "RSI_ABOVE"
  | "ANOMALY"     | "MACD_BEARISH" | "MACD_BULLISH";

export interface ScoreRecord {
  id: number; ticker: string; score: number;
  live_price: number; rsi: number | null;
  macd_status: string | null; finbert: number | null; // legacy name for lexicon sentiment score
  anomaly: number; recorded_at: string;
}

export interface Alert {
  id: number; ticker: string; alert_type: AlertType;
  condition: string; threshold: number | null;
  triggered: number; triggered_at: string | null; created_at: string;
}

export interface AlertEvent {
  id: number; alert_id: number; ticker: string;
  alert_type: string; message: string;
  value: number | null; threshold: number | null;
  seen: number; triggered_at: string;
}

// ── Score history ──────────────────────────────────────────
export async function insertScore(data: {
  ticker: string; score: number; live_price: number;
  rsi?: number; macd_status?: string; finbert?: number; anomaly?: boolean; // finbert = legacy name for lexicon sentiment score
}) {
  await initDb();
  await sql`
    INSERT INTO score_history (ticker, score, live_price, rsi, macd_status, finbert, anomaly)
    VALUES (
      ${data.ticker.toUpperCase()}, ${Math.round(data.score)}, ${data.live_price},
      ${data.rsi ?? null}, ${data.macd_status ?? null},
      ${data.finbert ?? null}, ${data.anomaly ? 1 : 0}
    )
  `;
}

export async function getHistory(ticker: string, days = 30): Promise<ScoreRecord[]> {
  await initDb();
  const result = await sql`
    SELECT * FROM score_history
    WHERE ticker = ${ticker.toUpperCase()}
      AND recorded_at >= NOW() - (${days} || ' days')::INTERVAL
    ORDER BY recorded_at ASC
  `;
  return result.rows as ScoreRecord[];
}

export async function getAllLatest() {
  await initDb();
  const result = await sql`
    SELECT DISTINCT ON (ticker) ticker, score, live_price, recorded_at
    FROM score_history
    ORDER BY ticker, recorded_at DESC
  `;
  return result.rows;
}

export async function pruneOld(days = 90) {
  await sql`
    DELETE FROM score_history
    WHERE recorded_at < NOW() - (${days} || ' days')::INTERVAL
  `;
}

// ── Watchlist ──────────────────────────────────────────────
export async function addToWatchlist(ticker: string) {
  await initDb();
  await sql`
    INSERT INTO watchlist (ticker) VALUES (${ticker.toUpperCase()})
    ON CONFLICT (ticker) DO NOTHING
  `;
}

export async function removeFromWatchlist(ticker: string) {
  await sql`DELETE FROM watchlist WHERE ticker = ${ticker.toUpperCase()}`;
  await sql`DELETE FROM alerts WHERE ticker = ${ticker.toUpperCase()}`;
}

export async function getWatchlist() {
  await initDb();
  const result = await sql`SELECT * FROM watchlist ORDER BY created_at DESC`;
  return result.rows;
}

// ── Alerts ─────────────────────────────────────────────────
export async function createAlert(ticker: string, type: AlertType, threshold?: number) {
  await initDb();
  const labels: Record<AlertType, string> = {
    SCORE_BELOW:  `Score drops below ${threshold}`,
    SCORE_ABOVE:  `Score rises above ${threshold}`,
    RSI_BELOW:    `RSI drops below ${threshold}`,
    RSI_ABOVE:    `RSI rises above ${threshold}`,
    ANOMALY:      "Unusual activity detected",
    MACD_BEARISH: "MACD turns bearish",
    MACD_BULLISH: "MACD turns bullish",
  };
  await sql`
    INSERT INTO alerts (ticker, alert_type, condition, threshold)
    VALUES (${ticker.toUpperCase()}, ${type}, ${labels[type]}, ${threshold ?? null})
  `;
}

export async function deleteAlert(id: number) {
  await sql`DELETE FROM alerts WHERE id = ${id}`;
}

export async function getAlertsForTicker(ticker: string): Promise<Alert[]> {
  await initDb();
  const result = await sql`
    SELECT * FROM alerts WHERE ticker = ${ticker.toUpperCase()}
    ORDER BY created_at DESC
  `;
  return result.rows as Alert[];
}

export async function evaluateAlerts(data: {
  ticker: string; score: number; rsi: number;
  macd_status: string; anomaly: boolean;
}) {
  await initDb();
  const alertsResult = await sql`
    SELECT * FROM alerts
    WHERE ticker = ${data.ticker.toUpperCase()} AND triggered = 0
  `;
  const alerts = alertsResult.rows as Alert[];

  for (const alert of alerts) {
    let fired = false;
    let message = "";
    let value: number | null = null;

    switch (alert.alert_type) {
      case "SCORE_BELOW":
        if (alert.threshold != null && data.score <= alert.threshold) {
          fired = true; value = data.score;
          message = `${data.ticker} score dropped to ${data.score} (below ${alert.threshold})`;
        }
        break;
      case "SCORE_ABOVE":
        if (alert.threshold != null && data.score >= alert.threshold) {
          fired = true; value = data.score;
          message = `${data.ticker} score rose to ${data.score} (above ${alert.threshold})`;
        }
        break;
      case "RSI_BELOW":
        if (alert.threshold != null && data.rsi <= alert.threshold) {
          fired = true; value = data.rsi;
          message = `${data.ticker} RSI hit ${data.rsi.toFixed(1)} (below ${alert.threshold})`;
        }
        break;
      case "RSI_ABOVE":
        if (alert.threshold != null && data.rsi >= alert.threshold) {
          fired = true; value = data.rsi;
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
      await sql`
        INSERT INTO alert_events (alert_id, ticker, alert_type, message, value, threshold)
        VALUES (${alert.id}, ${data.ticker.toUpperCase()}, ${alert.alert_type},
                ${message}, ${value}, ${alert.threshold})
      `;
      await sql`
        UPDATE alerts SET triggered = 1, triggered_at = NOW() WHERE id = ${alert.id}
      `;
    }
  }
}

export async function getUnseenEvents(): Promise<AlertEvent[]> {
  await initDb();
  const result = await sql`
    SELECT * FROM alert_events WHERE seen = 0
    ORDER BY triggered_at DESC
  `;
  return result.rows as AlertEvent[];
}

export async function markEventsSeen(ids: number[]) {
  if (!ids.length) return;
  const idArray = `{${ids.join(",")}}`;
  await sql`
    UPDATE alert_events SET seen = 1 WHERE id = ANY(${idArray}::int[])
  `;
}

export async function getAllEvents(limit = 50): Promise<AlertEvent[]> {
  await initDb();
  const result = await sql`
    SELECT * FROM alert_events ORDER BY triggered_at DESC LIMIT ${limit}
  `;
  return result.rows as AlertEvent[];
}
