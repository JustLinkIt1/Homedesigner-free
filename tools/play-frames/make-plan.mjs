// Draws the floor plan used for the "Import a plan" frame: a plain-line plan we
// made ourselves (no third-party drawing). node make-plan.mjs -> own-plan.png
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const W = 1200;
const H = 900;
// Walls as [x1,y1,x2,y2] in px (1 px = 1 cm at the dialog's default 12 m width).
const outer = [[100, 100, 1100, 100], [1100, 100, 1100, 800], [1100, 800, 100, 800], [100, 800, 100, 100]];
const inner = [
  [620, 100, 620, 300], [620, 400, 620, 480], // living | kitchen, door gap 300-400
  [620, 480, 1100, 480], // kitchen / bedroom
  [100, 480, 250, 480], [350, 480, 620, 480], // living / hall, door gap 250-350
  [420, 480, 420, 600], [420, 700, 420, 800], // hall | bath, door gap 600-700
  [760, 480, 760, 560], [760, 660, 760, 800], // bath | bedroom, door gap 560-660
];
const line = (walls, sw) =>
  walls
    .map(([a, b, c, d]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#111" stroke-width="${sw}" stroke-linecap="square"/>`)
    .join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#fff"/>${line(outer, 16)}${line(inner, 10)}</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(`<body style="margin:0">${svg}</body>`);
await page.screenshot({ path: join(here, 'own-plan.png') });
await browser.close();
console.log('wrote own-plan.png');
