"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  Loader2,
  RotateCcw,
  Send,
  Square,
} from "lucide-react";
import { createSseParser } from "@/lib/sse";

const P = {
  green: "#3ecf8e",
  red: "#f0524f",
  blue: "#5b8dee",
  teal: "#2ec4b6",
  amber: "#f0a050",
  text: "#dde1ec",
  dim: "#8b92a8",
  faint: "#454c61",
};

const STARTERS = [
  "Is NVDA overbought right now?",
  "Compare NVDA and AMD",
  "How did the score perform historically?",
];

const MAX_MESSAGE_CHARS = 2000;
const MAX_REQUEST_MESSAGES = 12;
let idSequence = 0;

type ChatRole = "user" | "assistant";

interface ToolStep {
  id: string;
  name: string;
  label: string;
  args: Record<string, unknown>;
  status: "running" | "done" | "error";
  summary?: string;
}

interface Guardrail {
  passed: boolean;
  ungrounded: string[];
}

interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  steps: ToolStep[];
  pending: boolean;
  stopped: boolean;
  error?: string;
  guardrail?: Guardrail;
}

type AgentStreamEvent =
  | { type: "tool_call"; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; name: string; ok: boolean; summary: string }
  | { type: "token"; text: string }
  | { type: "final"; answer: string; tools_used: string[]; guardrail: Guardrail }
  | { type: "error"; message: string };

function nextId(prefix: string): string {
  idSequence += 1;
  return prefix + "-" + Date.now() + "-" + idSequence;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseAgentEvent(value: unknown): AgentStreamEvent | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;

  if (value.type === "token") {
    return typeof value.text === "string" ? { type: "token", text: value.text } : null;
  }

  if (value.type === "tool_call") {
    return typeof value.name === "string" && isRecord(value.args)
      ? { type: "tool_call", name: value.name, args: value.args }
      : null;
  }

  if (value.type === "tool_result") {
    return typeof value.name === "string" &&
      typeof value.ok === "boolean" &&
      typeof value.summary === "string"
      ? { type: "tool_result", name: value.name, ok: value.ok, summary: value.summary }
      : null;
  }

  if (value.type === "final") {
    if (
      typeof value.answer !== "string" ||
      !isRecord(value.guardrail) ||
      typeof value.guardrail.passed !== "boolean"
    ) {
      return null;
    }
    const ungrounded = Array.isArray(value.guardrail.ungrounded)
      ? value.guardrail.ungrounded.filter((item): item is string => typeof item === "string")
      : [];
    const toolsUsed = Array.isArray(value.tools_used)
      ? value.tools_used.filter((item): item is string => typeof item === "string")
      : [];
    return {
      type: "final",
      answer: value.answer,
      tools_used: toolsUsed,
      guardrail: { passed: value.guardrail.passed, ungrounded },
    };
  }

  if (value.type === "error") {
    return typeof value.message === "string"
      ? { type: "error", message: value.message }
      : null;
  }

  return null;
}

function argString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value.trim() : "";
}

function formatList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return items[0] + " and " + items[1];
  return items.slice(0, -1).join(", ") + ", and " + items[items.length - 1];
}

function toolLabel(name: string, args: Record<string, unknown>): string {
  const ticker = argString(args, "ticker").toUpperCase();
  if (name === "get_quote_and_indicators") {
    return ticker ? "Fetching " + ticker + " indicators..." : "Fetching indicators...";
  }
  if (name === "compare_tickers") {
    const tickers = Array.isArray(args.tickers)
      ? args.tickers.filter((item): item is string => typeof item === "string").map((item) => item.toUpperCase())
      : [];
    return tickers.length ? "Comparing " + formatList(tickers) + "..." : "Comparing tickers...";
  }
  if (name === "run_backtest") {
    return ticker ? "Running " + ticker + " backtest..." : "Running historical backtest...";
  }
  if (name === "get_macro") return "Fetching macro conditions...";
  if (name === "search_news") {
    const subject = argString(args, "query") || ticker;
    return subject ? "Searching news for " + subject + "..." : "Searching recent news...";
  }
  return "Running " + name.replace(/_/g, " ") + "...";
}

