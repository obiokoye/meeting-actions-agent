import OpenAI from "openai";
import { DemoClient } from "./fake-llm";
import type { CompletionRequest, CompletionResponse, LLMClient } from "./types";

export interface ProviderInfo {
  name: string;
  keyEnv: string;
  baseURL?: string;
  defaultModel: string;
}

/** Every provider is reached through its OpenAI-compatible endpoint, so one client covers all four. */
export const PROVIDERS: Record<string, ProviderInfo> = {
  gemini: {
    name: "gemini",
    keyEnv: "GEMINI_API_KEY",
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    defaultModel: "gemini-2.5-flash",
  },
  groq: {
    name: "groq",
    keyEnv: "GROQ_API_KEY",
    baseURL: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
  },
  openai: { name: "openai", keyEnv: "OPENAI_API_KEY", defaultModel: "gpt-4o-mini" },
  anthropic: {
    name: "anthropic",
    keyEnv: "ANTHROPIC_API_KEY",
    baseURL: "https://api.anthropic.com/v1/",
    defaultModel: "claude-haiku-4-5",
  },
};

export interface ResolvedConfig {
  mode: "demo" | "live";
  provider: string;
  model: string;
  apiKey?: string;
  baseURL?: string;
}

type Env = Record<string, string | undefined>;

export function resolveConfig(env: Env = process.env): ResolvedConfig {
  const info = PROVIDERS[(env.LLM_PROVIDER ?? "gemini").toLowerCase()] ?? PROVIDERS.gemini!;
  const apiKey = env[info.keyEnv]?.trim();
  const demo = env.DEMO_MODE?.toLowerCase() === "true" || !apiKey;
  if (demo) return { mode: "demo", provider: "demo", model: "scripted" };
  return {
    mode: "live",
    provider: info.name,
    model: env.LLM_MODEL?.trim() || info.defaultModel,
    apiKey,
    baseURL: info.baseURL,
  };
}

class OpenAICompatibleClient implements LLMClient {
  private readonly client: OpenAI;

  constructor(apiKey: string, baseURL?: string) {
    this.client = new OpenAI({ apiKey, baseURL });
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const res = await this.client.chat.completions.create({
      model: request.model,
      // Our ChatMessage type is the OpenAI wire format.
      messages: request.messages as OpenAI.Chat.Completions.ChatCompletionMessageParam[],
      tools: request.tools,
      temperature: 0,
    });
    const msg = res.choices[0]?.message;
    return {
      content: msg?.content ?? null,
      tool_calls: (msg?.tool_calls ?? [])
        .filter((c) => c.type === "function")
        .map((c) => ({ id: c.id, type: "function" as const, function: { name: c.function.name, arguments: c.function.arguments } })),
    };
  }
}

export function createClient(config: ResolvedConfig): LLMClient {
  if (config.mode === "demo" || !config.apiKey) return new DemoClient();
  return new OpenAICompatibleClient(config.apiKey, config.baseURL);
}
