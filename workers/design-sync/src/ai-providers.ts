/**
 * The network half of the premium AI features: one call to Claude, one to
 * ElevenLabs. Everything about what is asked and what is accepted back lives
 * in `ai-advisor.ts`; this file only moves bytes and turns provider failures
 * into messages a customer can read.
 *
 * Every function here throws on failure. Callers run inside `runMetered`,
 * which turns a throw into a points refund.
 */
import Anthropic from '@anthropic-ai/sdk';
import { CLAUDE_MODEL, TTS_MODEL } from './ai-advisor';

interface ClaudeJsonRequest {
  system: string;
  user: string;
  /** Base64 JPEG payload, already validated by `planImageBase64`. */
  imageBase64?: string;
  schema: Record<string, unknown>;
  maxTokens: number;
  /** Defaults to CLAUDE_MODEL. A feature on another model is priced from that model's rates. */
  model?: string;
  /** What to say when the answer did not fit. Defaults to "please try again". */
  tooLongMessage?: string;
  /** Defaults to low: most of these are short writing tasks. Planning a
   *  home is not, and asks for medium. */
  effort?: 'low' | 'medium';
  /** One attempt, this long. Defaults to 50 seconds. */
  timeoutMs?: number;
  /** Called once with the token usage of the reply, before its contents are
   *  checked, so a call that is later refunded is still counted. */
  onUsage?: (usage: ClaudeUsage) => void;
}

/** Tokens one call actually used, for checking a feature's real cost. */
export interface ClaudeUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  stopReason: string | null;
}

/**
 * One structured-output request. Returns the parsed JSON object; the caller
 * validates its contents.
 *
 * No refusal fallback is configured on purpose. A fallback re-runs the request
 * on another model at that model's rates, which would make the worst-case cost
 * of a call depend on which model answered -- and the points price is computed
 * from one model's rates (G1). A declined request is simply refunded.
 */
export async function claudeJson(apiKey: string, request: ClaudeJsonRequest): Promise<unknown> {
  // No automatic retries: the SDK retries timeouts too, which would double the
  // wall-clock ceiling. The app waits 90s for these routes; one 50s attempt
  // (plus up to 30s of narration for a tour) fails early enough that the
  // refund reaches the customer before the app gives up on the request.
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: request.timeoutMs ?? 50_000 });
  const content: Anthropic.ContentBlockParam[] = [];
  if (request.imageBase64) {
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: request.imageBase64 } });
  }
  content.push({ type: 'text', text: request.user });

  let response: Anthropic.Message;
  try {
    response = await client.messages.create({
      model: request.model ?? CLAUDE_MODEL,
      max_tokens: request.maxTokens,
      system: request.system,
      // Thinking is always on for these models and is controlled by effort,
      // which also decides how much of max_tokens the thinking may use.
      output_config: { effort: request.effort ?? 'low', format: { type: 'json_schema', schema: request.schema } },
      messages: [{ role: 'user', content }],
    });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) {
      throw new Error('The AI designer is busy right now. Your points were returned; please try again in a minute.', { cause: error });
    }
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      console.error('Claude credentials were rejected', error.status);
      throw new Error('The AI designer is not available right now. Your points were returned.', { cause: error });
    }
    if (error instanceof Anthropic.APIError) {
      console.error('Claude request failed', error.status, error.message);
      throw new Error('The AI designer could not answer. Your points were returned; please try again.', { cause: error });
    }
    throw new Error('The AI designer could not be reached. Your points were returned; please try again.', { cause: error });
  }

  try {
    request.onUsage?.({
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
      cacheReadTokens: response.usage?.cache_read_input_tokens ?? 0,
      cacheWriteTokens: response.usage?.cache_creation_input_tokens ?? 0,
      stopReason: response.stop_reason ?? null,
    });
  } catch {
    /* accounting must never fail the customer's request */
  }

  if (response.stop_reason === 'refusal') {
    throw new Error('The AI designer could not review this plan. Your points were returned.');
  }
  if (response.stop_reason === 'max_tokens') {
    throw new Error(request.tooLongMessage ?? 'The AI designer ran out of room for its answer. Your points were returned; please try again.');
  }
  // Opus 5.6 stops with 'schema_enforcement_failed' (HTTP 200) when its answer would not fit the
  // schema. That answer is thrown away like an unreadable one: the points go back and the customer
  // can try again (a second try can succeed). The SDK's types do not list this stop reason yet.
  if ((response.stop_reason as string | null) === 'schema_enforcement_failed') {
    throw new Error('The AI designer returned an unreadable answer. Your points were returned; please try again.');
  }
  const text = response.content.find((block): block is Anthropic.TextBlock => block.type === 'text')?.text;
  if (!text) throw new Error('The AI designer returned an empty answer. Your points were returned.');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('The AI designer returned an unreadable answer. Your points were returned.');
  }
}

/** Largest narration file accepted back. A 900-character tour at 64 kbps is
 *  well under a megabyte; anything bigger is not what was asked for. */
const MAX_AUDIO_BYTES = 2_000_000;

