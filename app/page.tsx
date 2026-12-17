"use client";
import { MiniScoreChart } from "./ScoreChart";
import React, { useState, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import WatchlistPanel, { WatchlistBell } from "./WatchlistPanel";
import {
  Search, Loader2, CheckCircle2, Circle,
  AlertTriangle, LayoutGrid, RefreshCw, X,
  TrendingUp, TrendingDown, Minus, ArrowRight, BarChart3, Activity, Bot
} from "lucide-react";
import { AreaChart, Area, ResponsiveContainer, YAxis } from "recharts";
import { AnalysisResult } from "./types";
import PortfolioView from "./PortfolioView";
import SectorDashboard from "./SectorDashboard";
import PerformanceView from "./PerformanceView";
import AgentChat from "./AgentChat";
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

// ─── Score helpers ───────────────────────────
const scoreColor  = (s: number) => s >= 62 ? P.green : s <= 38 ? P.red : P.amber;
const getSentiment = (s: number) => s >= 62 ? "Bullish" : s <= 38 ? "Bearish" : "Neutral";
const getRisk      = (s: number) => s < 38 ? "High" : s < 62 ? "Medium" : "Low";
const macdColor   = (v: string) => v === "BULLISH" ? P.green : v === "BEARISH" ? P.red : P.faint;
const rsiColor    = (v: number) => v >= 70 ? P.red : v <= 30 ? P.green : P.dim;
const bbColor     = (v: string) => v === "OVERSOLD" ? P.green : v === "OVERBOUGHT" ? P.red : P.faint;
const volColor    = (v: string) => v === "HIGH_VOLATILITY" ? P.red : P.green;
const convColor   = (v: string) => v === "HIGH_CONVICTION" ? P.green : P.faint;
const finColor    = (v: number) => v > 0.15 ? P.green : v < -0.15 ? P.red : P.amber;

// ─── Score ring ──────────────────────────────
function ScoreRing({ score }: { score: number }) {
  const r = 52, sz = 120, circ = 2 * Math.PI * r;
  const color = scoreColor(score);
  return (
    <svg width={sz} height={sz} viewBox={`0 0 ${sz} ${sz}`}>
      <circle cx={sz/2} cy={sz/2} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="7"/>
      <motion.circle cx={sz/2} cy={sz/2} r={r} fill="none"
        stroke={color} strokeWidth="7" strokeLinecap="round"
        strokeDasharray={circ}
        initial={{ strokeDashoffset: circ }}
        animate={{ strokeDashoffset: circ - (score/100)*circ }}
        transition={{ duration: 1.4, ease: [0.22,1,0.36,1] }}
        transform={`rotate(-90 ${sz/2} ${sz/2})`}
        style={{ filter: `drop-shadow(0 0 8px ${color}55)` }}
      />
      <text x={sz/2} y={sz/2-4} textAnchor="middle"
        fontSize="26" fontWeight="800" fill={color}
        fontFamily="'Syne', sans-serif" letterSpacing="-1">
        {score}
      </text>
      <text x={sz/2} y={sz/2+14} textAnchor="middle"
        fontSize="11" fill="rgba(255,255,255,0.22)"
        fontFamily="'IBM Plex Mono', monospace">
        out of 100
      </text>
    </svg>
  );
}

// ─── Sparkline ───────────────────────────────
function Spark({ score }: { score: number }) {
  const color = scoreColor(score);
  const data = Array.from({length: 12}, (_, i) => ({
    v: Math.max(5, Math.min(95, score + Math.sin(i*0.9)*10 + Math.sin(i*1.7 + score)*4))
  }));
  data[data.length-1].v = score;
  return (
    <div style={{height: 40, width: "100%"}}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{top:2,bottom:2,left:0,right:0}}>
          <defs>
            <linearGradient id={`g${score}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.25}/>
              <stop offset="100%" stopColor={color} stopOpacity={0}/>
            </linearGradient>
          </defs>
          <YAxis domain={["dataMin-8","dataMax+8"]} hide/>
          <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2}
            fill={`url(#g${score})`} dot={false}/>
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─── Stat block — big number with label ──────
function Stat({ label, value, sub, color = P.text }: {
  label: string; value: string; sub?: string; color?: string
}) {
  return (
    <div style={{display:"flex",flexDirection:"column",gap:2}}>
      <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:11,color:P.faint,letterSpacing:"0.06em",textTransform:"uppercase"}}>
        {label}
      </span>
      <span style={{fontFamily:"'Syne',sans-serif",fontSize:22,fontWeight:800,color,lineHeight:1,letterSpacing:"-0.02em"}}>
        {value}
      </span>
      {sub && <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:10,color:P.faint}}>{sub}</span>}
    </div>
  );
}

// ─── Row — key / value in a list ─────────────
function Row({ label, value, color = P.dim }: { label: string; value: string; color?: string }) {
  return (
    <div style={{
      display:"flex", alignItems:"center", justifyContent:"space-between",
      padding:"10px 0", borderBottom:"1px solid rgba(255,255,255,0.05)"
    }}>
      <span style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:13,color:P.dim}}>{label}</span>
      <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:13,fontWeight:500,color}}>{value}</span>
    </div>
  );
}

// ─── Panel shell ─────────────────────────────
function Panel({ children, style = {} }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="card-lift" style={{
      background: "rgba(255,255,255,0.026)",
      border: "1px solid rgba(255,255,255,0.07)",
      borderRadius: 18, padding: "20px 22px",
      ...style
    }}>
      {children}
    </div>
  );
}

// ─── Section title ────────────────────────────
function STitle({ children, color = P.faint }: { children: React.ReactNode; color?: string }) {
  return (
    <p style={{
      fontFamily:"'IBM Plex Mono',monospace",
      fontSize:10, fontWeight:500, letterSpacing:"0.14em",
      textTransform:"uppercase", color, marginBottom:14
    }}>
      {children}
    </p>
  );
}

// ─── Sentiment badge ─────────────────────────
function Badge({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={{
      display:"flex",flexDirection:"column",gap:3,
      padding:"10px 16px", borderRadius:12,
      background:`${color}0d`, border:`1px solid ${color}25`
    }}>
      <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:9,color:P.faint,letterSpacing:"0.12em",textTransform:"uppercase"}}>
        {label}
      </span>
      <span style={{fontFamily:"'Syne',sans-serif",fontSize:14,fontWeight:700,color}}>{value}</span>
    </div>
  );
}

