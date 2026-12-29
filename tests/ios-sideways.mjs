// The iPhone and iPad app held sideways (end of index.css): the selection bar
// floats over the plan, the Room planner button stands clear of the tools, and
// none of it can reach the website or Android.
//   node tests/ios-sideways.mjs
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures += 1; };

const css = read('src/index.css').replace(/\/\*[\s\S]*?\*\//g, '');
// Every rule with "ios-app" in its selector, with the @media it stands in.
const rules = [];
let media = '';
for (const line of css.split('\n')) {
  if (line.startsWith('@media')) media = line;
  else if (line.startsWith('}')) media = '';
  if (line.includes('ios-app')) rules.push({ line: line.trim(), media });
}
check('there are iPhone and iPad rules', rules.length > 10);
check('each one starts at :root.ios-app', rules.every((r) => r.line.startsWith(':root.ios-app ')));
check('each one is for sideways screens from 881px only',
  rules.every((r) => r.media.includes('(min-width: 881px) and (orientation: landscape)')));
const body = (sel) => { const i = css.indexOf(`${sel} {`); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
const bar = body(':root.ios-app .mobile-selection-dock');
check('the selection bar floats, so it takes no width from the plan', bar.includes('position: absolute'));
check('its right edge is clear of the 300px Properties panel',
  Number(/right: (\d+)px/.exec(bar)?.[1]) >= 300 && css.includes('.sidebar.right {\n  border-right: none;\n  border-left: 1px solid var(--border);\n  width: 300px;'));
const button = body(':root.ios-app .mobile-selection-dock button');
check('its buttons are at least 44px', button.includes('min-width: 44px') && button.includes('min-height: 44px'));
check('Room planner ends above the first tool (14 + 42 < 64)',
  body(':root.ios-app .tool-dock').includes('--dock-top: 64px') && body(':root.ios-app .tool-dock ~ .room-launch').includes('top: 14px'));

check('only the iOS app gets the class', read('src/main.tsx').includes("if (isIosApp()) document.documentElement.classList.add('ios-app');"));
const platform = read('src/lib/platform.ts');
check('the code uses the same limits as the stylesheet', platform.includes("'(min-width: 881px) and (orientation: landscape)'"));
check('and only on iOS', platform.includes('propsBesidePlan = (): boolean => isIosApp() &&'));
process.exit(failures ? 1 : 0);