function trimText(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > maxLength ? clean.slice(0, maxLength - 1) + "..." : clean;
}

function formatArguments(args: Record<string, unknown>): string {
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return String(args);
  }
}

function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={index} style={{ color: "#f1f4fb", fontWeight: 700 }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function renderMarkdown(content: string): ReactNode {
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let blockIndex = 0;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.join(" ");
    paragraph = [];
    blocks.push(
      <p key={"p-" + blockIndex++} style={{ margin: 0 }}>
        {renderInline(text)}
      </p>
    );
  };

  const flushList = () => {
    if (!list) return;
    const current = list;
    list = null;
    const items = current.items.map((item, index) => (
      <li key={index}>{renderInline(item)}</li>
    ));
    const listStyle = {
      margin: 0,
      paddingLeft: 20,
      display: "flex",
      flexDirection: "column",
      gap: 5,
    } as const;
    blocks.push(
      current.ordered ? (
        <ol key={"list-" + blockIndex++} style={listStyle}>{items}</ol>
      ) : (
        <ul key={"list-" + blockIndex++} style={listStyle}>{items}</ul>
      )
    );
  };

  for (const rawLine of content.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    const listMatch = bullet ?? numbered;

    if (listMatch) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push(listMatch[1]);
      continue;
    }

    flushList();
    paragraph.push(line);
  }

  flushParagraph();
  flushList();
  return blocks;
}

