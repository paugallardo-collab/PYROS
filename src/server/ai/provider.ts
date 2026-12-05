/** Proveedores de modelo de lenguaje intercambiables (ADR 0009). Ninguno es una API comercial obligatoria:
 * Ollama o cualquier servidor compatible con la API de chat de OpenAI dentro de la red de PYROS (llama.cpp, vLLM). */
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface LLMProvider {
  readonly name: string;
  readonly model: string;
  /** Devuelve el JSON que produce el modelo (sin validar: la validación es responsabilidad del llamador). */
  chatJson(messages: ChatMessage[], options?: {temperature?: number; maxTokens?: number; signal?: AbortSignal}): Promise<unknown>;
  health(): Promise<{ok: boolean; detail: string}>;
}

type Fetch = typeof fetch;
const TIMEOUT_MS = 90_000;

function signalWith(signal?: AbortSignal, ms = TIMEOUT_MS) {
  const t = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([t, signal]) : t;
}

function parseContent(content: unknown): unknown {
  if (typeof content !== 'string') throw new Error('El modelo devolvió una respuesta vacía.');
  try { return JSON.parse(content); } catch { throw new Error('El modelo no devolvió JSON válido.'); }
}

/** Ollama en el servidor de PYROS (`OLLAMA_URL`, por ejemplo http://ollama:11434). */
export class OllamaProvider implements LLMProvider {
  readonly name = 'ollama';
  readonly baseUrl: string;
  readonly model: string;
  private readonly http: Fetch;
  constructor(baseUrl: string, model: string, http: Fetch = fetch) { this.baseUrl = baseUrl; this.model = model; this.http = http; }
  async chatJson(messages: ChatMessage[], options: {temperature?: number; maxTokens?: number; signal?: AbortSignal} = {}) {
    const res = await this.http(`${this.baseUrl}/api/chat`, {
      method: 'POST', redirect: 'error', signal: signalWith(options.signal), headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({model: this.model, stream: false, format: 'json', messages, options: {temperature: options.temperature ?? 0.1, num_predict: options.maxTokens ?? 700}}),
    });
    if (!res.ok) throw new Error(`Ollama respondió ${res.status}.`);
    const body = await res.json() as {message?: {content?: unknown}};
    return parseContent(body.message?.content);
  }
  async health() {
    try {
      const res = await this.http(`${this.baseUrl}/api/tags`, {redirect: 'error', signal: AbortSignal.timeout(3000)});
      if (!res.ok) return {ok: false, detail: `Ollama respondió ${res.status}`};
      const body = await res.json() as {models?: {name?: string}[]};
      const found = (body.models ?? []).some(m => m.name === this.model || m.name === `${this.model}:latest`);
      return found ? {ok: true, detail: `modelo ${this.model} disponible`} : {ok: false, detail: `el modelo ${this.model} no está instalado en el servidor`};
    } catch { return {ok: false, detail: 'Ollama no responde'}; }
  }
}

/** Servidor propio compatible con `/v1/chat/completions` (llama.cpp `llama-server`, vLLM). */
export class OpenAICompatibleProvider implements LLMProvider {
  readonly name = 'openai-compatible';
  readonly baseUrl: string;
  readonly model: string;
  private readonly apiKey: string | null;
  private readonly http: Fetch;
  constructor(baseUrl: string, model: string, apiKey: string | null = null, http: Fetch = fetch) { this.baseUrl = baseUrl; this.model = model; this.apiKey = apiKey; this.http = http; }
  async chatJson(messages: ChatMessage[], options: {temperature?: number; maxTokens?: number; signal?: AbortSignal} = {}) {
    const res = await this.http(`${this.baseUrl}/v1/chat/completions`, {
      method: 'POST', redirect: 'error', signal: signalWith(options.signal),
      headers: {'Content-Type': 'application/json', ...(this.apiKey ? {Authorization: `Bearer ${this.apiKey}`} : {})},
      body: JSON.stringify({model: this.model, messages, temperature: options.temperature ?? 0.1, max_tokens: options.maxTokens ?? 700, response_format: {type: 'json_object'}}),
    });
    if (!res.ok) throw new Error(`El servidor de modelo respondió ${res.status}.`);
    const body = await res.json() as {choices?: {message?: {content?: unknown}}[]};
    return parseContent(body.choices?.[0]?.message?.content);
  }
  async health() {
    try {
      const res = await this.http(`${this.baseUrl}/v1/models`, {redirect: 'error', signal: AbortSignal.timeout(3000), headers: this.apiKey ? {Authorization: `Bearer ${this.apiKey}`} : {}});
      return res.ok ? {ok: true, detail: `servidor de modelo activo (${this.model})`} : {ok: false, detail: `el servidor de modelo respondió ${res.status}`};
    } catch { return {ok: false, detail: 'el servidor de modelo no responde'}; }
  }
}

export interface ProviderConfig { kind: 'ollama' | 'openai-compatible' | 'none'; url: string | null; model: string | null; apiKey: string | null }
export function createProvider(c: ProviderConfig, http: Fetch = fetch): LLMProvider | null {
  if (c.kind === 'none' || !c.url || !c.model) return null;
  return c.kind === 'ollama' ? new OllamaProvider(c.url, c.model, http) : new OpenAICompatibleProvider(c.url, c.model, c.apiKey, http);
}