// ─── Agent card ───────────────────────────────
function Agent({ num, name, text, color }: { num: string; name: string; text: string; color: string }) {
  return (
    <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{delay:Number(num)*0.08}}
      style={{
        padding:"16px 18px", borderRadius:14,
        background:`${color}07`, border:`1px solid ${color}1a`
      }}>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
        <div style={{width:6,height:6,borderRadius:"50%",background:color,boxShadow:`0 0 7px ${color}aa`,flexShrink:0}}/>
        <span style={{fontFamily:"'Syne',sans-serif",fontSize:13,fontWeight:700,color}}>
          {name}
        </span>
        <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:10,color:P.faint,marginLeft:"auto"}}>
          {num}
        </span>
      </div>
      <p style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:13,lineHeight:1.65,color:P.dim}}>
        {text}
      </p>
    </motion.div>
  );
}

// ─── Finding card ─────────────────────────────
function Finding({ n, text }: { n: number; text: string }) {
  return (
    <motion.div initial={{opacity:0,x:8}} animate={{opacity:1,x:0}} transition={{delay:n*0.1}}
      style={{
        display:"flex",gap:14,padding:"14px 16px",borderRadius:12,
        background:"rgba(240,160,80,0.05)",border:"1px solid rgba(240,160,80,0.12)"
      }}>
      <span style={{
        fontFamily:"'Syne',sans-serif",fontSize:18,fontWeight:800,
        color:`${P.amber}50`,lineHeight:1,paddingTop:2,minWidth:24
      }}>
        {n}
      </span>
      <p style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:14,lineHeight:1.65,color:P.dim}}>
        {text}
      </p>
    </motion.div>
  );
}

// ─── Ticker tape ─────────────────────────────
const TAPE = [
  {t:"SPY",v:"+0.43%",up:true},{t:"BTC",v:"+1.2%",up:true},{t:"GLD",v:"-0.3%",up:false},
  {t:"NVDA",v:"+2.1%",up:true},{t:"TSLA",v:"-0.8%",up:false},{t:"VIX",v:"16.4",up:null},
  {t:"DXY",v:"99.3",up:null},{t:"TNX",v:"4.56%",up:null},{t:"AAPL",v:"+0.6%",up:true},
];

