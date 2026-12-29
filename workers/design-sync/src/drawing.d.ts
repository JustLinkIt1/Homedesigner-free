type Json = Record<string, unknown>;
export const DESIGN_INPUT: Json;
export const KITCHEN_INPUT: Json;
/** Something Claude can correct by sending the design again. */
export class PlanProblem extends Error {}
/** `plan` is the packed plan of a #plan= link (src/lib/planLink.ts). */
export function draw(tool: 'design_home' | 'design_kitchen', args: Json): Promise<{ plan: string; notes: string[] }>;
