/**
 * HomeDesigner inside an assistant (ChatGPT and any other MCP client).
 *
 * The assistant plans the rooms, this server turns that into exact walls, and
 * a window in the conversation shows the result in 2D and 3D. The server keeps
 * nothing: no database, no accounts, no logs of what people ask for. The plan
 * travels in the answer itself, and in the link that opens it in the editor.
 */
import { packPlan } from '../../../src/lib/planLink';
import { dress } from './interior';
import { kitchenPlan } from './kitchen';
import { describe, designedPlan, measuredPlan, PlanProblem, type Drawn } from './plan';
import { DESIGN_INPUT, KITCHEN_INPUT, MEASURED_INPUT, PLAN_OUTPUT } from './schema';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Where this server is reached, e.g. https://chatgpt.homedesignerapp.com */
  PUBLIC_ORIGIN: string;
  /** Changes with every build of the window, so hosts do not show an old one. */
  WIDGET_VERSION: string;
  /** The one-time text OpenAI asks for to prove who owns the address. */
  OPENAI_CHALLENGE?: string;
}

type Json = Record<string, unknown>;
interface Call { jsonrpc?: string; id?: string | number | null; method?: string; params?: Json }

const APP = 'https://homedesignerapp.com';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_BODY = 100_000;
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id',
  'access-control-max-age': '86400',
};

const INSTRUCTIONS = [
  'HomeDesigner draws floor plans that people can look at in 2D, turn around in 3D and walk through. In the window they can also move furniture, paint walls and floors, and change a kitchen: its shape, fronts, worktop, handles, appliances and island. Saving and exporting happen in the HomeDesigner app, which the window opens with the design in it.',
  'Use design_floor_plan for a home that does not exist yet, planned from a description.',
  'Use redraw_floor_plan when the person already has a plan (a picture, a scan, a sketch or a list of room sizes) and wants it in 3D.',
  'Use design_kitchen for a kitchen on its own. For the kitchen of a home drawn here, send kitchen with the home instead, so that the home stays.',
  'To change a plan, call the same tool again with the complete plan including the change, and keep the ids and names of the rooms that stay.',
  'Restyling works the same way: when someone wants other beds, another sofa, other floors or wall colours, or a more modern look, call the tool again with the same rooms and an interior. Repeat the interior and the kitchen chosen earlier, or they go back to the usual ones. If the window reports the kitchen as the person changed it there, start from that one.',
  'The design on screen only changes when a tool is called and answers. Never word a suggestion as if it had been done. Whenever you give ideas for a drawn plan without calling a tool, include the sentence that nothing on the design has changed yet. If a wish is outside what interior offers (other furniture models, curtains, lamps, decoration), say first and plainly that the design has not changed, then offer what can be changed here, or say that they can place it themselves in the HomeDesigner app.',
  'After a change, name only what the answer lists as done. Furniture moved or walls painted by hand in the window are not part of a new drawing; say so before redrawing if they mention having done that.',
  'The window shows the plan, so do not list every room again. Mention what matters: how it is arranged, anything in remarks, and one or two things worth changing.',
].join(' ');

const DESIGN_HELP = [
  'Use this when someone wants a floor plan for a home, flat, cabin or extension that does not exist yet, or wants to change or restyle one made with this tool (rooms, beds, sofa, floors, wall colours). Draws it to scale with walls, doors, windows and furniture, and shows it in 2D and in 3D that can be walked through.',
  'People ask for this directly ("draw me a floor plan for a 3-bedroom house") or by describing the need: a plot and a budget of square metres, a layout for a cabin or a granny flat, how an extension or a loft could be divided, how rooms could fit on two floors. Do not use it for general advice about building or decorating when no plan was made here, for pictures of houses that need no plan, or for permits and structural questions.',
  'How to describe the plan: look down on the building with the street at the bottom. Each floor is a rectangle that you divide. A "row" lays its parts side by side from left to right and each size is a width in metres. A "column" stacks its parts from the back (top) to the front (bottom) and each size is a depth. A part is one room, or another row or column that divides it further, up to three levels. Sizes in a row or column should add up to the space they fill; they are rescaled to fit exactly.',
  'Example: a column of [a row of three bedrooms and a bathroom, size 4], [a hallway, size 1.2], [a row of living room, kitchen, entrance hall, size 3.8] gives a hallway that touches every room.',
  'Every room must be reachable from the entrance through a hallway or living space, never through a bedroom or bathroom. Bedrooms, living rooms and kitchens need an outside wall. Typical sizes in square metres: bedroom 9 to 14, main bedroom up to 18, bathroom 4 to 7, toilet 1.5 to 2.5, kitchen 8 to 14, living room 18 to 30; hallways 1.1 to 1.4 m wide; single garage 3 x 6 m.',
  'With more than one floor, put a stairwell of at least 1.2 x 3 m in the same place on each floor, opening onto a hallway or living space. The front door and the windows are added for you.',
].join('\n\n');