function TickerTape() {
  const items = [...TAPE,...TAPE,...TAPE];
  return (
    <div className="ticker-wrap" style={{background:"rgba(255,255,255,0.015)",borderBottom:"1px solid rgba(255,255,255,0.05)",padding:"7px 0"}}>
      <div className="ticker-inner" style={{gap:0}}>
        {items.map((d,i)=>(
          <span key={i} style={{display:"inline-flex",alignItems:"center",gap:6,padding:"0 28px",fontFamily:"'IBM Plex Mono',monospace",fontSize:11}}>
            <span style={{color:"rgba(255,255,255,0.3)"}}>{d.t}</span>
            <span style={{color: d.up===null ? P.faint : d.up ? P.green : P.red}}>{d.v}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── API fetch ────────────────────────────────
type TickerSuggestion = {
  symbol: string;
  name?: string;
};
type TickerAttempt = {
  stage: string;
  ok: boolean;
  detail?: string;
};
type AnalysisUiError = {
  title: string;
  details?: string;
  status?: number;
  tried?: TickerAttempt[];
  suggestions?: TickerSuggestion[];
};
type AnalyzeApiResponse = Partial<AnalysisResult> & {
  error?: string;
  details?: string;
  tried?: unknown;
  suggestions?: unknown;
};
class AnalysisRequestError extends Error {
  readonly info: AnalysisUiError;
  constructor(info: AnalysisUiError) {
    super(info.title);
    this.name = 'AnalysisRequestError';
    this.info = info;
  }
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function toAnalysisUiError(error: unknown): AnalysisUiError {
  if (error instanceof AnalysisRequestError) return error.info;
  return { title: 'Analysis failed', details: errorText(error) };
}
function normalizeSuggestions(value: unknown): TickerSuggestion[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const entry = item as { symbol?: unknown; name?: unknown };
    if (typeof entry.symbol !== 'string' || !entry.symbol.trim()) return [];
    const suggestion: TickerSuggestion = { symbol: entry.symbol.trim().toUpperCase() };
    if (typeof entry.name === 'string') suggestion.name = entry.name;
    return [suggestion];
  }).slice(0, 3);
  return items.length ? items : undefined;
}
function normalizeTried(value: unknown): TickerAttempt[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const entry = item as { stage?: unknown; ok?: unknown; detail?: unknown };
    if (typeof entry.stage !== 'string' || !entry.stage.trim()) return [];
    const attempt: TickerAttempt = { stage: entry.stage, ok: entry.ok === true };
    if (typeof entry.detail === 'string') attempt.detail = entry.detail;
    return [attempt];
  });
  return items.length ? items : undefined;
}
function buildRequestError(raw: AnalyzeApiResponse | null, status: number): AnalysisRequestError {
  const title = typeof raw?.error === 'string' && raw.error.trim()
    ? raw.error.trim()
    : 'Request failed (' + status + ')';
  const details = typeof raw?.details === 'string' && raw.details.trim()
    ? raw.details.trim()
    : undefined;
  return new AnalysisRequestError({
    title,
    details,
    status,
    tried: normalizeTried(raw?.tried),
    suggestions: normalizeSuggestions(raw?.suggestions),
  });
}
async function fetchAnalysis(query: string): Promise<AnalysisResult> {
  const res = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  let raw: AnalyzeApiResponse | null = null;
  try {
    raw = (await res.json()) as AnalyzeApiResponse;
  } catch (error) {
    console.error('[page] stage failed', {
      stage: 'api.parseResponse',
      query,
      error: errorText(error),
    });
  }
  if (!res.ok) throw buildRequestError(raw, res.status);
  if (!raw) throw new AnalysisRequestError({ title: 'Invalid response from server' });
  if (raw.error) throw buildRequestError(raw, res.status);
  return {
    ticker: raw.ticker || raw.resolved_ticker || 'N/A',
    live_price: raw.live_price ?? 0,
    sentiment_score: raw.sentiment_score ?? 50,
    key_findings: raw.key_findings || [],
    unbiased_check: raw.unbiased_check || '',
    macro_context: raw.macro_context || '',
    agent_logs: raw.agent_logs || { sentiment: '', auditor: '', risk: '' },
    resolved_ticker: raw.resolved_ticker || '',
    received_query: raw.received_query || query,
    macro_telemetry: raw.macro_telemetry || {
      us_10y_yield:0,vix_close:0,dxy:0,dxy_regime:'UNKNOWN',
      put_call_ratio:1,options_regime:'NEUTRAL',
      liquidity_regime:'UNKNOWN',volatility_regime:'UNKNOWN'
    },
    indicators: raw.indicators || {
      rsi:50,macd_status:'NEUTRAL',bollinger_zone:'NEUTRAL',
      average_true_range:0,volatility_profile:'UNKNOWN',volume_conviction:'UNKNOWN'
    },
    ml_telemetry: raw.ml_telemetry || {
      feature_importance_ranking:[],
      lexicon_sentiment_score:0,
      prob_up:null,
      anomaly_flag:false
    },
  };
}

// ─── Main ─────────────────────────────────────
export default function Home() {
  const [view, setView] = useState<"search"|"loading"|"dashboard"|"portfolio"|"sector"|"performance"|"agent">("search");
  const [query, setQuery] = useState("");
  const [step, setStep] = useState(0);
  const [data, setData] = useState<AnalysisResult|null>(null);
  const [portfolio, setPortfolio] = useState<AnalysisResult[]>([]);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [analysisError, setAnalysisError] = useState<AnalysisUiError | null>(null);
  
  const delay = (ms: number) => new Promise(r=>setTimeout(r,ms));

  const runAnalysis = async (q: string) => {
    if (!q.trim()) return;
    setAnalysisError(null); setQuery(q); setView('loading'); setStep(0);
    const p = fetchAnalysis(q);
    try {
      await delay(850); setStep(1);
      await delay(900); setStep(2);
      const [r] = await Promise.all([p, delay(500)]);
      setData(r); setView("dashboard");
    } catch (error) {
      console.error('[page] stage failed', { stage: 'analyze', query: q, error: errorText(error) });
      setAnalysisError(toAnalysisUiError(error));
      setView('search');
    }
  };

  const addToPortfolio = useCallback(async (q: string) => {
    const k = q.toUpperCase();
    setBusy(b=>new Set(b).add(k));
    try {
      const r = await fetchAnalysis(q);
      setPortfolio(p=>[...p.filter(x=>x.ticker!==r.ticker),r]);
    } catch (error) {
      console.error('[page] stage failed', { stage: 'portfolio.add', query: q, error: errorText(error) });
      setAnalysisError(toAnalysisUiError(error));
    }
    finally { setBusy(b=>{const n=new Set(b);n.delete(k);return n;}); }
  },[]);

  const refreshTicker = useCallback(async (ticker: string) => {
    setBusy(b=>new Set(b).add(ticker));
    try {
      const r = await fetchAnalysis(ticker);
      setPortfolio(p=>p.map(x=>x.ticker===ticker?r:x));
    } catch (error) {
      console.error('[page] stage failed', { stage: 'portfolio.refresh', query: ticker, error: errorText(error) });
      setAnalysisError(toAnalysisUiError(error));
    }
    finally { setBusy(b=>{const n=new Set(b);n.delete(ticker);return n;}); }
  },[]);

  const removeTicker = useCallback((t:string)=>{
    setPortfolio(p=>p.filter(x=>x.ticker!==t));
  },[]);

  const pushToPortfolio = () => {
    if (data) setPortfolio(p=>[...p.filter(x=>x.ticker!==data.ticker),data]);
    setView("portfolio");
  };

  const reset = () => { setAnalysisError(null); setView("search"); setQuery(""); setData(null); };

  const samples = ["TSLA","Gold","Nvidia","Bitcoin","Silver"];

  return (
    <main style={{minHeight:"100vh",display:"flex",flexDirection:"column"}}>

      {/* Ambient blobs */}
      <div style={{position:"fixed",inset:0,pointerEvents:"none",overflow:"hidden",zIndex:0}}>
        <div style={{position:"absolute",top:"-10%",left:"-5%",width:700,height:700,borderRadius:"50%",
          background:"radial-gradient(circle,rgba(91,141,238,0.055) 0%,transparent 65%)",filter:"blur(50px)"}}/>
        <div style={{position:"absolute",bottom:"-15%",right:"-8%",width:600,height:600,borderRadius:"50%",
          background:"radial-gradient(circle,rgba(46,196,182,0.04) 0%,transparent 65%)",filter:"blur(50px)"}}/>
      </div>

      {/* Header */}
      <header style={{
        position:"sticky",top:0,zIndex:50,
        borderBottom:"1px solid rgba(255,255,255,0.05)",
        background:"rgba(13,15,20,0.88)",backdropFilter:"blur(18px)"
      }}>
        <TickerTape/>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"14px 28px"}}>
          {/* Logo */}
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <div className="live-dot"/>
            <span style={{fontFamily:"'Syne',sans-serif",fontWeight:800,fontSize:17,letterSpacing:"-0.02em",color:P.text}}>
              AlphaQuant
            </span>
            <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:10,color:P.faint,
              background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.07)",
              padding:"2px 7px",borderRadius:5}}>
              v3
            </span>
          </div>

          {/* Nav */}
          <div style={{display:"flex",gap:8}}>
            <WatchlistBell onClick={() => setWatchlistOpen(v => !v)} />
            <button onClick={()=>setView(v=>v==="portfolio"?(data?"dashboard":"search"):"portfolio")}
              style={{
                display:"flex",alignItems:"center",gap:7,
                padding:"7px 14px",borderRadius:10,cursor:"pointer",
                fontFamily:"'Syne',sans-serif",fontWeight:700,fontSize:12,
                background: view==="portfolio" ? "rgba(91,141,238,0.12)" : "rgba(255,255,255,0.04)",
                border: `1px solid ${view==="portfolio" ? "rgba(91,141,238,0.3)" : "rgba(255,255,255,0.07)"}`,
                color: view==="portfolio" ? P.blue : P.dim,
                transition:"all 0.2s"
              }}>
              <LayoutGrid style={{width:14,height:14}}/>
              Portfolio
              {portfolio.length>0 && (
                <span style={{
                  width:18,height:18,borderRadius:"50%",
                  background:P.blue,color:"#fff",
                  fontSize:9,fontWeight:800,fontFamily:"'IBM Plex Mono',monospace",
                  display:"flex",alignItems:"center",justifyContent:"center"
                }}>{portfolio.length}</span>
              )}
            </button>
            <button
  onClick={() => setView(v => v === "sector" ? (data ? "dashboard" : "search") : "sector")}
  style={{
    display: "flex", alignItems: "center", gap: 7,
    padding: "7px 14px", borderRadius: 10, cursor: "pointer",
    fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 12,
    background: view === "sector" ? "rgba(46,196,182,0.12)" : "rgba(255,255,255,0.04)",
    border: `1px solid ${view === "sector" ? "rgba(46,196,182,0.3)" : "rgba(255,255,255,0.07)"}`,
    color: view === "sector" ? P.teal : P.dim,
    transition: "all 0.2s"
  }}>
  <BarChart3 style={{ width: 14, height: 14 }} />
  Sectors
