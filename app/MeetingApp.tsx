"use client";

import { useMemo, useRef, useState } from "react";
import { sortItems, toMarkdown } from "@/lib/markdown";
import type { Sample } from "@/lib/samples";
import type { ActionItem, AgentEvent } from "@/lib/types";

interface Props {
  demo: boolean;
  provider: string;
  model: string;
  samples: Sample[];
}

interface Activity {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok?: boolean;
  result?: Record<string, unknown>;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

function initials(name: string): string {
  if (name === "Unassigned") return "?";
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const AVATAR_COLOURS = ["#D9B45A", "#6FCFB3", "#8FA8FF", "#F08A9B", "#C9A7FF", "#7FD3F0"];
function colourFor(name: string): string {
  if (name === "Unassigned") return "#5A6688";
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLOURS[h % AVATAR_COLOURS.length]!;
}

function describeArgs(a: Activity): string {
  if (a.name === "resolve_date") return `"${String(a.args.phrase ?? "")}"`;
  if (a.name === "add_action_item") return `${String(a.args.owner ?? "?")}: ${String(a.args.task ?? "")}`;
  return JSON.stringify(a.args);
}

function describeResult(a: Activity): string {
  if (!a.result) return "running…";
  if (!a.ok) return String(a.result.error ?? "rejected");
  if (a.name === "resolve_date") return `${String(a.result.date)} (${String(a.result.weekday)})`;
  if (a.name === "add_action_item") return `saved as ${String(a.result.id)}`;
  return "ok";
}

export default function MeetingApp({ demo, provider, model, samples }: Props) {
  const first = samples[0]!;
  const [sampleId, setSampleId] = useState<string | null>(first.id);
  const [transcript, setTranscript] = useState(first.transcript);
  const [meetingDate, setMeetingDate] = useState(first.meetingDate);
  const [running, setRunning] = useState(false);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [items, setItems] = useState<ActionItem[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [finished, setFinished] = useState(false);
  const logRef = useRef<HTMLOListElement>(null);

  const sorted = useMemo(() => sortItems(items), [items]);
  const owners = useMemo(() => [...new Set(items.map((i) => i.owner))], [items]);
  const highCount = items.filter((i) => i.priority === "high").length;
  const speakers = useMemo(() => {
    const names = transcript
      .split("\n")
      .map((l) => /^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)?([A-Z][\w.'-]*(?: [A-Z][\w.'-]*){0,2})\s*:/.exec(l)?.[1])
      .filter((n): n is string => !!n);
    return [...new Set(names)];
  }, [transcript]);

  function pickSample(s: Sample) {
    setSampleId(s.id);
    setTranscript(s.transcript);
    setMeetingDate(s.meetingDate);
    reset();
  }

  function reset() {
    setActivity([]);
    setItems([]);
    setSummary(null);
    setError(null);
    setDone(new Set());
    setFinished(false);
  }

  function handle(event: AgentEvent) {
    switch (event.type) {
      case "tool_call":
        setActivity((a) => [...a, { id: event.id, name: event.name, args: event.args }]);
        break;
      case "tool_result":
        setActivity((a) => a.map((x) => (x.id === event.id ? { ...x, ok: event.ok, result: event.result } : x)));
        break;
      case "item":
        setItems((list) => [...list, event.item]);
        break;
      case "summary":
        setSummary(event.text);
        break;
      case "error":
        setError(event.message);
        break;
      case "done":
        setFinished(true);
        break;
      default:
        break;
    }
    requestAnimationFrame(() => {
      const el = logRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  async function extract() {
    reset();
    setRunning(true);
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, meetingDate }),
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? `Request failed (${res.status}).`);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done: streamDone } = await reader.read();
        if (streamDone) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) if (line.trim()) handle(JSON.parse(line) as AgentEvent);
      }
      if (buffer.trim()) handle(JSON.parse(buffer) as AgentEvent);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setRunning(false);
    }
  }

  async function copyMarkdown() {
    const title = samples.find((s) => s.id === sampleId)?.title ?? "Meeting";
    await navigator.clipboard.writeText(toMarkdown(sorted, `Action items: ${title} (${meetingDate})`));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function toggle(id: string) {
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <div className="logo" aria-hidden>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7l2 2 4-4" />
              <path d="M13 7h7" />
              <path d="M4 15l2 2 4-4" />
              <path d="M13 15h7" />
            </svg>
          </div>
          <div>
            <h1>Meeting Actions</h1>
            <p className="tag">Transcript in. Action items, owners and deadlines out.</p>
          </div>
        </div>
        <span className={`mode ${demo ? "demo" : "live"}`}>
          <span className="dot" />
          {demo ? "Demo mode" : `${provider} · ${model}`}
        </span>
      </header>

      {demo && (
        <div className="notice" role="status">
          <strong>Demo mode: scripted AI replies.</strong> Add a <code>GEMINI_API_KEY</code> to use a real model.
        </div>
      )}

      <main className="grid">
        <section className="panel input">
          <div className="panel-head">
            <h2>Transcript</h2>
            <label className="date">
              <span>Meeting date</span>
              <input type="date" value={meetingDate} onChange={(e) => setMeetingDate(e.target.value)} />
            </label>
          </div>
          <div className="chips" role="tablist" aria-label="Sample transcripts">
            {samples.map((s) => (
              <button
                key={s.id}
                role="tab"
                aria-selected={sampleId === s.id}
                className={`chip ${sampleId === s.id ? "on" : ""}`}
                onClick={() => pickSample(s)}
                disabled={running}
              >
                {s.title}
              </button>
            ))}
          </div>
          <textarea
            value={transcript}
            onChange={(e) => {
              setTranscript(e.target.value);
              setSampleId(null);
            }}
            spellCheck={false}
            aria-label="Meeting transcript"
            placeholder={"Amaka: I'll send the report by Friday.\nTunde: ..."}
          />
          <div className="input-foot">
            <span className="muted">
              {speakers.length} speakers · {transcript.length.toLocaleString()} chars
            </span>
            <button className="primary" onClick={extract} disabled={running || transcript.trim().length < 20}>
              {running ? <span className="spinner" aria-hidden /> : null}
              {running ? "Extracting…" : "Extract action items"}
            </button>
          </div>
        </section>

        <section className="panel results">
          <div className="panel-head">
            <h2>Action items</h2>
            <button className="ghost" onClick={copyMarkdown} disabled={!finished || items.length === 0}>
              {copied ? "Copied ✓" : "Copy as Markdown"}
            </button>
          </div>

          <div className="stats">
            <div>
              <b>{items.length}</b>
              <span>items</span>
            </div>
            <div>
              <b>{owners.filter((o) => o !== "Unassigned").length}</b>
              <span>owners</span>
            </div>
            <div>
              <b className={highCount ? "hot" : ""}>{highCount}</b>
              <span>high priority</span>
            </div>
          </div>

          {summary && <p className="summary">{summary}</p>}
          {error && <p className="error">{error}</p>}

          {items.length === 0 && !running && !error && (
            <div className="empty">
              <p>Pick a sample or paste your own transcript, then press <b>Extract action items</b>.</p>
              <p className="muted">Lines look like <code>Name: what they said</code>. Timestamps are fine.</p>
            </div>
          )}
          {items.length === 0 && running && <div className="empty muted">The agent is reading the transcript…</div>}

          <ul className="items">
            {sorted.map((item) => (
              <li key={item.id} className={`item p-${item.priority} ${done.has(item.id) ? "done" : ""}`}>
                <button className="check" onClick={() => toggle(item.id)} aria-label={`Mark ${item.task} done`}>
                  {done.has(item.id) ? "✓" : ""}
                </button>
                <div className="item-body">
                  <div className="task">{item.task}</div>
                  <div className="meta">
                    <span className="owner">
                      <span className="avatar" style={{ background: colourFor(item.owner) }}>
                        {initials(item.owner)}
                      </span>
                      {item.owner}
                    </span>
                    <span className={`due ${item.dueDate ? "" : "none"}`}>
                      {item.dueDate ? formatDate(item.dueDate) : "No deadline"}
                      {item.dueLabel && <em> · {item.dueLabel}</em>}
                    </span>
                    <span className={`prio ${item.priority}`}>{item.priority}</span>
                  </div>
                  <blockquote>“{item.quote}”</blockquote>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <aside className="panel activity">
          <div className="panel-head">
            <h2>Agent activity</h2>
            <span className="muted small">{activity.length} tool calls</span>
          </div>
          {activity.length === 0 && (
            <p className="muted small">
              Each tool call the model makes shows up here: <code>resolve_date</code> turns “by Friday” into a date,
              <code> add_action_item</code> saves an item after validation.
            </p>
          )}
          <ol className="log" ref={logRef}>
            {activity.map((a) => (
              <li key={a.id} className={a.result ? (a.ok ? "ok" : "bad") : "pending"}>
                <div className="fn">
                  <span className="name">{a.name}</span>
                </div>
                <div className="args">{describeArgs(a)}</div>
                <div className="res">→ {describeResult(a)}</div>
              </li>
            ))}
            {finished && <li className="final">✓ finished, model wrote the summary</li>}
          </ol>
        </aside>
      </main>

      <footer className="foot">
        Day 20 of 30 Days of AI Agents · <a href="https://github.com/obiokoye/meeting-actions-agent">source on GitHub</a>
      </footer>
    </div>
  );
}
