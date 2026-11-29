import { z } from "zod";
import { runAgent } from "@/lib/agent";
import { createClient, resolveConfig } from "@/lib/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  transcript: z.string().trim().min(20, "Paste a transcript of at least 20 characters.").max(20_000, "Transcript is too long (20,000 characters max)."),
  meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "meetingDate must be YYYY-MM-DD."),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** POST /api/extract streams agent events as newline-delimited JSON (NDJSON). */
export async function POST(request: Request): Promise<Response> {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 422 });
  }

  const config = resolveConfig();
  const client = createClient(config);
  // In demo mode, pace the events so the UI shows the agent working step by step.
  const delay = config.mode === "demo" ? Number(process.env.DEMO_DELAY_MS ?? 420) : 0;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      try {
        for await (const event of runAgent({
          ...parsed.data,
          client,
          model: config.model,
          mode: config.mode,
          provider: config.provider,
        })) {
          send(event);
          if (delay && event.type !== "tool_call") await sleep(delay);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        send({ type: "error", message: `The model call failed: ${message}` });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
