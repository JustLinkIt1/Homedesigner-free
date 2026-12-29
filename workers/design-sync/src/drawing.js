// The drawing code belongs to the app and speaks of the page, which this
// worker's type check does not know. drawing.d.ts says what comes through here;
// the code itself is checked by workers/chatgpt/tsconfig.json.
export { DESIGN_INPUT, KITCHEN_INPUT, PlanProblem, draw } from '../../chatgpt/src/draw';
