/** What a tool call becomes: a drawn home or kitchen, packed for a link.
 *  For the website's chat (design-sync/src/design-chat.ts, through drawing.js). */
import { packPlan } from '../../../src/lib/planLink';
import { dress } from './interior';
import { kitchenPlan } from './kitchen';
import { describe, designedPlan, PlanProblem } from './plan';

export { PlanProblem };
export { DESIGN_INPUT, KITCHEN_INPUT } from './schema';

export async function draw(tool: 'design_home' | 'design_kitchen', args: Record<string, unknown>): Promise<{ plan: string; notes: string[] }> {
  const alone = tool === 'design_kitchen';
  const drawn = alone ? kitchenPlan(args) : designedPlan(args);
  const look = dress(drawn, alone ? { rooms: [{ room: 'kitchen', floor: args.floor, walls: args.walls }] } : args.interior, alone ? args.kitchen ?? {} : args.kitchen);
  const { remarks } = describe({ ...drawn, remarks: [...drawn.remarks, ...look.remarks] }, look.rooms, look.kitchen);
  return { plan: await packPlan({ blueprint: drawn.plan as Parameters<typeof packPlan>[0]['blueprint'], units: drawn.units, changes: look.changes ?? undefined }), notes: remarks };
}
