// The iPhone and iPad app on wide screens (end of index.css): the selection bar
// floats over the plan, the Room planner button stands clear of the tools. On a
// short iPhone: a piece tapped in the Objects list shows its button. None of it
// can reach the website or Android.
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
// The Objects list on a short iPhone has its own rules; every other one stays wide.
const small = rules.filter((r) => /\.(sidebar\.catalog|catalog-preview)/.test(r.line));
// So do the translated screens on a small iPhone: never English, always narrow.
const words = rules.filter((r) => /:lang\(/.test(r.line));
const wide = rules.filter((r) => !small.includes(r) && !words.includes(r));
check('the rules for longer words are for narrow phones and never for English',
  words.length === 4 && words.every((r) => r.media.includes('(max-width: 430px)') && /:not\(:lang\(en\)\)|:lang\(ja\)/.test(r.line)));
check('each one but the Objects list and those is for screens from 881px only, held either way',
  wide.length > 10 && wide.every((r) => r.media.includes('(min-width: 881px)') && !r.media.includes('orientation')));
check('the Objects list rules are for short phones only',
  small.length > 3 && small.every((r) => /\(max-width: (350|880)px\) and \(max-height: (480|900)px\)/.test(r.media)));
const body = (sel) => { const i = css.indexOf(`${sel} {`); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
const bar = body(':root.ios-app .mobile-selection-dock');
check('the selection bar floats, so it takes no width from the plan', bar.includes('position: absolute'));
check('its right edge is clear of the 300px Properties panel',
  Number(/right: (\d+)px/.exec(bar)?.[1]) >= 300 && css.includes('.sidebar.right {\n  border-right: none;\n  border-left: 1px solid var(--border);\n  width: 300px;'));
const button = body(':root.ios-app .mobile-selection-dock button');
check('its buttons are at least 44px', button.includes('min-width: 44px') && button.includes('min-height: 44px'));
check('Room planner ends above the first tool (14 + 42 < 64)',
  body(':root.ios-app .tool-dock').includes('--dock-top: 64px') && body(':root.ios-app .tool-dock ~ .launch-row').includes('top: 14px'));
check('the row with Room planner and Home style is what the rules move, beside the tools in App.tsx',
  !/ios-app \.tool-dock[^{]*~ \.room-launch/.test(css) && read('src/App.tsx').includes('<div className="launch-row">')
  && /\.launch-row \{[^}]*position: ?absolute/.test(css) && css.includes(':root.ios-app .tool-dock.has-plan ~ .launch-row {'));
check('Home style as an icon only still has its name',
  css.includes(':root.ios-app .tool-dock ~ .launch-row .style-launch span {') && /style-launch" aria-label=\{t\('Home style'\)\}/.test(read('src/components/StylePicker.tsx')));
const several = body(':root.ios-app .mobile-selection-dock.multi-dock');
check('Select several: the bar is as tall as its buttons, not stretched over the plan',
  ['left: auto', 'bottom: auto', 'transform: none'].every((x) => several.includes(x)) && read('src/components/MobileSelectionDock.tsx').includes('mobile-selection-dock multi-dock'));
check('in 3D that bar stands below Room planner and Home style (64 + 42 < 114)',
  body(':root.ios-app .body:not(:has(.tool-dock)) .mobile-selection-dock').includes('top: 114px'));
check('with an imported plan the bar starts after the four columns of tools, as Room planner does (258)',
  body(':root.ios-app .body:has(.tool-dock.has-plan) .mobile-selection-dock').includes('258px') && body(':root.ios-app .tool-dock.has-plan ~ .launch-row').includes('left: 258px'));

const sheet = body(':root.ios-app .sidebar.catalog:has(.catalog-preview)');
check('a tapped piece: the sheet has room for its button above the home bar, and stops below the toolbar',
  sheet.includes('490px + env(safe-area-inset-bottom, 0px)') && sheet.includes('100vh - 58px - env(safe-area-inset-top, 0px)'));
check('its category chips keep their height',
  body(':root.ios-app .sidebar.catalog:has(.catalog-preview) .cat-chips').includes('flex: none'));

check('only the iOS app gets the class', read('src/main.tsx').includes("if (isIosApp()) document.documentElement.classList.add('ios-app');"));
const platform = read('src/lib/platform.ts');
check('the code uses the same limits as the stylesheet', platform.includes("'(min-width: 881px)'"));
check('and only on iOS', platform.includes('propsBesidePlan = (): boolean => isIosApp() &&'));
process.exit(failures ? 1 : 0);