function ToolStepRow({ step }: { step: ToolStep }) {
  const [open, setOpen] = useState(false);
  const summary = step.summary ? trimText(step.summary, 120) : "";

  return (
    <div style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 10, overflow: "hidden" }}>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 9, padding: "9px 11px", border: "none", background: "transparent", color: P.text, cursor: "pointer", textAlign: "left" }}>
        {step.status === "running" && <Loader2 className="spin" style={{ width: 14, height: 14, color: P.blue, flexShrink: 0 }} />}
        {step.status === "done" && <CheckCircle2 style={{ width: 14, height: 14, color: P.green, flexShrink: 0 }} />}
        {step.status === "error" && <AlertTriangle style={{ width: 14, height: 14, color: P.red, flexShrink: 0 }} />}
        <span style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, color: P.text, flexShrink: 0 }}>{step.label}</span>
        {summary && <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: step.status === "error" ? P.red : P.dim }}>{summary}</span>}
        <ChevronDown style={{ marginLeft: "auto", width: 14, height: 14, color: P.faint, flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.18s" }} />
      </button>
      {open && (
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "10px 12px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div>
            <p style={{ margin: "0 0 5px", fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, letterSpacing: "0.1em", color: P.faint }}>ARGUMENTS</p>
            <pre style={{ margin: 0, padding: "9px 10px", borderRadius: 8, background: "rgba(0,0,0,0.22)", border: "1px solid rgba(255,255,255,0.05)", color: P.dim, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5, lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 180, overflow: "auto" }}>{formatArguments(step.args)}</pre>
          </div>
          <div>
            <p style={{ margin: "0 0 5px", fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, letterSpacing: "0.1em", color: P.faint }}>RESULT</p>
            <pre style={{ margin: 0, padding: "9px 10px", borderRadius: 8, background: "rgba(0,0,0,0.22)", border: "1px solid rgba(255,255,255,0.05)", color: step.status === "error" ? P.red : P.dim, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5, lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 180, overflow: "auto" }}>{step.summary ? trimText(step.summary, 1200) : step.status === "running" ? "Waiting for result..." : "No result returned."}</pre>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AgentChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, sending]);

  const updateAssistant = (id: string, updater: (message: ChatMessage) => ChatMessage) => {
    setMessages((previous) => previous.map((message) => (message.id === id ? updater(message) : message)));
  };

  const sendMessage = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;

    const userMessage: ChatMessage = { id: nextId("user"), role: "user", content: text, steps: [], pending: false, stopped: false };
    const assistantId = nextId("assistant");
    const history = [...messages.filter((message) => message.content.trim().length > 0), userMessage]
      .slice(-MAX_REQUEST_MESSAGES)
      .map((message) => ({ role: message.role, content: message.content }));
    setMessages((previous) => [...previous, userMessage, { id: assistantId, role: "assistant", content: "", steps: [], pending: true, stopped: false }]);
    setInput("");
    setSending(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let settled = false;

    const applyEvent = (event: AgentStreamEvent) => {
      if (event.type === "tool_call") {
        const step: ToolStep = { id: nextId("step"), name: event.name, label: toolLabel(event.name, event.args), args: event.args, status: "running" };
        updateAssistant(assistantId, (message) => ({ ...message, steps: [...message.steps, step] }));
        return;
      }

      if (event.type === "tool_result") {
        const status = event.ok ? ("done" as const) : ("error" as const);
        updateAssistant(assistantId, (message) => {
          const index = message.steps.findIndex((step) => step.name === event.name && step.status === "running");
          if (index === -1) {
            return { ...message, steps: [...message.steps, { id: nextId("step"), name: event.name, label: toolLabel(event.name, {}), args: {}, status, summary: event.summary }] };
          }
          const steps = message.steps.map((step, stepIndex) => stepIndex === index ? { ...step, status, summary: event.summary } : step);
          return { ...message, steps };
        });
        return;
      }

      if (event.type === "token") {
        updateAssistant(assistantId, (message) => ({ ...message, content: message.content + event.text }));
        return;
      }

      if (event.type === "final") {
        settled = true;
        updateAssistant(assistantId, (message) => ({ ...message, content: event.answer, pending: false, guardrail: event.guardrail, error: undefined }));
        return;
      }

      settled = true;
      updateAssistant(assistantId, (message) => ({ ...message, pending: false, error: event.message }));
    };

    const processEvents = (values: unknown[]) => {
      for (const value of values) {
        const event = parseAgentEvent(value);
        if (event) applyEvent(event);
      }
    };

    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
        signal: controller.signal,
      });
      if (!response.ok) {
        let detail = "Request failed (" + response.status + ").";
        try {
          const payload: unknown = await response.json();
          if (isRecord(payload) && typeof payload.error === "string") detail = payload.error;
        } catch {
          detail = "Request failed (" + response.status + ").";
        }
        throw new Error(detail);
      }
      if (!response.body) throw new Error("The agent returned an empty response stream.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parser = createSseParser();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        processEvents(parser.push(decoder.decode(value, { stream: true })));
      }
      const tail = decoder.decode();
      if (tail) processEvents(parser.push(tail));
      processEvents(parser.flush());
      if (!settled) {
        updateAssistant(assistantId, (message) => ({ ...message, pending: false, error: "The response ended before a final answer was returned." }));
      }
    } catch (error) {
      const aborted = controller.signal.aborted;
      updateAssistant(assistantId, (message) => ({
        ...message,
        pending: false,
        stopped: aborted ? true : message.stopped,
        error: aborted ? message.error : error instanceof Error ? error.message : "Could not reach the agent.",
      }));
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setSending(false);
      }
    }
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  const newChat = () => {
    const controller = abortRef.current;
    abortRef.current = null;
    controller?.abort();
    setMessages([]);
    setInput("");
    setSending(false);
  };

  return (
    <section style={{ width: "100%", maxWidth: 920, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 12, background: "linear-gradient(135deg,rgba(62,207,142,0.18),rgba(91,141,238,0.18))", border: "1px solid rgba(62,207,142,0.24)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Bot style={{ width: 20, height: 20, color: P.green }} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 24, letterSpacing: "-0.02em", color: P.text }}>Ask the Agent</h1>
            <p style={{ margin: "3px 0 0", fontFamily: "'Instrument Sans', sans-serif", fontSize: 12, color: P.dim }}>Tool-backed market analysis using live data and backtests.</p>
          </div>
        </div>

        <button type="button" onClick={newChat} disabled={messages.length === 0 && !sending}
          style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 12px", borderRadius: 10, cursor: messages.length === 0 && !sending ? "default" : "pointer", opacity: messages.length === 0 && !sending ? 0.45 : 1, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: P.dim, fontFamily: "'Syne', sans-serif", fontSize: 11, fontWeight: 700 }}>
          <RotateCcw style={{ width: 13, height: 13 }} /> New chat
        </button>
      </div>
      <div style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 18, overflow: "hidden", display: "flex", flexDirection: "column", height: "min(680px, calc(100vh - 230px))", minHeight: 480, boxShadow: "0 24px 70px rgba(0,0,0,0.18)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 15px", borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(0,0,0,0.10)" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 7, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: sending ? P.blue : P.faint, letterSpacing: "0.06em" }}>
            {sending ? <Loader2 className="spin" style={{ width: 12, height: 12, color: P.blue }} /> : <span style={{ width: 6, height: 6, borderRadius: "50%", background: messages.length ? P.green : P.faint, display: "inline-block" }} />}
            {sending ? "AGENT WORKING" : messages.length ? "CONVERSATION" : "READY"}
          </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>{messages.length} messages</span>
        </div>
        <div ref={scrollRef} role="log" aria-live="polite" aria-label="Agent conversation" style={{ flex: 1, overflowY: "auto", padding: "18px 18px 20px", display: "flex", flexDirection: "column" }}>
          {messages.length === 0 ? (
            <div style={{ margin: "auto", maxWidth: 560, textAlign: "center", padding: "24px 8px" }}>
              <div style={{ width: 44, height: 44, borderRadius: 14, background: "rgba(62,207,142,0.10)", border: "1px solid rgba(62,207,142,0.20)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
                <Bot style={{ width: 21, height: 21, color: P.green }} />
              </div>
              <h2 style={{ margin: 0, fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 20, color: P.text }}>What should we investigate?</h2>
              <p style={{ margin: "8px auto 0", maxWidth: 470, fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, lineHeight: 1.6, color: P.dim }}>Ask about a ticker, compare companies, review macro conditions, or test a strategy with a historical backtest.</p>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 18 }}>
                {STARTERS.map((question) => (
                  <button key={question} type="button" onClick={() => void sendMessage(question)} disabled={sending}
                    style={{ padding: "8px 12px", borderRadius: 999, border: "1px solid rgba(91,141,238,0.22)", background: "rgba(91,141,238,0.08)", color: P.text, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif", fontSize: 12 }}>
                    {question}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {messages.map((message) =>
                message.role === "user" ? (
                  <div key={message.id} style={{ alignSelf: "flex-end", maxWidth: "82%", background: "rgba(91,141,238,0.12)", border: "1px solid rgba(91,141,238,0.22)", borderRadius: "14px 14px 4px 14px", padding: "10px 13px", fontFamily: "'Instrument Sans', sans-serif", fontSize: 14, lineHeight: 1.55, color: P.text, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {message.content}
                  </div>
                ) : (
                  <div key={message.id} style={{ display: "flex", alignItems: "flex-start", gap: 10, width: "100%" }}>
                    <div style={{ width: 28, height: 28, borderRadius: 9, background: "rgba(62,207,142,0.10)", border: "1px solid rgba(62,207,142,0.18)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <Bot style={{ width: 14, height: 14, color: P.green }} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
                      {message.steps.length > 0 && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {message.steps.map((step) => <ToolStepRow key={step.id} step={step} />)}
                        </div>
                      )}
                      {message.pending && !message.content && (
                        <div style={{ display: "flex", alignItems: "center", gap: 8, color: P.dim, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11 }}>
                          <Loader2 className="spin" style={{ width: 13, height: 13, color: P.blue }} />
                          <span>{message.steps.length > 0 ? "Reviewing tool results..." : "Thinking..."}</span>
                        </div>
                      )}
                      {message.content && (
                        <div style={{ fontFamily: "'Instrument Sans', sans-serif", fontSize: 14, lineHeight: 1.65, color: P.text, wordBreak: "break-word" }}>
                          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>{renderMarkdown(message.content)}</div>
                        </div>
                      )}
                      {message.pending && message.content && (
                        <div style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>
                          <Loader2 className="spin" style={{ width: 11, height: 11 }} />
                          <span>Streaming...</span>
                        </div>
                      )}
                      {message.error && (
                        <div role="alert" style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "9px 11px", borderRadius: 10, background: "rgba(240,82,79,0.10)", border: "1px solid rgba(240,82,79,0.24)", color: P.red, fontFamily: "'Instrument Sans', sans-serif", fontSize: 12, lineHeight: 1.5 }}>
                          <AlertTriangle style={{ width: 14, height: 14, flexShrink: 0, marginTop: 1 }} />
                          <span>{message.error}</span>
                        </div>
                      )}
                      {message.stopped && <p style={{ margin: 0, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>Response stopped.</p>}
                      {message.guardrail && <GuardrailWarning guardrail={message.guardrail} />}
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>
        <form onSubmit={(event) => { event.preventDefault(); void sendMessage(input); }} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "12px 14px 10px", background: "rgba(0,0,0,0.12)" }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 10 }}>
            <textarea rows={1} value={input} maxLength={MAX_MESSAGE_CHARS} disabled={sending}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void sendMessage(input);
                }
              }}
              placeholder={messages.length > 0 ? "Ask a follow-up question..." : "Ask about a ticker, strategy, or market setup..."}
              aria-label="Message the agent"
              style={{ flex: 1, minHeight: 44, maxHeight: 120, resize: "none", padding: "10px 12px", borderRadius: 10, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.09)", color: P.text, outline: "none", fontFamily: "'Instrument Sans', sans-serif", fontSize: 13, lineHeight: 1.45 }} />
            {sending ? (
              <button type="button" onClick={stop} style={{ display: "flex", alignItems: "center", gap: 7, padding: "10px 14px", borderRadius: 10, cursor: "pointer", background: "rgba(240,82,79,0.14)", border: "1px solid rgba(240,82,79,0.30)", color: P.red, fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 12, flexShrink: 0 }}>
                <Square style={{ width: 13, height: 13 }} /> Stop
              </button>
            ) : (
              <button type="submit" disabled={!input.trim()} style={{ display: "flex", alignItems: "center", gap: 7, padding: "10px 14px", borderRadius: 10, border: "none", cursor: input.trim() ? "pointer" : "default", opacity: input.trim() ? 1 : 0.45, background: "linear-gradient(130deg," + P.blue + "," + P.teal + ")", color: "#fff", fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 12, flexShrink: 0 }}>
                <Send style={{ width: 14, height: 14 }} /> Send
              </button>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 8 }}>
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>Not financial advice. Verify figures before acting.</span>
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: P.faint }}>{input.length}/{MAX_MESSAGE_CHARS}</span>
          </div>
        </form>
      </div>
    </section>
  );
}
function GuardrailWarning({ guardrail }: { guardrail: Guardrail }) {
  const [open, setOpen] = useState(false);
  if (guardrail.passed) return null;

  return (
    <div style={{ background: "rgba(240,160,80,0.08)", border: "1px solid rgba(240,160,80,0.24)", borderRadius: 10, overflow: "hidden" }}>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "9px 11px", border: "none", background: "transparent", color: P.amber, cursor: "pointer", textAlign: "left", fontFamily: "'Instrument Sans', sans-serif", fontSize: 12 }}>
        <AlertTriangle style={{ width: 14, height: 14, flexShrink: 0 }} />
        <span style={{ flex: 1 }}>Some figures could not be verified against the data</span>
        <ChevronDown style={{ width: 14, height: 14, flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.18s" }} />
      </button>
      {open && (
        <div style={{ borderTop: "1px solid rgba(240,160,80,0.18)", padding: "9px 11px 10px" }}>
          {guardrail.ungrounded.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: P.text }}>
              {guardrail.ungrounded.map((value, index) => <li key={index}>{value}</li>)}
            </ul>
          ) : (
            <p style={{ margin: 0, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: P.dim }}>No specific values were listed.</p>
          )}
        </div>
      )}
    </div>
  );
}
