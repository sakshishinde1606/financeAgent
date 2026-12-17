import { NextResponse } from 'next/server';
import { getSignalOutcomes } from '@/lib/db';
import { computeSignalStats } from '@/lib/signal-stats';

function isValidSince(value: string): boolean {
  if (value.length !== 10 || value[4] !== '-' || value[7] !== '-') return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawHorizon = searchParams.get('horizon') ?? '5';
    if (rawHorizon !== '1' && rawHorizon !== '5' && rawHorizon !== '20') {
      return NextResponse.json({ error: 'horizon must be one of 1, 5, 20' }, { status: 400 });
    }
    const horizon = Number(rawHorizon);
    const since = searchParams.get('since') ?? undefined;
    if (since && !isValidSince(since)) {
      return NextResponse.json({ error: 'since must be YYYY-MM-DD' }, { status: 400 });
    }
    const rows = await getSignalOutcomes(horizon, since);
    const stats = computeSignalStats(rows);
    return NextResponse.json({ horizon, since: since ?? null, ...stats });
  } catch (error) {
    console.error('[signal-stats] query failed', error);
    return NextResponse.json({ error: 'Could not load signal stats', details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
