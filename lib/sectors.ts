// lib/sectors.ts
// Sector → tickers mapping
// Add/remove tickers as needed — the engine handles any Yahoo Finance symbol

export interface Sector {
  id: string;
  name: string;
  description: string;
  tickers: string[];
  color: string;
}

export const SECTORS: Sector[] = [
  {
    id: "semiconductors",
    name: "Semiconductors",
    description: "Chip makers, GPU, CPU, foundries",
    tickers: ["NVDA", "AMD", "INTC", "TSM", "QCOM", "AVGO", "MU"],
    color: "#5b8dee",
  },
  {
    id: "ai_tech",
    name: "AI & Big Tech",
    description: "Cloud, AI infrastructure, platforms",
    tickers: ["MSFT", "GOOGL", "META", "AMZN", "AAPL", "PLTR", "CRM"],
    color: "#2ec4b6",
  },
  {
    id: "ev_auto",
    name: "EV & Automotive",
    description: "Electric vehicles, batteries, legacy auto",
    tickers: ["TSLA", "RIVN", "GM", "F", "NIO", "LCID", "STLA"],
    color: "#3ecf8e",
  },
  {
    id: "energy",
    name: "Energy",
    description: "Oil, gas, renewables, utilities",
    tickers: ["XOM", "CVX", "COP", "SLB", "NEE", "ENPH", "BP"],
    color: "#f0a050",
  },
  {
    id: "financials",
    name: "Financials",
    description: "Banks, fintech, insurance",
    tickers: ["JPM", "BAC", "GS", "MS", "V", "MA", "BRK-B"],
    color: "#f0524f",
  },
  {
    id: "biotech",
    name: "Biotech & Pharma",
    description: "Drug makers, medical devices, biotech",
    tickers: ["JNJ", "PFE", "MRNA", "ABBV", "LLY", "AMGN", "GILD"],
    color: "#e879a0",
  },
  {
    id: "commodities",
    name: "Commodities",
    description: "Gold, silver, oil, copper futures",
    tickers: ["GC=F", "SI=F", "CL=F", "HG=F", "NG=F", "ZC=F"],
    color: "#f5d028",
  },
  {
    id: "crypto",
    name: "Crypto",
    description: "Major cryptocurrencies",
    tickers: ["BTC-USD", "ETH-USD", "SOL-USD", "BNB-USD", "XRP-USD"],
    color: "#a78bfa",
  },
];

// Theme queries → sector ID mapping
// Catches natural language like "how are chips doing"
export const THEME_ALIASES: Record<string, string> = {
  // Semiconductors
  "semiconductor": "semiconductors", "semiconductors": "semiconductors",
  "chips": "semiconductors", "chip": "semiconductors",
  "gpu": "semiconductors", "cpu": "semiconductors",
  "nvidia": "semiconductors", "intel": "semiconductors",

  // AI
  "ai": "ai_tech", "artificial intelligence": "ai_tech",
  "big tech": "ai_tech", "tech giants": "ai_tech",
  "cloud": "ai_tech", "faang": "ai_tech", "magnificent seven": "ai_tech",

  // EV
  "ev": "ev_auto", "electric vehicle": "ev_auto",
  "electric vehicles": "ev_auto", "tesla": "ev_auto",
  "auto": "ev_auto", "cars": "ev_auto",

  // Energy
  "energy": "energy", "oil": "energy", "gas": "energy",
  "oil and gas": "energy", "renewables": "energy",
  "solar": "energy", "crude": "energy",

  // Financials
  "banks": "financials", "banking": "financials",
  "finance": "financials", "fintech": "financials",
  "financial": "financials",

  // Biotech
  "biotech": "biotech", "pharma": "biotech",
  "healthcare": "biotech", "pharmaceutical": "biotech",
  "drugs": "biotech", "health": "biotech",

  // Commodities
  "commodities": "commodities", "commodity": "commodities",
  "gold": "commodities", "silver": "commodities",
  "metals": "commodities", "futures": "commodities",

  // Crypto
  "crypto": "crypto", "cryptocurrency": "crypto",
  "bitcoin": "crypto", "ethereum": "crypto",
  "defi": "crypto", "web3": "crypto",
};

export function detectSector(query: string): Sector | null {
  const q = query.toLowerCase();
  for (const [keyword, sectorId] of Object.entries(THEME_ALIASES)) {
    if (q.includes(keyword)) {
      return SECTORS.find(s => s.id === sectorId) || null;
    }
  }
  return null;
}