</button>
            <button
  onClick={() => setView(v => v === "agent" ? (data ? "dashboard" : "search") : "agent")}
  style={{
    display: "flex", alignItems: "center", gap: 7,
    padding: "7px 14px", borderRadius: 10, cursor: "pointer",
    fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 12,
    background: view === "agent" ? "rgba(62,207,142,0.12)" : "rgba(255,255,255,0.04)",
    border: `1px solid ${view === "agent" ? "rgba(62,207,142,0.3)" : "rgba(255,255,255,0.07)"}`,
    color: view === "agent" ? P.green : P.dim,
    transition: "all 0.2s"
  }}>
  <Bot style={{ width: 14, height: 14 }} />
  Ask the Agent
</button>
            <button
  onClick={() => setView(v => v === "performance" ? (data ? "dashboard" : "search") : "performance")}
  style={{
    display: "flex", alignItems: "center", gap: 7,
    padding: "7px 14px", borderRadius: 10, cursor: "pointer",
    fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 12,
    background: view === "performance" ? "rgba(240,160,80,0.12)" : "rgba(255,255,255,0.04)",
    border: `1px solid ${view === "performance" ? "rgba(240,160,80,0.3)" : "rgba(255,255,255,0.07)"}`,
    color: view === "performance" ? P.amber : P.dim,
    transition: "all 0.2s"
  }}>
  <Activity style={{ width: 14, height: 14 }} />
  Performance