const REDRAW_HELP = [
  'Use this when someone already has a floor plan, as a picture, scan, listing, hand drawing or list of room sizes, and wants to see it in 3D or as a clean drawing, or wants to change or restyle one made with this tool (rooms, beds, sofa, floors, wall colours).',
  'People ask for this directly ("turn this floor plan into 3D") or by describing the need: seeing how a flat from a listing feels, checking a sketch with measurements, walking through a home before buying or renovating. Do not use it for photos of rooms or of the outside of a house, for maps, or for diagrams that are not floor plans. When no plan or sizes exist yet, use design_floor_plan.',
  'Read the plan yourself first, then give every room as a rectangle in metres measured from the top left corner of the building: x and y of its top left corner, width and depth. Include halls, bathrooms and closets, so that no gaps are left between rooms. Convert feet to metres (1 ft = 0.3048 m). Use the written sizes; where some are missing, work them out from the ones that are given.',
  'Rooms may not overlap. Small gaps up to 0.3 m between neighbours are read as the wall between them. Split an L-shaped room into two rooms joined by an "open" door. List the doors, windows and the front door as the plan shows them.',
  'If the plan shows no sizes at all, ask for one real measurement before calling this. Say which sizes you estimated.',
].join('\n\n');

const KITCHEN_HELP = [
  'Use this when someone wants to plan, redo or compare a kitchen as a room of its own, or wants to change one made with this tool. Fits real units into the room to scale: base and wall cabinets, corner units, sink, hob, oven, fridge, dishwasher, worktop, island or table. Shows it in 2D and 3D, where the person can change it further.',
  'People ask for this directly ("design an L-shaped kitchen for 3.6 by 3 metres") or by describing the need: whether an island fits, how to get more worktop in a narrow kitchen, how green fronts with an oak worktop would look in their room. Do not use it for recipes, for choosing or repairing appliances, for what a kitchen costs, or for general kitchen advice when no room is being planned. When the kitchen belongs to a home drawn here, use the tool that drew the home and send kitchen.',
  'Look down on the room: width runs left to right, depth from top to bottom. Give the inside size in metres (1 ft = 0.3048 m) and every door and window that is known. If the person gave no size at all, ask for the width and depth. The units are placed for you: the sink under a window where it can be, the hob away from it, the fridge at an outer end, doors and windows kept clear.',
  'To change the kitchen, call this again with the same room and everything chosen so far plus the change. The answer lists what was really fitted and, in remarks, what had no room.',
].join('\n\n');

const widgetUri = (env: Env) => `ui://homedesigner/plan-${env.WIDGET_VERSION}.html`;

function tools(env: Env): Json[] {
  const shared = {
    outputSchema: PLAN_OUTPUT,
    // Drawing a plan changes nothing anywhere and reaches nothing outside.
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    securitySchemes: [{ type: 'noauth' }],
  };
  const meta = (invoking: string, invoked: string) => ({
    ui: { resourceUri: widgetUri(env) },
    'openai/outputTemplate': widgetUri(env),
    'openai/toolInvocation/invoking': invoking,
    'openai/toolInvocation/invoked': invoked,
    securitySchemes: [{ type: 'noauth' }],
  });
  return [
    { name: 'design_floor_plan', title: 'Design a floor plan', description: DESIGN_HELP, inputSchema: DESIGN_INPUT, ...shared, _meta: meta('Drawing the plan…', 'Plan ready') },
    { name: 'redraw_floor_plan', title: 'Turn an existing floor plan into 3D', description: REDRAW_HELP, inputSchema: MEASURED_INPUT, ...shared, _meta: meta('Building the plan in 3D…', 'Plan ready') },
    { name: 'design_kitchen', title: 'Design a kitchen', description: KITCHEN_HELP, inputSchema: KITCHEN_INPUT, ...shared, _meta: meta('Fitting the kitchen…', 'Kitchen ready') },
  ];
}

const DRAW: Record<string, (input: Json) => Drawn> = { design_floor_plan: designedPlan, redraw_floor_plan: measuredPlan, design_kitchen: kitchenPlan };

async function callTool(params: Json): Promise<Json> {
  const draw = Object.hasOwn(DRAW, String(params.name)) ? DRAW[String(params.name)] : undefined;
  if (!draw) throw new RpcError(-32602, `Unknown tool: ${String(params.name).slice(0, 60)}`);
  try {
    const input = (params.arguments ?? {}) as Json;
    const drawn = draw(input);
    const alone = params.name === 'design_kitchen';
    const look = dress(drawn, alone ? { rooms: [{ room: 'kitchen', floor: input.floor, walls: input.walls }] } : input.interior, alone ? input.kitchen ?? {} : input.kitchen);
    const said = describe({ ...drawn, remarks: [...drawn.remarks, ...look.remarks] }, look.rooms, look.kitchen);
    const packed = await packPlan({ blueprint: drawn.plan, units: drawn.units, changes: look.changes ?? undefined });
    return {
      structuredContent: said,
      content: [{
        type: 'text',
        text: `"${said.title}" is drawn and shown to the person in 2D and 3D: ${said.floors.length === 1 ? 'one floor' : `${said.floors.length} floors`}, ${said.total_area} ${said.units.split(' and ')[1]} in total.${look.done.length ? ` In it now: ${look.done.join('; ')}.` : ''} Nothing else about the interior was changed.${said.remarks.length ? ` Check: ${said.remarks.join(' ')}` : ''}`,
      }],
      // Only the window sees this: the exact plan, packed.
      _meta: { plan: packed },
    };
  } catch (error) {
    if (!(error instanceof PlanProblem)) throw error;
    return { isError: true, content: [{ type: 'text', text: `${error.message} Correct the plan and call the tool again.` }] };
  }
}

