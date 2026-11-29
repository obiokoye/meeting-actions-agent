export type Priority = "high" | "medium" | "low";

export interface ActionItem {
  id: string;
  task: string;
  owner: string;
  /** ISO date (YYYY-MM-DD) or null when nobody committed to a date. */
  dueDate: string | null;
  /** The words used in the meeting, e.g. "by Friday". */
  dueLabel: string | null;
  priority: Priority;
  /** Exact words from the transcript that justify this item. */
  quote: string;
}

/** OpenAI-style chat message (the subset this app uses). */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ToolSchema {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  tools: ToolSchema[];
}

export interface CompletionResponse {
  content: string | null;
  tool_calls: ToolCall[];
}

/** Anything that can answer a chat completion: the real OpenAI-compatible client or a fake. */
export interface LLMClient {
  complete(request: CompletionRequest): Promise<CompletionResponse>;
}

/** Events streamed from the API route to the browser, one JSON object per line. */
export type AgentEvent =
  | { type: "start"; mode: "demo" | "live"; provider: string; model: string; speakers: string[] }
  | { type: "tool_call"; id: string; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; id: string; name: string; ok: boolean; result: Record<string, unknown> }
  | { type: "item"; item: ActionItem }
  | { type: "summary"; text: string }
  | { type: "error"; message: string }
  | { type: "done"; items: ActionItem[]; steps: number };
