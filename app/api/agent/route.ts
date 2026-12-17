import { z } from "zod";
import { runAgent } from "@/lib/agent/agent";

export const runtime = "nodejs";
export const maxDuration = 60;

const agentRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"], { error: "role must be user or assistant" }),
        content: z.string().max(2000, "Each message must be at most 2000 characters."),
      })
    )
    .min(1, "At least one message is required.")
    .max(12, "At most 12 messages are allowed."),
});

const encoder = new TextEncoder();

function validationMessage(error: z.ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? issue.path.join(".") + ": " : "") + issue.message)
    .join("; ");
}

function encodeEvent(event: unknown): Uint8Array {
  return encoder.encode("data: " + JSON.stringify(event) + "\n\n");
}

function closeStream(controller: ReadableStreamDefaultController<Uint8Array>): void {
  if (controller.desiredSize !== null) controller.close();
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = agentRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid request: " + validationMessage(parsed.error) },
      { status: 400 }
    );
  }

  const iterator = runAgent(parsed.data.messages, {
    signal: request.signal,
    timeoutMs: 50_000,
  });

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (request.signal.aborted) {
        await iterator.return(undefined);
        closeStream(controller);
        return;
      }

      try {
        const { value, done } = await iterator.next();
        if (done) {
          closeStream(controller);
          return;
        }
        if (request.signal.aborted) {
          await iterator.return(undefined);
          closeStream(controller);
          return;
        }

        controller.enqueue(encodeEvent(value));
        if (value.type === "final" || value.type === "error") {
          await iterator.return(undefined);
          closeStream(controller);
        }
      } catch (error) {
        if (!request.signal.aborted) {
          const message = error instanceof Error ? error.message : String(error);
          controller.enqueue(encodeEvent({ type: "error", message: "Agent stream failed: " + message }));
        }
        await iterator.return(undefined).catch(() => undefined);
        closeStream(controller);
      }
    },
    async cancel() {
      await iterator.return(undefined);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
