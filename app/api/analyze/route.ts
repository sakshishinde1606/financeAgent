import { NextResponse } from "next/server";
import { analyzeAsset } from "@/lib/analyze";

export async function POST(request: Request) {
  try {
    const { query } = await request.json();
    if (!query || typeof query !== "string") {
      return NextResponse.json(
        { error: "Query is required and must be a string." },
        { status: 400 }
      );
    }

    const outcome = await analyzeAsset(query);
    if (!outcome.ok) {
      return NextResponse.json(
        {
          error: outcome.error,
          ...(outcome.details !== undefined ? { details: outcome.details } : {}),
          ...(outcome.resolved_ticker !== undefined ? { resolved_ticker: outcome.resolved_ticker } : {}),
          ...(outcome.received_query !== undefined ? { received_query: outcome.received_query } : {}),
          ...(outcome.tried !== undefined ? { tried: outcome.tried } : {}),
          ...(outcome.suggestions !== undefined ? { suggestions: outcome.suggestions } : {}),
        },
        { status: outcome.status }
      );
    }

    return NextResponse.json(outcome.data);
  } catch (error) {
    console.error("Pipeline failure:", error);
    return NextResponse.json(
      { error: "Pipeline failure", details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
