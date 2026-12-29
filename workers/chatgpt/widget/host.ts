// Talking to the conversation this window sits in.
//
// Two ways, tried together: the open MCP Apps messages (postMessage), which
// every host speaks, and ChatGPT's own window.openai, which has a few extras.

type Json = Record<string, unknown>;
interface OpenAi {
  toolResponseMetadata?: Json; displayMode?: string; maxHeight?: number; theme?: string;
  openExternal?: (o: { href: string; redirectUrl?: false }) => unknown;
  requestDisplayMode?: (o: { mode: string }) => Promise<{ mode?: string }>;
  notifyIntrinsicHeight?: (height: number) => unknown;
}
const openai = () => (window as unknown as { openai?: OpenAi }).openai;

export interface HostState { packed: string | null; failed: boolean; mode: string; theme: 'light' | 'dark'; maxHeight: number | null; modes: string[] | null; app: string }
let state: HostState = { packed: null, failed: false, mode: 'inline', theme: 'light', maxHeight: null, modes: null, app: 'https://homedesignerapp.com/app/?ref=chatgpt-plugin' };
const listeners = new Set<() => void>();
const set = (patch: Partial<HostState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const hostState = () => state;
export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** A page of our own around the window (src/chat): it hands over the plan
 *  itself, and nothing is posted to a conversation. */
let page: { open: (url: string) => void; tell: (text: string) => void } | null = null;
export function drive(around: NonNullable<typeof page>, patch: Partial<HostState>): void { page = around; set(patch); }
export function showPlan(packed: string): void { set({ packed }); }

let nextId = 1;
const waiting = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
const post = (message: Json) => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
function request(method: string, params: Json, patience = 4000): Promise<Json> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    setTimeout(() => { if (waiting.delete(id)) reject(new Error(`${method}: no answer`)); }, patience);
    post({ id, method, params });
  });
}

function takeContext(context: Json | undefined) {
  if (!context) return;
  const box = context.containerDimensions as { maxHeight?: number; height?: number } | undefined;
  set({
    ...(typeof context.displayMode === 'string' ? { mode: context.displayMode } : {}),
    ...(context.theme === 'dark' || context.theme === 'light' ? { theme: context.theme } : {}),
    ...(Array.isArray(context.availableDisplayModes) ? { modes: context.availableDisplayModes as string[] } : {}),
    ...(box ? { maxHeight: box.maxHeight ?? box.height ?? null } : {}),
  });
}
function takeResult(result: Json | undefined) {
  const packed = (result?._meta as Json | undefined)?.plan;
  if (typeof packed === 'string') set({ packed, failed: false });
  else if (result && !state.packed) set({ failed: true });
}
function takeGlobals() {
  const o = openai();
  if (!o) return;
  const packed = o.toolResponseMetadata?.plan;
  set({
    ...(typeof packed === 'string' ? { packed, failed: false } : {}),
    ...(o.displayMode ? { mode: o.displayMode } : {}),
    ...(o.theme === 'dark' || o.theme === 'light' ? { theme: o.theme } : {}),
    ...(typeof o.maxHeight === 'number' ? { maxHeight: o.maxHeight } : {}),
  });
}

export function connect(): void {
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const m = event.data as { jsonrpc?: string; id?: number; method?: string; params?: Json; result?: Json; error?: { message?: string } } | null;
    if (!m || m.jsonrpc !== '2.0') return;
    if (m.method) {
      if (m.method === 'ui/notifications/tool-result') takeResult(m.params);
      else if (m.method === 'ui/notifications/host-context-changed') takeContext(m.params);
      else if (m.id !== undefined) post({ id: m.id, result: {} }); // ping, ui/resource-teardown
      return;
    }
    const waiter = m.id !== undefined ? waiting.get(m.id) : undefined;
    if (!waiter) return;
    waiting.delete(m.id!);
    if (m.error) waiter.reject(new Error(m.error.message ?? 'refused')); else waiter.resolve(m.result ?? {});
  });
  window.addEventListener('openai:set_globals', takeGlobals);
  takeGlobals();
  const info = { name: 'HomeDesigner', version: '1.0.0' };
  void request('ui/initialize', {
    protocolVersion: '2026-01-26', appInfo: info, clientInfo: info,
    appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] }, capabilities: {},
  }, 10_000).then((result) => {
    takeContext(result.hostContext as Json | undefined);
    post({ method: 'ui/notifications/initialized', params: {} });
  }).catch(() => { /* a host that only offers window.openai */ });
}

export async function openLink(url: string): Promise<void> {
  if (page) { page.open(url); return; }
  const o = openai();
  if (o?.openExternal) { await o.openExternal({ href: url, redirectUrl: false }); return; }
  await request('ui/open-link', { url }).catch(() => { window.open(url, '_blank', 'noopener'); });
}

/** Asks for a size and says which one the window got. */
export async function display(mode: 'inline' | 'fullscreen'): Promise<string> {
  if (page) return state.mode;
  const o = openai();
  try {
    const got = o?.requestDisplayMode ? await o.requestDisplayMode({ mode }) : await request('ui/request-display-mode', { mode });
    const now = typeof got?.mode === 'string' ? got.mode : state.mode;
    set({ mode: now });
    return now;
  } catch { return state.mode; }
}

/** Lets the assistant know what was changed here, for when it draws again. */
export function tellAssistant(text: string): void {
  if (page) { page.tell(text); return; }
  void request('ui/update-model-context', { content: [{ type: 'text', text }] }).catch(() => { /* a host without it */ });
}

export function reportHeight(height: number): void {
  if (page) return;
  openai()?.notifyIntrinsicHeight?.(height);
  post({ method: 'ui/notifications/size-changed', params: { height } });
}
