export interface SseParser {
  push(chunk: string): unknown[];
  flush(): unknown[];
}

type ParsedFrame =
  | { ok: true; event: unknown }
  | { ok: false };

const FRAME_SEPARATOR = /(?:\r\n|\r|\n){2}/;
const LINE_SEPARATOR = /\r\n|\r|\n/;

function parseFrame(frame: string): ParsedFrame {
  const dataLines: string[] = [];

  for (const line of frame.split(LINE_SEPARATOR)) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;

    const field = line.slice(0, colon);
    if (field !== "data") continue;

    let value = line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    dataLines.push(value);
  }

  if (dataLines.length === 0) return { ok: false };

  try {
    return { ok: true, event: JSON.parse(dataLines.join("\n")) };
  } catch {
    return { ok: false };
  }
}

export function createSseParser(): SseParser {
  let buffer = "";

  function drainCompleteFrames(): unknown[] {
    const events: unknown[] = [];
    let match = FRAME_SEPARATOR.exec(buffer);

    while (match) {
      const frame = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);

      const parsed = parseFrame(frame);
      if (parsed.ok) events.push(parsed.event);

      match = FRAME_SEPARATOR.exec(buffer);
    }

    return events;
  }

  return {
    push(chunk: string): unknown[] {
      if (!chunk) return [];
      buffer += chunk;
      return drainCompleteFrames();
    },
    flush(): unknown[] {
      if (!buffer) return [];
      const parsed = parseFrame(buffer);
      buffer = "";
      return parsed.ok ? [parsed.event] : [];
    },
  };
}
