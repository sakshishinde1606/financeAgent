import { NextRequest, NextResponse } from "next/server";
import {
  getWatchlist, addToWatchlist, removeFromWatchlist,
  createAlert, deleteAlert, getAlertsForTicker,
  getUnseenEvents, markEventsSeen, getAllEvents,
  AlertType
} from "@/lib/db";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const action = searchParams.get("action") || "watchlist";
  const ticker = searchParams.get("ticker");

  if (action === "events") {
    const unseen = getUnseenEvents();
    return NextResponse.json({ events: unseen, count: unseen.length });
  }
  if (action === "all_events") {
    return NextResponse.json({ events: getAllEvents(50) });
  }
  if (action === "alerts" && ticker) {
    return NextResponse.json({ alerts: getAlertsForTicker(ticker) });
  }

  const list = getWatchlist();
  return NextResponse.json({ watchlist: list });
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { action, ticker, alert_type, threshold, ids } = body;

  switch (action) {
    case "add_ticker":
      if (!ticker) return NextResponse.json({ error: "ticker required" }, { status: 400 });
      addToWatchlist(ticker);
      return NextResponse.json({ ok: true });

    case "remove_ticker":
      if (!ticker) return NextResponse.json({ error: "ticker required" }, { status: 400 });
      removeFromWatchlist(ticker);
      return NextResponse.json({ ok: true });

    case "create_alert":
      if (!ticker || !alert_type) return NextResponse.json({ error: "ticker and alert_type required" }, { status: 400 });
      createAlert(ticker, alert_type as AlertType, threshold);
      return NextResponse.json({ ok: true });

    case "delete_alert":
      if (!body.id) return NextResponse.json({ error: "id required" }, { status: 400 });
      deleteAlert(body.id);
      return NextResponse.json({ ok: true });

    case "mark_seen":
      if (!ids?.length) return NextResponse.json({ error: "ids required" }, { status: 400 });
      markEventsSeen(ids);
      return NextResponse.json({ ok: true });

    default:
      return NextResponse.json({ error: "unknown action" }, { status: 400 });
  }
}