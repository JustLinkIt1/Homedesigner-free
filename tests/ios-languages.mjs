// The iPhone app declares every language it speaks. iOS reports the phone's
// language to the app only when the app declares it, and the App Store page
// lists what is declared.
//   node tests/ios-languages.mjs
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures += 1; };

// Our Chinese is Simplified, so only that script is declared.
const APPLE = { zh: 'zh-Hans' };
const ours = [...read('src/locales/index.ts').matchAll(/\{ code: '([a-z]+)'/g)].map((m) => APPLE[m[1]] ?? m[1]).sort();
const plist = read('ios/App/App/Info.plist');
const declared = [...(/<key>CFBundleLocalizations<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist)?.[1] ?? '').matchAll(/<string>(.*?)<\/string>/g)].map((m) => m[1]).sort();
check(`the app has 13 languages (${ours.length})`, ours.length >= 13);
check('Info.plist declares exactly the languages of the app', declared.join() === ours.join());
const known = (/knownRegions = \(([\s\S]*?)\);/.exec(read('ios/App/App.xcodeproj/project.pbxproj'))?.[1] ?? '').split(',').map((s) => s.trim().replace(/"/g, '')).filter((s) => s && s !== 'Base').sort();
check('and so does the Xcode project', known.join() === ours.join());
check('English stays the fallback', /<key>CFBundleDevelopmentRegion<\/key>\s*<string>en<\/string>/.test(plist));
check('the Chinese file says Simplified', read('src/locales/zh.ts').startsWith('// Chinese (Simplified)'));

if (failures) { console.error(`\n${failures} failed`); process.exit(1); }
console.log('\nAll passed');