async function readResource(params: Json, env: Env): Promise<Json> {
  const uri = String(params.uri);
  // An older conversation may still ask for an older window: it gets this one.
  if (!/^ui:\/\/homedesigner\/plan-[\w-]+\.html$/.test(uri)) throw new RpcError(-32002, 'Resource not found');
  const page = await env.ASSETS.fetch(new Request(`${env.PUBLIC_ORIGIN}/window/index.html`));
  if (!page.ok) throw new Error(`window page: ${page.status}`);
  return { contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: await page.text(), _meta: widgetMeta(env) }] };
}

const widgetMeta = (env: Env): Json => ({
  ui: {
    prefersBorder: true,
    domain: env.PUBLIC_ORIGIN,
    // The window may load its own files from this server and nothing else.
    csp: { connectDomains: [env.PUBLIC_ORIGIN], resourceDomains: [env.PUBLIC_ORIGIN] },
  },
  'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'] },
  'openai/widgetDescription': 'Shows the floor plan in 2D and 3D. The person can turn it, walk through it, move furniture, paint walls and floors, choose the shape, fronts and worktop of the kitchen, and open it in the HomeDesigner app to save or export it.',
  'openai/widgetPrefersBorder': true,
  'openai/widgetDomain': env.PUBLIC_ORIGIN,
  'openai/widgetCSP': { connect_domains: [env.PUBLIC_ORIGIN], resource_domains: [env.PUBLIC_ORIGIN], redirect_domains: [APP] },
});

class RpcError extends Error { constructor(readonly code: number, message: string) { super(message); } }

async function answer(call: Call, env: Env): Promise<Json | null> {
  const params = (call.params && typeof call.params === 'object' ? call.params : {}) as Json;
  switch (call.method) {
    case 'initialize': {
      const asked = String(params.protocolVersion);
      return {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'homedesigner', title: 'HomeDesigner', version: env.WIDGET_VERSION, websiteUrl: APP },
        instructions: INSTRUCTIONS,
      };
    }
    case 'ping': return {};
    case 'tools/list': return { tools: tools(env) };
    case 'tools/call': return callTool(params);
    case 'resources/list': return { resources: [{ uri: widgetUri(env), name: 'Floor plan window', mimeType: 'text/html;profile=mcp-app', _meta: widgetMeta(env) }] };
    case 'resources/templates/list': return { resourceTemplates: [] };
    case 'resources/read': return readResource(params, env);
    default: throw new RpcError(-32601, 'Method not found');
  }
}

async function handle(call: Call, env: Env): Promise<Json | null> {
  if (!call || typeof call !== 'object' || call.jsonrpc !== '2.0') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  // No id: a notification, or an answer to something we never asked.
  if (call.id === undefined || call.id === null || typeof call.method !== 'string') return null;
  try {
    return { jsonrpc: '2.0', id: call.id, result: await answer(call, env) };
  } catch (error) {
    if (error instanceof RpcError) return { jsonrpc: '2.0', id: call.id, error: { code: error.code, message: error.message } };
    // The name only: a message could quote what someone wrote.
    console.error('request failed', call.method.slice(0, 40), error instanceof Error ? error.name : 'unknown');
    return { jsonrpc: '2.0', id: call.id, error: { code: -32603, message: 'Something went wrong. Please try again.' } };
  }
}

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { ...CORS, 'cache-control': 'no-store' } });
const rpcFailure = (status: number, code: number, message: string) => reply({ jsonrpc: '2.0', id: null, error: { code, message } }, status);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/mcp') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method !== 'POST') return new Response('Use POST.', { status: 405, headers: { ...CORS, allow: 'POST, OPTIONS' } });
      if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return rpcFailure(413, -32600, 'Request too large');
      const text = await request.text();
      if (text.length > MAX_BODY) return rpcFailure(413, -32600, 'Request too large');
      let body: unknown;
      try { body = JSON.parse(text); } catch { return rpcFailure(400, -32700, 'Not valid JSON'); }
      if (Array.isArray(body)) {
        if (body.length < 1 || body.length > 10) return rpcFailure(400, -32600, 'Invalid request');
        const results = (await Promise.all(body.map((call) => handle(call as Call, env)))).filter(Boolean);
        return results.length ? reply(results) : new Response(null, { status: 202, headers: CORS });
      }
      const result = await handle(body as Call, env);
      return result ? reply(result) : new Response(null, { status: 202, headers: CORS });
    }
    if (pathname === '/.well-known/openai-apps-challenge' && env.OPENAI_CHALLENGE) {
      return new Response(env.OPENAI_CHALLENGE, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    if (pathname === '/') return Response.redirect(`${APP}/`, 302);
    return new Response('Not found', { status: 404 });
  },
};
