# Other looks for the game (notes for Codex)

Goal from the owner: the same six games in more looks, one that boys may like more and one neutral. Only pictures and
some sounds change. Rules, levels, languages, voices, medals, the lock and the purchase stay as they are.

## One app, not three

Apple's review guideline 4.3(a) says not to create several apps (bundle ids) of the same app, and suggests a single app with
the variations inside. So: one app with three looks, chosen in the menu. The unicorn stays the default. All looks are free and come
with the app; the one purchase stays "Piano, Maths and Reading". Name the looks after what they show (Unicorn, Dragon,
Animals ...), not "boys" or "girls", so every child can pick any of them. Themes are the owner's choice: show pictures first.

## Where to work

- Start from branch `claude/unicorn-lock`, work on `codex/unicorn-looks`. Do not push to `squid/rainbow-unicorn-ios`:
  a push there uploads to TestFlight.
- A push to a branch named `codex/unicorn-*` or `claude/unicorn-*` builds with Xcode and runs the purchase tests on a GitHub Mac.
  Nothing is uploaded from those branches.
- `www/index.html` is the whole game (13 MB, because pictures and 4 languages of recorded voices are inside it as text).
  Open it with a script, not with an editor, and do not reformat it.
- Put each look in its own file, `www/looks/<name>.js`, loaded after the game's own script, like `www/grownups.js`.

## What to redraw

Nearly everything is drawn by code on the canvas `#sky`, in functions a look can replace:

| Function | What it draws |
|---|---|
| `pony(X,Y,z,dir)` | the hero from the side (menu, Fly, Colours, Numbers), with its moving legs, wings and tail |
| `backUnicorn(x,y,z,run)` | the hero from behind, running in the piano's rhythm mode |
| `background()` | sky, hills and the four scenes of Fly |
| `castle`, `cloud`, `balloon`, `arch`, `star` | scenery |
| `candy`, `friend` | what the hero collects and meets |
| `logo()` | the title. "Rainbow Unicorn" is also the app's name, so agree on the title of other looks with the owner |
| `colors`, `ink`, `gold`, and the CSS colours | the palette |

In the Colours game the balloons must keep the exact colours of `paints`: that is what the child learns.
`art` (`picture(i)`) are the reading words: a house stays a house in every look.

Sounds: `music([...])` plays the small jingles, `tunes` holds the four background tunes, `tone(n)` is the piano. A look may
bring its own tunes and jingles. The recorded voices do not name the hero, so they fit every look. Use only sounds and pictures
we made or may use in a paid app.

## Must stay true

- The look is chosen on the menu and kept in `localStorage` as `unicorn-look`. It must fit all sizes, also 320 x 568, sideways phones and iPads.
- No links, no accounts, no analytics, no loading from the internet: the game is for the Kids category and collects nothing.
- Do not touch `www/grownups.js`, `ios/App/App/Unlock.swift` or the product id `com.battlecrew.rainbowunicorn.allgames`.
- `node tests/lock.mjs <folder>` must say "all good" in every look (needs `playwright-core` and Chrome;
  `PW_FROM=<path to a package.json next to it>` points to it), and the pictures it saves need a look.
