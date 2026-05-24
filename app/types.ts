export interface AnalysisResult {
  ticker: string;
  live_price: number;
  sentiment_score: number;
  key_findings: string[];
  unbiased_check: string;
  macro_context: string;
  agent_logs: {
    sentiment: string;
    auditor: string;
    risk: string;
  };
  resolved_ticker: string;
  received_query: string;
  macro_telemetry: {
    us_10y_yield: number;
    vix_close: number;
    dxy: number;
    dxy_regime: string;
    put_call_ratio: number;
    options_regime: string;
    liquidity_regime: string;
    volatility_regime: string;
  };
  indicators: {
    rsi: number;
    macd_status: string;
    bollinger_zone: string;
    average_true_range: number;
    volatility_profile: string;
    volume_conviction: string;
  };
  ml_telemetry: {
    lstm_sequence_pattern: string;
    feature_importance_ranking: string[];
    finbert_sentiment_score: number;
    anomaly_flag: boolean;
  };
}