</button>
            {(view==="dashboard"||view==="portfolio") && (
              <button onClick={reset} style={{
                padding:"7px 14px",borderRadius:10,cursor:"pointer",
                fontFamily:"'Syne',sans-serif",fontWeight:600,fontSize:12,
                background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.07)",
                color:P.faint,transition:"all 0.2s"
              }}>
                ← New
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Content */}
      <div style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",
        justifyContent:"center",padding:"32px 24px",position:"relative",zIndex:1}}>
        <AnimatePresence mode="wait">

          {/* ── SEARCH ── */}
          {view==="search" && (
            <motion.div key="search"
              initial={{opacity:0,y:20}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-12}}
              style={{width:"100%",maxWidth:580,textAlign:"center"}}>

              <div className="fade-up" style={{marginBottom:12}}>
                <span style={{
                  display:"inline-flex",alignItems:"center",gap:8,
                  padding:"6px 14px",borderRadius:20,
                  background:"rgba(62,207,142,0.08)",border:"1px solid rgba(62,207,142,0.18)",
                  fontFamily:"'IBM Plex Mono',monospace",fontSize:11,color:P.green,letterSpacing:"0.08em"
                }}>
                  <span className="live-dot" style={{width:6,height:6}}/>
                  ML Pipeline Active
                </span>
              </div>

              <h1 className="fade-up delay-1" style={{
                fontFamily:"'Syne',sans-serif",fontWeight:800,
                fontSize:"clamp(2.4rem,5vw,3.6rem)",
                lineHeight:1.06,letterSpacing:"-0.03em",
                color:P.text,marginBottom:16
              }}>
                What&apos;s really
                <br/>
                <span style={{color:P.faint}}>happening with</span>
                <br/>
                <span style={{
                  background:`linear-gradient(120deg,${P.blue},${P.teal})`,
                  WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent"
                }}>
                  your money?
                </span>
              </h1>

              <p className="fade-up delay-2" style={{
                fontFamily:"'Instrument Sans',sans-serif",fontSize:15,
                color:P.faint,lineHeight:1.7,maxWidth:430,margin:"0 auto 32px"
              }}>
                Ask about any stock, commodity, or crypto. Our analysis engine reads the news,
                studies price patterns, and flags unusual activity — then explains what it means.
              </p>

              <form className="fade-up delay-3" onSubmit={e=>{e.preventDefault();runAnalysis(query);}}>
                <div style={{
                  display:"flex",alignItems:"center",gap:0,
                  background:"rgba(255,255,255,0.04)",
                  border:"1px solid rgba(255,255,255,0.09)",
                  borderRadius:16,padding:"6px 6px 6px 18px",
                  transition:"border-color 0.2s",marginBottom:16
                }}
                  onFocus={e=>(e.currentTarget.style.borderColor="rgba(91,141,238,0.35)")}
                  onBlur={e=>(e.currentTarget.style.borderColor="rgba(255,255,255,0.09)")}>
                  <Search style={{width:16,height:16,color:P.faint,flexShrink:0,marginRight:10}}/>
                  <input
                    type="text" placeholder="e.g. Is silver safe to buy right now?"
                    value={query} onChange={e=>setQuery(e.target.value)}
                    style={{
                      flex:1,background:"none",border:"none",outline:"none",
                      fontFamily:"'Instrument Sans',sans-serif",fontSize:15,
                      color:P.text,caretColor:P.blue
                    }}
                  />
                  <button type="submit" style={{
                    background:`linear-gradient(130deg,${P.blue},${P.teal})`,
                    border:"none",borderRadius:11,padding:"10px 22px",
                    fontFamily:"'Syne',sans-serif",fontWeight:700,fontSize:13,
                    color:"#fff",cursor:"pointer",flexShrink:0,
                    boxShadow:"0 4px 20px rgba(91,141,238,0.3)"
                  }}>
                    Analyze →
                  </button>
                </div>
              </form>

              <div style={{display:"flex",flexWrap:"wrap",justifyContent:"center",gap:8}}>
                <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:11,color:P.faint,
                  alignSelf:"center",marginRight:4}}>Try:</span>
                {samples.map(s=>(
                  <button key={s} onClick={()=>runAnalysis(s)} style={{
                    fontFamily:"'Instrument Sans',sans-serif",fontSize:13,fontWeight:500,
                    padding:"6px 14px",borderRadius:20,cursor:"pointer",
                    background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",
                    color:P.dim,transition:"all 0.18s"
                  }}
                  onMouseEnter={e=>{e.currentTarget.style.color=P.blue;e.currentTarget.style.borderColor="rgba(91,141,238,0.3)"}}
                  onMouseLeave={e=>{e.currentTarget.style.color=P.dim;e.currentTarget.style.borderColor="rgba(255,255,255,0.08)"}}>
                    {s}
                  </button>
                ))}
              </div>

              {portfolio.length>0 && (
                <button onClick={()=>setView("portfolio")} style={{
                  marginTop:28,display:"inline-block",
                  fontFamily:"'IBM Plex Mono',monospace",fontSize:11,
                  color:P.blue,opacity:0.65,cursor:"pointer",
                  background:"none",border:"none",textDecoration:"underline",textUnderlineOffset:4
                }}>
                  Resume portfolio ({portfolio.length} assets) →
                </button>
              )}
            </motion.div>
          )}

          {/* ── LOADING ── */}
          {view==="loading" && (
            <motion.div key="loading"
              initial={{opacity:0,scale:0.97}} animate={{opacity:1,scale:1}} exit={{opacity:0}}
              style={{width:"100%",maxWidth:440}}>
              <Panel>
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",
                  marginBottom:22,paddingBottom:18,borderBottom:"1px solid rgba(255,255,255,0.06)"}}>
                  <div>
                    <p style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:10,color:P.blue,
                      letterSpacing:"0.14em",marginBottom:5}}>ANALYZING</p>
                    <p style={{fontFamily:"'Syne',sans-serif",fontWeight:700,fontSize:16,color:P.text}}>
                      &quot;{query}&quot;
                    </p>
                  </div>
                  <Loader2 className="spin" style={{width:20,height:20,color:P.blue}}/>
                </div>

                {[
                  {s:0, label:"Identifying asset and fetching news headlines"},
                  {s:1, label:"Running indicators, news sentiment, and anomaly detection"},
                  {s:2, label:"Composing the analysis report"},
                ].map(({s,label})=>(
                  <div key={s} style={{display:"flex",alignItems:"flex-start",gap:12,marginBottom:14,
                    opacity:step>=s?1:0.2,transition:"opacity 0.4s"}}>
                    {step>s
                      ? <CheckCircle2 style={{width:16,height:16,color:P.green,flexShrink:0,marginTop:1}}/>
                      : step===s
                        ? <Loader2 className="spin" style={{width:16,height:16,color:P.blue,flexShrink:0,marginTop:1}}/>
                        : <Circle style={{width:16,height:16,color:"rgba(255,255,255,0.08)",flexShrink:0,marginTop:1}}/>}
                    <span style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:14,
                      color:step>=s?P.dim:"rgba(255,255,255,0.15)",lineHeight:1.5}}>
                      {label}
                    </span>
                  </div>
                ))}
              </Panel>
            </motion.div>
          )}

          {/* ── DASHBOARD ── */}
          {view==="dashboard" && data && (()=>{
            const d = data;
            const score = d.sentiment_score;
            const sc = scoreColor(score);
            const sentiment = getSentiment(score);
            const risk = getRisk(score);
            const riskC = risk==="High" ? P.red : risk==="Medium" ? P.amber : P.green;
            const mac = d.macro_telemetry;
            const ind = d.indicators;
            const ml = d.ml_telemetry;

            // News sentiment label (plain language, no jargon)
            const newsLabel = ml.lexicon_sentiment_score > 0.25 ? "Very Positive"
              : ml.lexicon_sentiment_score > 0.1 ? "Slightly Positive"
              : ml.lexicon_sentiment_score < -0.25 ? "Very Negative"
              : ml.lexicon_sentiment_score < -0.1 ? "Slightly Negative"
              : "Neutral";

            return (
              <motion.div key="dashboard"
                initial={{opacity:0,y:12}} animate={{opacity:1,y:0}}
                style={{width:"100%"}}>

                {/* Hero strip */}
                <motion.div initial={{opacity:0,y:-8}} animate={{opacity:1,y:0}}
                  style={{
                    display:"flex",flexWrap:"wrap",alignItems:"center",gap:20,
                    background:"rgba(255,255,255,0.025)",
                    border:"1px solid rgba(255,255,255,0.07)",
                    borderRadius:20,padding:"20px 24px",marginBottom:20
                  }}>
                  {/* Ticker + price */}
                  <div>
                    <div style={{fontFamily:"'Syne',sans-serif",fontWeight:900,fontSize:32,
                      letterSpacing:"-0.03em",color:P.text,lineHeight:1}}>
                      {d.ticker}
                    </div>
                    <div style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:18,
                      color:P.dim,marginTop:2}}>
                      ${d.live_price.toFixed(2)}
                    </div>
                  </div>

                  <div style={{width:1,height:44,background:"rgba(255,255,255,0.07)"}}/>

                  {/* Badges */}
                  <div style={{display:"flex",flexWrap:"wrap",gap:10}}>
                    <Badge label="Outlook" value={sentiment} color={sc}/>
                    <Badge label="Risk Level" value={risk} color={riskC}/>
                    <Badge label="Market Regime" value={mac.liquidity_regime==="RESTRICTIVE_LIQUIDITY"?"Restrictive":"Accommodative"}
                      color={mac.liquidity_regime==="RESTRICTIVE_LIQUIDITY"?P.amber:P.green}/>
                    <Badge label="Market Mood" value={mac.volatility_regime==="RISK_OFF"?"Risk Off":"Risk On"}
                      color={mac.volatility_regime==="RISK_OFF"?P.red:P.green}/>
                    {ml.anomaly_flag && <Badge label="Alert" value="Unusual Activity" color={P.red}/>}
                  </div>

                  <button onClick={pushToPortfolio}
                    style={{
                      marginLeft:"auto",display:"flex",alignItems:"center",gap:8,
                      padding:"9px 18px",borderRadius:12,cursor:"pointer",
                      fontFamily:"'Syne',sans-serif",fontWeight:700,fontSize:13,
                      background:"rgba(91,141,238,0.1)",border:"1px solid rgba(91,141,238,0.25)",
                      color:P.blue,transition:"all 0.2s"
                    }}>
                    <LayoutGrid style={{width:14,height:14}}/>
                    Add to Portfolio
                  </button>
                </motion.div>

                {/* 3-col grid */}
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(300px,1fr))",gap:16}}>

                  {/* COL 1 — Score + Indicators + Macro */}
                  <div style={{display:"flex",flexDirection:"column",gap:16}}>

                    {/* Score */}
                    <Panel>
                      <STitle>Overall Score</STitle>
                      <div style={{display:"flex",alignItems:"center",gap:20}}>
                        <ScoreRing score={score}/>
                        <div style={{flex:1}}>
                          <Spark score={score}/>
                          <p style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:10,
                            color:P.faint,marginTop:6}}>
                            Recent trend
                          </p>
                          <p style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:13,
                            color:P.dim,marginTop:6,lineHeight:1.5}}>
                            {score>=62?"More signals pointing up than down."
                              :score<=38?"Most signals pointing to weakness."
                              :"Mixed signals — no clear direction yet."}
                          </p>
                        </div>
                      </div>
                      {/* Score history chart — expands on click */}
                      <div style={{marginTop:14,paddingTop:14,borderTop:"1px solid rgba(255,255,255,0.05)"}}>
                        <MiniScoreChart ticker={d.ticker} currentScore={score} />
                      </div>
                    </Panel>

                    {/* Technicals — plain language labels */}
                    <Panel>
                      <STitle>Price Indicators</STitle>
                      <Row label="Momentum (RSI)" value={
                        ind.rsi>=70?"Overbought "+ind.rsi.toFixed(0)
                        :ind.rsi<=30?"Oversold "+ind.rsi.toFixed(0)
                        :"Neutral "+ind.rsi.toFixed(0)
                      } color={rsiColor(ind.rsi)}/>
                      <Row label="Trend Direction" value={
                        ind.macd_status==="BULLISH"?"Trending Up"
                        :ind.macd_status==="BEARISH"?"Trending Down"
                        :"No Clear Trend"
                      } color={macdColor(ind.macd_status)}/>
                      <Row label="Price Bands" value={
                        ind.bollinger_zone==="OVERBOUGHT"?"At Upper Band"
                        :ind.bollinger_zone==="OVERSOLD"?"At Lower Band"
                        :"Within Normal Range"
                      } color={bbColor(ind.bollinger_zone)}/>
                      <Row label="Daily Range" value={`±${ind.average_true_range.toFixed(2)}`}/>
                      <Row label="Volatility" value={
                        ind.volatility_profile==="HIGH_VOLATILITY"?"High — Use Caution"
                        :"Low — Relatively Calm"
                      } color={volColor(ind.volatility_profile)}/>
                      <Row label="Trading Volume" value={
                        ind.volume_conviction==="HIGH_CONVICTION"?"Above Average"
                        :"Below Average"
                      } color={convColor(ind.volume_conviction)}/>
                    </Panel>

                    {/* Macro */}
                    <Panel>
                      <STitle>Market Context</STitle>
                      <Row label="US 10Y Bond Yield" value={`${mac.us_10y_yield}%`}
                        color={mac.us_10y_yield>4.2?P.amber:P.green}/>
                      <Row label="Fear Index (VIX)" value={`${mac.vix_close.toFixed(1)} — ${mac.vix_close>20?"Elevated Fear":"Calm"}`}
                        color={mac.vix_close>20?P.red:P.green}/>
                      <Row label="US Dollar Strength" value={`${mac.dxy.toFixed(1)} — ${mac.dxy_regime==="STRONG_DOLLAR"?"Strong":"Weak"}`}
                        color={mac.dxy_regime==="STRONG_DOLLAR"?P.amber:P.green}/>
                      <Row label="Options Sentiment" value={`${mac.put_call_ratio.toFixed(2)} — ${
                        mac.options_regime==="BEARISH_HEDGING"?"Hedging Activity"
                        :mac.options_regime==="BULLISH_COMPLACENCY"?"Complacency"
                        :"Balanced"}`}
                        color={mac.options_regime==="BEARISH_HEDGING"?P.red:P.green}/>
                    </Panel>
                  </div>

                  {/* COL 2 — Signal summary + Agents */}
                  <div style={{display:"flex",flexDirection:"column",gap:16}}>

                    {/* Signal summary — plain language, no model names */}
                    <Panel>
                      <STitle>Signal Summary</STitle>
                      <div style={{display:"flex",flexDirection:"column",gap:12}}>

                        {/* News sentiment */}
                        <div style={{padding:"14px 16px",borderRadius:12,
                          background:"rgba(255,255,255,0.03)",border:"1px solid rgba(255,255,255,0.06)"}}>
                          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                            <span style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:13,color:P.dim}}>
                              News Sentiment
                            </span>
                            <span style={{fontFamily:"'Syne',sans-serif",fontWeight:700,fontSize:13,
                              color:finColor(ml.lexicon_sentiment_score)}}>
                              {newsLabel}
                            </span>
                          </div>
                          {/* Visual bar */}
                          <div style={{height:4,background:"rgba(255,255,255,0.05)",borderRadius:2,overflow:"hidden"}}>
                            <motion.div initial={{width:0}}
                              animate={{width:`${((ml.lexicon_sentiment_score+1)/2)*100}%`}}
                              transition={{duration:1}}
                              style={{height:"100%",borderRadius:2,
                                background:finColor(ml.lexicon_sentiment_score)}}/>
                          </div>
                        </div>

                        {/* Unusual activity */}
                        <div style={{padding:"14px 16px",borderRadius:12,
                          background: ml.anomaly_flag?"rgba(240,82,79,0.06)":"rgba(255,255,255,0.03)",
                          border:`1px solid ${ml.anomaly_flag?"rgba(240,82,79,0.2)":"rgba(255,255,255,0.06)"}`}}>
                          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                            <span style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:13,color:P.dim}}>
                              Unusual Activity
                            </span>
                            <span style={{fontFamily:"'Syne',sans-serif",fontWeight:700,fontSize:13,
                              color:ml.anomaly_flag?P.red:P.green}}>
                              {ml.anomaly_flag?"Detected ⚠":"None Detected"}
                            </span>
                          </div>
                          {ml.anomaly_flag && (
                            <p style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:12,
                              color:"rgba(240,82,79,0.65)",marginTop:6,lineHeight:1.5}}>
                              Volume or price movement is outside the normal pattern. Proceed with extra caution.
                            </p>
                          )}
                        </div>

                        {/* What's driving it — feature importance in plain words */}
                        {ml.feature_importance_ranking.length>0 && (
                          <div style={{padding:"14px 16px",borderRadius:12,
                            background:"rgba(255,255,255,0.03)",border:"1px solid rgba(255,255,255,0.06)"}}>
                            <p style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:13,
                              color:P.dim,marginBottom:10}}>
                              What&apos;s driving the score most:
                            </p>
                            <div style={{display:"flex",flexDirection:"column",gap:7}}>
                              {ml.feature_importance_ranking.slice(0,4).map((f,i)=>{
                                const labels: Record<string,string> = {
                                  RSI:"Price Momentum",MACD:"Trend Direction",
                                  BOLLINGER:"Band Position",BB_WIDTH:"Volatility Width",
                                  ATR:"Daily Range Size",VOLUME:"Trade Volume",
                                  VOLATILITY:"Price Volatility",LEXICON_SENTIMENT:"News Sentiment",
                                  VIX:"Market Fear"
                                };
                                const barW = [100,75,55,38][i];
                                const barC = [P.blue,P.teal,"rgba(91,141,238,0.5)","rgba(46,196,182,0.4)"][i];
                                return (
                                  <div key={f} style={{display:"flex",alignItems:"center",gap:10}}>
                                    <span style={{fontFamily:"'IBM Plex Mono',monospace",
                                      fontSize:10,color:P.faint,width:14,textAlign:"right"}}>
                                      {i+1}
                                    </span>
                                    <span style={{fontFamily:"'Instrument Sans',sans-serif",
                                      fontSize:13,color:P.dim,width:130,flexShrink:0}}>
                                      {labels[f]||f}
                                    </span>
                                    <div style={{flex:1,height:3,background:"rgba(255,255,255,0.04)",borderRadius:2,overflow:"hidden"}}>
                                      <motion.div initial={{width:0}} animate={{width:`${barW}%`}}
                                        transition={{duration:0.8,delay:i*0.1}}
                                        style={{height:"100%",borderRadius:2,background:barC}}/>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </Panel>

                    {/* Agent logs */}
                    <div style={{display:"flex",flexDirection:"column",gap:12}}>
                      <STitle>Analysis Team</STitle>
                      <Agent num="01" name="News & Sentiment" text={d.agent_logs.sentiment} color={P.blue}/>
                      <Agent num="02" name="Price & Trend" text={d.agent_logs.auditor} color={P.teal}/>
                      <Agent num="03" name="Risk Assessment" text={d.agent_logs.risk} color={P.red}/>
                    </div>
                  </div>

                  {/* COL 3 — Findings + Reality check + Macro narrative */}
                  <div style={{display:"flex",flexDirection:"column",gap:16}}>

                    <Panel>
                      <STitle color={`${P.amber}90`}>Key Takeaways</STitle>
                      <div style={{display:"flex",flexDirection:"column",gap:10}}>
                        {d.key_findings.map((f,i)=>(
                          <Finding key={i} n={i+1} text={f}/>
                        ))}
                      </div>
                    </Panel>

                    {d.unbiased_check && (
                      <Panel style={{borderColor:"rgba(62,207,142,0.12)"}}>
                        <STitle color={`${P.green}80`}>Reality Check</STitle>
                        <p style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:14,
                          lineHeight:1.7,color:P.dim}}>
                          {d.unbiased_check}
                        </p>
                      </Panel>
                    )}

                    {d.macro_context && (
                      <Panel>
                        <STitle>Macro Picture</STitle>
                        <p style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:14,
                          lineHeight:1.7,color:P.dim}}>
                          {d.macro_context}
                        </p>
                      </Panel>
                    )}

                    {ml.anomaly_flag && (
                      <motion.div initial={{opacity:0,scale:0.97}} animate={{opacity:1,scale:1}}
                        style={{
                          padding:"16px 18px",borderRadius:16,
                          background:"rgba(240,82,79,0.07)",border:"1px solid rgba(240,82,79,0.22)",
                          display:"flex",gap:14
                        }}>
                        <AlertTriangle style={{width:18,height:18,color:P.red,flexShrink:0,marginTop:1}}/>
                        <div>
                          <p style={{fontFamily:"'Syne',sans-serif",fontWeight:700,
                            fontSize:13,color:P.red,marginBottom:6}}>
                            Unusual Activity Alert
                          </p>
                          <p style={{fontFamily:"'Instrument Sans',sans-serif",
                            fontSize:13,lineHeight:1.65,color:"rgba(240,82,79,0.65)"}}>
                            Today&apos;s price and volume movement falls outside the normal historical range.
                            This doesn&apos;t mean sell — but do double-check your position sizing.
                          </p>
                        </div>
                      </motion.div>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })()}

          {/* ── PORTFOLIO ── */}
          {view==="portfolio" && (
            <motion.div key="portfolio" initial={{opacity:0}} animate={{opacity:1}} style={{width:"100%"}}>
              {portfolio.length===0 ? (
                <div style={{textAlign:"center",padding:"5rem 0"}}>
                  <LayoutGrid style={{width:40,height:40,color:"rgba(255,255,255,0.07)",margin:"0 auto 16px"}}/>
                  <p style={{fontFamily:"'Syne',sans-serif",fontWeight:700,fontSize:18,
                    color:P.faint,marginBottom:8}}>
                    Your portfolio is empty
                  </p>
                  <p style={{fontFamily:"'Instrument Sans',sans-serif",fontSize:14,
                    color:P.faint,marginBottom:28,opacity:0.7}}>
                    Add tickers below, or run an analysis first
                  </p>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:10,marginBottom:16}}>
                    <input type="text" placeholder="Ticker or question..."
                      style={{
                        background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.09)",
                        borderRadius:12,padding:"10px 16px",
                        fontFamily:"'Instrument Sans',sans-serif",fontSize:14,
                        color:P.text,outline:"none",width:260
                      }}
                      onKeyDown={e=>{if(e.key==="Enter"){addToPortfolio((e.target as HTMLInputElement).value);(e.target as HTMLInputElement).value="";}}}
                    />
                    <button onClick={e=>{const i=e.currentTarget.previousElementSibling as HTMLInputElement;if(i.value.trim()){addToPortfolio(i.value.trim());i.value="";}}}
                      style={{
                        background:`linear-gradient(130deg,${P.blue},${P.teal})`,
                        border:"none",borderRadius:12,padding:"10px 20px",
                        fontFamily:"'Syne',sans-serif",fontWeight:700,fontSize:13,
                        color:"#fff",cursor:"pointer"
                      }}>
                      + Add
                    </button>
                  </div>
                  <div style={{display:"flex",flexWrap:"wrap",justifyContent:"center",gap:8}}>
                    {["AAPL","NVDA","TSLA","BTC-USD","GC=F","SPY"].map(s=>(
                      <button key={s} onClick={()=>addToPortfolio(s)} style={{
                        fontFamily:"'Instrument Sans',sans-serif",fontSize:13,
                        padding:"6px 14px",borderRadius:20,cursor:"pointer",
                        background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",
                        color:P.dim
                      }}>{s}</button>
                    ))}
                  </div>
                </div>
              ) : (
                <PortfolioView
                  results={portfolio}
                  onRemove={removeTicker}
                  onRefresh={refreshTicker}
                  loadingTickers={busy}
                  onAddTicker={addToPortfolio}
                />
              )}
            </motion.div>
          )}


          {view==="performance" && (
            <motion.div key="performance" initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-12}} style={{width:"100%"}}>
              <PerformanceView />
            </motion.div>
          )}
          {view==="agent" && (
            <motion.div key="agent" initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-12}} style={{width:"100%"}}>
              <AgentChat />
            </motion.div>
          )}
        </AnimatePresence>
      </div>


      {/* Footer */}
      <footer style={{
        borderTop:"1px solid rgba(255,255,255,0.04)",
        padding:"12px 28px",
        display:"flex",alignItems:"center",justifyContent:"space-between"
      }}>
        <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:10,color:P.faint}}>
          AlphaQuant · Not financial advice
        </span>
        <span style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:10,color:"rgba(255,255,255,0.1)"}}>
          Live ML pipeline
        </span>
      </footer>
      <AnimatePresence>
        {analysisError && (
          <motion.div
            key='analysis-error'
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            style={{
              position: 'fixed', inset: 0, zIndex: 120,
              background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: '24px'
            }}
            onClick={() => setAnalysisError(null)}
          >
            <motion.div
              role='alertdialog'
              aria-modal='true'
              aria-labelledby='analysis-error-title'
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8 }}
              onClick={(event) => event.stopPropagation()}
              style={{
                width: '100%', maxWidth: 460, borderRadius: 18,
                background: '#11141d', border: '1px solid rgba(240,80,79,0.28)',
                boxShadow: '0 24px 70px rgba(0,0,0,0.45)', padding: 22
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <AlertTriangle style={{ width: 18, height: 18, color: P.red, flexShrink: 0 }} />
                <h2 id='analysis-error-title' style={{ fontFamily: 'Syne, sans-serif', fontSize: 17, fontWeight: 700, color: P.text, margin: 0, flex: 1 }}>
                  {analysisError.title}
                </h2>
                <button type='button' aria-label='Close error' onClick={() => setAnalysisError(null)} style={{ background: 'none', border: 'none', color: P.faint, cursor: 'pointer', padding: 2 }}>
                  <X style={{ width: 17, height: 17 }} />
                </button>
              </div>
              {analysisError.details && (
                <p style={{ fontFamily: 'Instrument Sans, sans-serif', fontSize: 14, lineHeight: 1.6, color: P.dim, margin: '0 0 16px' }}>
                  {analysisError.details}
                </p>
              )}
              {analysisError.suggestions && analysisError.suggestions.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <p style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 10, letterSpacing: '0.1em', color: P.faint, marginBottom: 8 }}>
                    DID YOU MEAN
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {analysisError.suggestions.map((suggestion) => (
                      <button key={suggestion.symbol} type='button' onClick={() => { setAnalysisError(null); runAnalysis(suggestion.symbol); }} style={{ display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', padding: '9px 12px', borderRadius: 10, cursor: 'pointer', background: 'rgba(91,141,238,0.08)', border: '1px solid rgba(91,141,238,0.2)', color: P.text }}>
                        <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 12, color: P.blue }}>
                          {suggestion.symbol}
                        </span>
                        {suggestion.name && (
                          <span style={{ fontFamily: 'Instrument Sans, sans-serif', fontSize: 13, color: P.dim }}>
                            {suggestion.name}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button type='button' onClick={() => setAnalysisError(null)} style={{ width: '100%', padding: '10px 14px', borderRadius: 10, cursor: 'pointer', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)', color: P.dim, fontFamily: 'Syne, sans-serif', fontSize: 13, fontWeight: 700 }}>
                Close
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Watchlist slide-in panel */}
<AnimatePresence>
  {watchlistOpen && (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      style={{
        position: "fixed", inset: 0, zIndex: 100,
        background: "rgba(0,0,0,0.5)", backdropFilter: "blur(4px)",
        display: "flex", justifyContent: "flex-end", alignItems: "flex-start",
        padding: "80px 20px 20px"
      }}
      onClick={e => { if (e.target === e.currentTarget) setWatchlistOpen(false); }}
    >
      <WatchlistPanel onClose={() => setWatchlistOpen(false)} />
    </motion.div>
  )}
  {view === "sector" && (
  <motion.div key="sector" initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ width: "100%" }}>
    <SectorDashboard />
  </motion.div>
)}
</AnimatePresence>
    </main>
  );
}