/** Text to speech. Returns MP3 bytes. */
export async function elevenLabsSpeech(
  apiKey: string,
  voiceId: string,
  text: string,
  languageCode: string,
): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_64`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(30_000),
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: TTS_MODEL, language_code: languageCode }),
      },
    );
  } catch {
    throw new Error('The voice service could not be reached. Your points were returned; please try again.');
  }
  if (!response.ok) {
    console.error('ElevenLabs request failed', response.status);
    throw new Error('The voice service could not record the tour. Your points were returned; please try again.');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 1000 || bytes.length > MAX_AUDIO_BYTES) {
    throw new Error('The voice service returned an unusable recording. Your points were returned.');
  }
  return bytes;
}

/** Base64 without building one enormous argument list for fromCharCode. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * Why a metered AI plan failed, as one fixed label (EXEC cycle 666), stored in
 * ai_usage.outcome next to the refund. Read from the error's class and from the
 * fixed messages this worker throws (claudeJson above, compilePlan in ai-plan.ts);
 * never the customer's text or the model's output.
 */
export const PLAN_FAILURE_LABELS = [
  'timeout', 'unreachable', 'busy', 'unavailable', 'provider_error',
  'refusal', 'max_tokens', 'empty', 'unreadable', 'invalid_plan', 'bad_layout', 'other',
] as const;
export type PlanFailureLabel = typeof PLAN_FAILURE_LABELS[number];
export function planFailureLabel(error: unknown): PlanFailureLabel {
  const cause = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
  if (cause instanceof Anthropic.APIConnectionTimeoutError) return 'timeout';
  if (cause instanceof Anthropic.APIConnectionError) return 'unreachable';
  if (cause instanceof Anthropic.RateLimitError) return 'busy';
  if (cause instanceof Anthropic.AuthenticationError || cause instanceof Anthropic.PermissionDeniedError) return 'unavailable';
  if (cause instanceof Anthropic.APIError) return 'provider_error';
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('The AI designer could not be reached')) return 'unreachable';
  if (message.startsWith('The AI designer could not review')) return 'refusal';
  if (message.startsWith('The AI designer ran out of room')) return 'max_tokens';
  if (message.startsWith('The AI designer returned an empty answer')) return 'empty';
  if (message.startsWith('The AI designer returned an unreadable answer')) return 'unreadable';
  if (message.startsWith('The AI planner returned a plan that could not be read')) return 'invalid_plan';
  if (message.startsWith('The AI planner returned a layout that does not work')) return 'bad_layout';
  return 'other';
}

/**
 * For an 'unavailable' failure only: the provider's status and the Cloudflare
 * location that made the call, as `provider_403:HKG` (EXEC, 24 Dec 2026). 17
 * calls were refused in two bursts while others went through on the same key;
 * this shows whether the refusals share a place. Stored in ai_usage.stop_reason,
 * which is empty when no reply came back. The location is a data centre's airport
 * code, not the customer's address; anything else is written as `unknown`.
 */
export function unavailableDetail(error: unknown, colo: unknown): string | null {
  if (planFailureLabel(error) !== 'unavailable') return null;
  const status = ((error as { cause?: { status?: unknown } }).cause)?.status;
  const place = typeof colo === 'string' && /^[A-Z]{3}$/.test(colo) ? colo : 'unknown';
  return `provider_${status === 401 || status === 403 ? status : 'other'}:${place}`;
}

/** One turn of a plain-text conversation (the owner dashboard's Ask box). */
export interface ClaudeTextTurn { role: 'user' | 'assistant'; text: string }

/**
 * A plain-text answer for the owner dashboard's Ask box (owner-ask.ts). Not
 * metered: only the owner can reach it. Unlike the customer features above,
 * refusals fall back server-side ("default" routing), because nothing here is
 * priced in points; the owner just gets an answer.
 */
export async function claudeText(
  apiKey: string,
  request: { system: string; messages: ClaudeTextTurn[]; maxTokens?: number; timeoutMs?: number },
): Promise<string> {
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: request.timeoutMs ?? 100_000 });
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: request.maxTokens ?? 16_000,
      system: request.system,
      // Thinking is always on for this model; effort sets how hard it thinks.
      output_config: { effort: 'high' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: request.messages.map((m) => ({ role: m.role, content: m.text })),
    });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) throw new Error('Claude is busy right now. Try again in a minute.', { cause: error });
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      console.error('Claude credentials were rejected', error.status);
      throw new Error('The server\'s Claude key was rejected.', { cause: error });
    }
    if (error instanceof Anthropic.APIError) {
      console.error('Claude request failed', error.status, error.message);
      throw new Error('Claude could not answer. Try again.', { cause: error });
    }
    throw new Error('Claude could not be reached. Try again.', { cause: error });
  }
  if (response.stop_reason === 'refusal') throw new Error('Claude declined to answer that question.');
  const text = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim();
  if (!text) throw new Error('Claude returned an empty answer. Try again.');
  return response.stop_reason === 'max_tokens' ? `${text}\n\n(The answer was cut off; ask for the rest.)` : text;
}
