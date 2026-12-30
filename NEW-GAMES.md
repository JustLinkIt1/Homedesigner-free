# Two more games from this one (notes for Codex)

The owner wants two more **separate apps**, one for boys and one neutral, next to Rainbow Unicorn. Each has its own name, icon,
App Store page, texts and pictures, because each store page has to speak to other families. The six games, levels, languages, voices, medals,
the lock and the parent purchase stay the same. The graphics and some of the sounds change.

Show the owner a picture of the hero, the menu and the icon, and two or three names, before drawing everything.

## Where to work

- One branch per game, both from `claude/unicorn-lock`: `codex/kids-boys` and `codex/kids-neutral`.
- Do not push to `squid/rainbow-unicorn-ios`: a push there uploads Rainbow Unicorn to TestFlight.
- A push to a `codex/kids-*` branch builds with Xcode and runs the purchase tests on a GitHub Mac. Nothing goes to Apple from there.
- `www/index.html` is the whole game (about 85 KB). Do not reformat it, so later fixes can be merged.
- `www/voices/<language>.js` holds the recorded voices (254 lines and about 3 MB per language). Leave these files as they are.
- Put the new drawings and sounds in their own file, `www/look.js`, loaded after the game's own script and before `grownups.js`.
  Then a later fix to the shared game can be merged into all three.

## What makes it an app of its own

| Where | What |
|---|---|
| `capacitor.config.json` | `appId` (for example `com.battlecrew.<name>`), `appName`, background colour |
| `ios/App/App.xcodeproj/project.pbxproj` | `PRODUCT_BUNDLE_IDENTIFIER`, twice, the same as `appId` |
| `ios/App/App/Info.plist` | `CFBundleDisplayName` |
| `ios/App/App/*.lproj/InfoPlist.strings` | the app's name once more for each of the ten languages. Keep every folder: the App Store lists the languages from them |
| `Assets.xcassets/AppIcon.appiconset`, `Splash.imageset` | icon 1024 x 1024 without transparency, start picture |
| `www/index.html` | `<title>`, page colour, `logo()` and the lines that name the unicorn on the page |
| `www/grownups.js` | the address of the privacy page (each game needs its own) |
| the purchase | nothing to change: its id is always `<bundle id>.allgames` |

## Languages

Ten: English (US and UK), Spanish (Latin America), Portuguese (Brazil), French, German, Luxembourgish, Turkish, Indonesian, Vietnamese.
The first start follows the phone. All texts are in `lessons`, `languages` (`index.html`) and `words` (`grownups.js`). A new sentence on the
screen needs all ten; a new spoken sentence needs a recording in each voice file, or the phone's own voice speaks it.
`node tests/languages.mjs` checks that every line is recorded and that everything fits (`LANGS=es,tr` runs a part).

## What to redraw

Nearly everything is drawn by code on the canvas `#sky`, in functions that `look.js` can replace:

| Function | What it draws |
|---|---|
| `pony(X,Y,z,dir)` | the hero from the side (menu, Fly, Colours, Numbers), with its moving legs, wings and tail |
| `backUnicorn(x,y,z,run)` | the hero from behind, running in the piano's rhythm mode |
| `background()` | sky, hills and the four scenes of Fly |
| `castle`, `cloud`, `balloon`, `arch`, `star` | scenery |
| `candy`, `friend` | what the hero collects and meets |
| `logo()` | the title |
| `colors`, `ink`, `gold`, and the colours in the CSS | the palette |

Make each game its own world (hero, places, things to collect, music, icon), not the unicorn in another colour. Apple looks closely at
apps that resemble each other (review guideline 4.3), so the more of its own each one has, the better.

In the Colours game the balloons, or whatever replaces them, must keep the exact colours of `paints`: that is what the child learns.
The reading pictures (`art`, `picture(i)`) must still show their word: a house stays a house.

Sounds: `music([...])` plays the small jingles, `tunes` holds the four background tunes, `tone(n)` is the piano. The recorded voices
do not name the unicorn, but they do say "balloon" and "star": keep those two things, or tell the owner which lines need a new recording.
Use only sounds and pictures we made or may use in a paid app.

## Must stay true

- Fits all sizes, also 320 x 568, sideways phones and iPads.
- No links outside the parents' screen, no accounts, no analytics, nothing loaded from the internet.
- Colours: the child must listen to the word, so the asked colour is never shown on the screen. Clues come late
  (`node tests/clues.mjs` checks both; `GAMES=colours LEVELS=0` runs one part).
- `node tests/lock.mjs <folder>` says "all good" (needs `playwright-core` and Chrome; `PW_FROM=<a package.json next to it>`).
  Look at the pictures it saves.
- `RELEASE.md` lists what each app needs before it goes to Apple. Nothing goes to Apple without the owner's yes.
