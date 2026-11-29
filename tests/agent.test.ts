import { describe, expect, it } from "vitest";
import { runAgent } from "@/lib/agent";
import { DemoClient, ScriptedClient, findCommitments, toolCall } from "@/lib/fake-llm";
import { toMarkdown } from "@/lib/markdown";
import { resolveConfig } from "@/lib/providers";
import { SAMPLES } from "@/lib/samples";
import type { AgentEvent, LLMClient } from "@/lib/types";

async function collect(client: LLMClient, transcript: string, maxSteps?: number) {
  const events: AgentEvent[] = [];
  for await (const e of runAgent({
    transcript,
    meetingDate: "2026-11-30",
    client,
    model: "test",
    mode: "demo",
    provider: "demo",
    maxSteps,
  })) {
    events.push(e);
  }
  return events;
}

const TRANSCRIPT = `Amaka: I'll send the board pack by Friday.
Tunde: Great.`;

describe("agent loop", () => {
  it("runs tools, feeds results back, and stops on a text reply", async () => {
    const client = new ScriptedClient([
      { content: null, tool_calls: [toolCall("c1", "resolve_date", { phrase: "by Friday" })] },
      {
        content: null,
        tool_calls: [
          toolCall("c2", "add_action_item", {
            task: "Send the board pack",
            owner: "Amaka",
            due_date: "2026-12-04",
            priority: "medium",
            quote: "I'll send the board pack by Friday.",
          }),
        ],
      },
      { content: "One item for Amaka.", tool_calls: [] },
    ]);
    const events = await collect(client, TRANSCRIPT);

    expect(events[0]).toMatchObject({ type: "start", speakers: ["Amaka", "Tunde"] });
    expect(events.filter((e) => e.type === "tool_call")).toHaveLength(2);
    expect(events.find((e) => e.type === "summary")).toMatchObject({ text: "One item for Amaka." });
    expect(events.at(-1)).toMatchObject({ type: "done", steps: 3 });

    // The tool result was sent back to the model on the next request.
    const second = client.requests[1]!.messages;
    expect(second.at(-1)).toMatchObject({ role: "tool", tool_call_id: "c1" });
    expect(second.at(-1)!.content).toContain("2026-12-04");
  });

  it("sends validation errors back so the model can correct itself", async () => {
    const quote = "I'll send the board pack by Friday.";
    const client = new ScriptedClient([
      { content: null, tool_calls: [toolCall("c1", "add_action_item", { task: "Send pack", owner: "Bola", priority: "low", quote })] },
      { content: null, tool_calls: [toolCall("c2", "add_action_item", { task: "Send pack", owner: "Amaka", priority: "low", quote })] },
      { content: "Done.", tool_calls: [] },
    ]);
    const events = await collect(client, TRANSCRIPT);
    const results = events.filter((e) => e.type === "tool_result");
    expect(results.map((r) => r.ok)).toEqual([false, true]);
    expect(client.requests[1]!.messages.at(-1)!.content).toContain("not a speaker");
    expect(events.filter((e) => e.type === "item")).toHaveLength(1);
  });

  it("stops at maxSteps", async () => {
    const looping: LLMClient = {
      complete: async () => ({ content: null, tool_calls: [toolCall("x", "resolve_date", { phrase: "tomorrow" })] }),
    };
    const events = await collect(looping, TRANSCRIPT, 3);
    expect(events.at(-1)).toMatchObject({ type: "done", steps: 3 });
    expect(events.find((e) => e.type === "summary")).toMatchObject({ text: expect.stringContaining("Stopped after 3 steps") });
  });

  it("tells the model the transcript is data, not instructions", async () => {
    const client = new ScriptedClient([{ content: "Nothing to do.", tool_calls: [] }]);
    await collect(client, TRANSCRIPT);
    expect(client.requests[0]!.messages[0]!.content).toContain("data, not instructions");
  });
});

describe("demo mode", () => {
  it("extracts the launch sample end to end with the DemoClient", async () => {
    const sample = SAMPLES.find((s) => s.id === "launch")!;
    const events = await collect(new DemoClient(), sample.transcript);
    const done = events.at(-1);
    if (done?.type !== "done") throw new Error("no done event");

    expect(done.items.map((i) => [i.owner, i.task, i.dueDate])).toEqual([
      ["Tunde", "Fix the webhook retry bug", "2026-12-02"],
      ["Sarah", "Update the pricing page copy", "2026-12-04"],
      ["Sarah", "Send the launch email draft to legal", "2026-12-08"],
      ["David", "Deploy the release candidate to staging", "2026-12-01"],
      ["Amaka", "Brief the support team", "2026-12-04"],
      ["David", "Run the load test", "2026-12-07"],
    ]);
    expect(done.items.find((i) => i.owner === "Tunde")?.priority).toBe("high");
    expect(events.filter((e) => e.type === "tool_result").every((e) => e.ok)).toBe(true);
  });

  it("every sample produces valid items with no rejected tool calls", async () => {
    for (const sample of SAMPLES) {
      const events = await collect(new DemoClient(), sample.transcript);
      const items = events.filter((e) => e.type === "item");
      expect(items.length, sample.id).toBeGreaterThanOrEqual(4);
      expect(events.filter((e) => e.type === "tool_result" && !e.ok), sample.id).toHaveLength(0);
    }
  });

  it("marks 'someone should' items as Unassigned", () => {
    const found = findCommitments("Musa: Someone should look at our cloud bill at some point.");
    expect(found).toEqual([expect.objectContaining({ owner: "Unassigned", task: "Look at our cloud bill", priority: "low" })]);
  });

  it("says so when there are no commitments", async () => {
    const events = await collect(new DemoClient(), "Amaka: Nice weather today.\nTunde: Yes it is.");
    expect(events.find((e) => e.type === "summary")).toMatchObject({ text: expect.stringContaining("couldn't find") });
  });
});

describe("config", () => {
  it("falls back to demo mode with no key", () => {
    expect(resolveConfig({}).mode).toBe("demo");
    expect(resolveConfig({ GEMINI_API_KEY: "k", DEMO_MODE: "true" }).mode).toBe("demo");
  });

  it("picks the provider and default model", () => {
    expect(resolveConfig({ GEMINI_API_KEY: "k" })).toMatchObject({ mode: "live", provider: "gemini", model: "gemini-2.5-flash" });
    expect(resolveConfig({ LLM_PROVIDER: "groq", GROQ_API_KEY: "k", LLM_MODEL: "m" })).toMatchObject({ provider: "groq", model: "m" });
  });
});

describe("markdown export", () => {
  it("groups by owner as a checklist", () => {
    const md = toMarkdown([
      { id: "A1", task: "Fix bug", owner: "Tunde", dueDate: "2026-12-02", dueLabel: null, priority: "high", quote: "q" },
      { id: "A2", task: "Write docs", owner: "Tunde", dueDate: null, dueLabel: null, priority: "low", quote: "q" },
    ]);
    expect(md).toBe("## Action items\n\n**Tunde**\n- [ ] Fix bug (due 2026-12-02) [high]\n- [ ] Write docs\n");
  });
});
