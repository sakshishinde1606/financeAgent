export interface GuardrailResult {
  ungrounded: string[];
  passed: boolean;
}

export interface ParsedNumber {
  raw: string;
  value: number;
  decimals: number;
  percent: boolean;
}

const UNICODE_HYPHEN_PATTERN = /[\u2010-\u2015\u2212]/g;
const ISO_DATE_PATTERN = /\b\d{4}-\d{2}-\d{2}\b/g;
const SLASH_DATE_PATTERN = /\b(?:\d{4}\/\d{1,2}\/\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/g;
const MONTH_DATE_PATTERN = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b/gi;
const TICKER_SYMBOL_PATTERN = /\b(?:[A-Za-z0-9]{2,}\.[A-Za-z]{1,4}|(?=[A-Z0-9]*[A-Z]{2})(?=[A-Z0-9]*\d)[A-Z0-9]+)\b/g;
const QUARTER_PATTERN = /\bQ[1-4]\b/gi;
const LIST_MARKER_PATTERN = /(^|[ \t])\d{1,2}[.)](?=[ \t])/gm;
const NUMBER_PATTERN = /-?\$?\d[\d,]*(?:\.\d+)?(?:\s*(?:%|percent\b))?/gi;

function parseNumberToken(raw: string): ParsedNumber | null {
  const trimmed = raw.trim().replace(/[.,;:!?]+$/, "");
  const percent = /%\s*$|percent$/i.test(trimmed);
  const numeric = trimmed
    .replace(/,/g, "")
    .replace(/\$/g, "")
    .replace(/%/g, "")
    .replace(/percent$/i, "")
    .replace(/\s+/g, "");
  if (!numeric || numeric === "-" || numeric === ".") return null;
  const value = Number(numeric);
  if (!Number.isFinite(value)) return null;
  const dotIndex = numeric.indexOf(".");
  const decimals = dotIndex === -1 ? 0 : numeric.length - dotIndex - 1;
  return { raw: trimmed, value, decimals, percent };
}

function stripNonClaimNumbers(text: string): string {
  return text
    .replace(UNICODE_HYPHEN_PATTERN, "-")
    .replace(ISO_DATE_PATTERN, " ")
    .replace(SLASH_DATE_PATTERN, " ")
    .replace(MONTH_DATE_PATTERN, " ")
    .replace(TICKER_SYMBOL_PATTERN, " ")
    .replace(QUARTER_PATTERN, " ")
    .replace(LIST_MARKER_PATTERN, "$1 ");
}

export function extractNumbers(text: string): ParsedNumber[] {
  const cleaned = stripNonClaimNumbers(text);
  const parsed: ParsedNumber[] = [];
  for (const match of cleaned.matchAll(NUMBER_PATTERN)) {
    const token = parseNumberToken(match[0]);
    if (token) parsed.push(token);
  }
  return parsed;
}

function collectNumbers(value: unknown, target: number[]): void {
  if (typeof value === "number") {
    if (Number.isFinite(value)) target.push(value);
    return;
  }
  if (typeof value === "string") {
    for (const token of extractNumbers(value)) {
      target.push(token.value);
      if (token.percent) target.push(token.value / 100);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectNumbers(item, target);
    return;
  }
  if (value && typeof value === "object") {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      collectNumbers(entry, target);
    }
  }
}

function isGrounded(token: ParsedNumber, toolNumbers: number[], userNumbers: number[]): boolean {
  if (Number.isInteger(token.value) && token.value >= 1900 && token.value <= 2100) return true;
  const tolerance = 0.5 * Math.pow(10, -Math.min(token.decimals, 6)) + 1e-9;
  for (const candidate of [...toolNumbers, ...userNumbers]) {
    const targets = [candidate];
    if (token.percent) targets.push(candidate * 100);
    for (const target of targets) {
      if (Math.abs(token.value - target) <= tolerance) return true;
      if (Math.abs(Math.abs(token.value) - Math.abs(target)) <= tolerance) return true;
    }
  }
  return false;
}

export function checkGuardrail(
  answer: string,
  toolResults: unknown[],
  userMessages: string[] = []
): GuardrailResult {
  const toolNumbers: number[] = [];
  for (const result of toolResults) collectNumbers(result, toolNumbers);

  const userNumbers: number[] = [];
  for (const message of userMessages) {
    for (const token of extractNumbers(message)) {
      userNumbers.push(token.value);
      if (token.percent) userNumbers.push(token.value / 100);
    }
  }

  const ungrounded: string[] = [];
  const seen = new Set<string>();
  for (const token of extractNumbers(answer)) {
    if (isGrounded(token, toolNumbers, userNumbers)) continue;
    const key = token.raw.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      ungrounded.push(token.raw);
    }
  }

  return { ungrounded, passed: ungrounded.length === 0 };
}
