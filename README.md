# 📝 Meeting Actions Agent

> **Day 20 of [30 Days of AI Agents](https://github.com/obiokoye)**: paste a meeting transcript and an AI agent pulls out every action item, with an owner, a real due date and the exact words it came from.

![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)
![Tests](https://github.com/obiokoye/meeting-actions-agent/actions/workflows/tests.yml/badge.svg)
![License](https://img.shields.io/badge/license-MIT-green)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fobiokoye%2Fmeeting-actions-agent&env=GEMINI_API_KEY&envDescription=Optional.%20Leave%20empty%20to%20run%20in%20demo%20mode.)

![Meeting Actions Agent in demo mode](docs/screenshot.png)

```text
Tunde: The payment webhook still fails on retries. I'll fix the webhook retry bug by Wednesday.

resolve_date("by Wednesday")                       → 2026-12-02 (Wednesday)
add_action_item(Tunde: Fix the webhook retry bug)  → saved as A1 · high
✓ Found 6 action items for 4 people.
```

## What it shows

- **Tool calling for structured output**: the model doesn't return one big JSON blob. It calls `add_action_item` once per item, and every call goes through validation before it's saved.
- **Deterministic tools for things LLMs get wrong**: date maths. The model passes the words people said ("by next Tuesday") to `resolve_date`, and plain TypeScript turns them into a calendar date.
- **Guardrails against hallucination**: an item is rejected unless its owner is a real speaker and its `quote` appears word for word in the transcript. Duplicates and past dates are rejected too. Errors go back to the model so it can correct itself.
- **The agent loop**: call the model, run the tools, feed results back, and stop on a text reply or after `maxSteps`.
- **Streaming agent events**: the API route streams NDJSON (`tool_call`, `tool_result`, `item`, `summary`) so the UI shows each step live.
- **Prompt-injection awareness**: the system prompt tells the model the transcript is data, not instructions.
- **Swappable providers and a keyless demo mode**: Gemini, Groq, OpenAI or Anthropic through one OpenAI-compatible client, or scripted replies with no key at all.
- **Tests without API keys**: 42 Vitest tests use fake LLM clients, so CI runs for free.

## Quick start

Requires Node.js 20+.

```bash
git clone https://github.com/obiokoye/meeting-actions-agent.git
cd meeting-actions-agent
npm install
cp .env.example .env   # optional: add a free Gemini key from https://aistudio.google.com/apikey
npm run dev
```

Open http://localhost:3000, pick a sample transcript and press **Extract action items**.

### Windows (PowerShell or Command Prompt)

```bat
git clone https://github.com/obiokoye/meeting-actions-agent.git
cd meeting-actions-agent
npm install
copy .env.example .env
npm run dev
```

Then open http://localhost:3000. To use a real model, open `.env` in an editor and paste your key after `GEMINI_API_KEY=`.

## Demo mode

With no API key (or with `DEMO_MODE=true`) the app shows **"Demo mode: scripted AI replies"** and uses `DemoClient` from `lib/fake-llm.ts`. This is the same fake client the tests use. It reads the transcript, finds commitments with simple rules ("I'll…", "Sarah, can you…", "Ifeoma will…", "Someone should…"), and then makes the same tool calls a real model would. Those calls go through the same agent loop and the same validation. Demo mode works on your own transcripts too, so a public Vercel deployment costs nothing.

## Switching providers

| `LLM_PROVIDER` | Key variable        | Default model             | Free tier |
|----------------|---------------------|---------------------------|-----------|
| `gemini`       | `GEMINI_API_KEY`    | `gemini-2.5-flash`        | ✅ |
| `groq`         | `GROQ_API_KEY`      | `llama-3.3-70b-versatile` | ✅ |
| `openai`       | `OPENAI_API_KEY`    | `gpt-4o-mini`             | ❌ |
| `anthropic`    | `ANTHROPIC_API_KEY` | `claude-haiku-4-5`        | ❌ |

Override the model with `LLM_MODEL=...`. All four are reached through their OpenAI-compatible endpoints with the `openai` npm package.

## Deploy on Vercel

Click **Deploy with Vercel** above. You don't need any configuration: leave `GEMINI_API_KEY` empty for demo mode, or paste a key to use Gemini.

## Project structure

```text
app/
  page.tsx               # server component: reads config, renders the app
  MeetingApp.tsx         # client UI: transcript input, live tool log, action item cards
  api/extract/route.ts   # POST endpoint: validates input, streams agent events (NDJSON)
  globals.css            # styles (responsive down to 390px)
lib/
  agent.ts               # the agent loop + system prompt
  tools.ts               # tool schemas + ToolSession (validation / guardrails)
  dates.ts               # "by next Tuesday" -> 2026-12-08
  transcript.ts          # speaker parsing, quote matching
  fake-llm.ts            # ScriptedClient + DemoClient (tests and demo mode)
  providers.ts           # provider config + OpenAI-compatible client
  markdown.ts            # "Copy as Markdown" export
  samples.ts             # three sample transcripts
tests/                   # Vitest, no network or API key needed
```

## Extending it

- **New tool**: add a schema to `TOOL_SCHEMAS` in `lib/tools.ts` and a branch in `ToolSession.run()`. For example, `flag_risk` for blockers nobody owns.
- **New deadline phrase**: add a rule in `lib/dates.ts` and a row to `tests/dates.test.ts`.
- **Send the items somewhere**: `toMarkdown()` already formats them. Post the result to Slack, or call the Jira or Linear API from a new route.

## Run tests

```bash
npm test            # 42 offline tests
npm run typecheck
npm run build
```

New to TypeScript and Next.js? See **[LEARN.md](LEARN.md)**, which walks through this codebase in Laravel terms.

---

MIT © Nicholas Okoye
