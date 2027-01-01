# Google Play policy compliance audit

Audited 2026-07-17 at v1.0.50 (versionCode 10050); sections 2 and 3 and the action items were corrected on 2026-11-22 (v1.22.43) after the Data safety review. Following the three domains
of Google's `play-policy-insights` skill (permissions/API hygiene, user
accounts & identity, data safety & privacy). Re-audit when adding any SDK,
permission, login system, analytics, or ads.

## Verdict: the Data safety form needs the answers in the Data safety notes. The items below are Play Console tasks, not repo tasks.

## 1) Permissions & API hygiene — PASS

Merged release manifest contains only normal-level permissions:

| Permission | Source | Risk |
| --- | --- | --- |
| `INTERNET` | app | normal |
| `ACCESS_NETWORK_STATE` | Capacitor | normal |
| `VIBRATE` | @capacitor/haptics | normal |
| `com.android.vending.BILLING` | Play Billing | normal |
| `USE_CREDENTIALS`, `USE_BIOMETRIC`, `USE_FINGERPRINT` | social-login / androidx (library-added) | normal |
| `BIND_GET_INSTALL_REFERRER_SERVICE` | Play Install Referrer | normal |
| `…DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | AndroidX auto | internal |

- **Zero restricted/runtime permissions**: no location, camera, microphone,
  contacts, SMS, call logs, storage, `QUERY_ALL_PACKAGES`, no foreground
  services. Nothing to declare in the Console permissions declarations.
- **No `AD_ID` permission** in the merged manifest (no ads SDKs).
- **targetSdk 36 / minSdk 24** — ahead of Play's target-API requirement.
- **Scoped storage**: exports go through `FileProvider` + share intents /
  Capacitor Filesystem app-scoped dirs; no external-storage permissions.

## 2) User accounts & identity — applies (account creation exists)

- Sign in with Google is optional. An account is created implicitly on first
  sign-in (Google `sub` keys a points account, R2 prefix, forum profile).
- Play's account-deletion requirement therefore **applies**. In the app:
  Settings, signed in, **Delete account**. On the web: the same screen at
  `homedesignerapp.com/app/`, or the public page `homedesignerapp.com/delete-account`
  (use this URL in the Console "Delete account" field). Email fallback is on that page.
- What deletion keeps is listed on that page and in `public/privacy.html`.

## 3) Data safety & privacy

Everything that leaves the device, summarised (full evidence and the form
answers are in the Data safety notes for 1.22.43):

1. **Google Sign-In ID token** to our Worker (sub stored; email read in memory
   only; name not read).
2. **Synced designs** (R2), **community posts and images** (D1/R2, web forum).
3. **Play purchases** verified server-side (token, order id, product stored);
   RevenueCat is queried with `google:<sub>`; Stripe is used for web points.
4. **AI features**: Cloudflare Workers AI, Anthropic, ElevenLabs, fal.ai.
5. **Anonymous usage events** (random install id, twenty fixed events, install
   referrer source), kept 13 months. This is app-interaction and device-id data.
   The 7th event, `export` (1.22.47), carries only the format (png/pdf/dxf/ifc).
   The 8th, `pro_checkout` (1.22.47), carries only the checkout stage
   (signin_click/signin_ok/checkout_open/paid/cancel); payment data stays with
   Stripe / Google Play and is never sent to us.
   The 9th, `photo` (1.22.52), carries only the Photo stage
   (trace_start/trace_first_sample/trace_timer_fallback/trace_unsupported/
   trace_lost/raster_start/trace_saved/raster_saved); no image, plan or GPU name.
   The 10th, `email_optin` (1.22.54), carries only where the product-email
   opt-in was shown or answered; never the email address or account id.
   The 11th, `pro_wall_action` (1.22.58), is Android only and carries only
   `buy_tap`, `later:<wall trigger>` ("Maybe later" tapped on that wall) or
   the Play billing response code of a failed purchase
   (`billing_error:<code>` or a fixed slug); no order, product or amount, and a
   cancel is never sent. It stays app-interaction data: no new Data safety type.
   Since parts 58/59 (EXEC cycle 603) the buy tap names its wall (`buy_tap:<wall
   trigger>`; plain `buy_tap` is still accepted from older apps) and a confirmed
   free "Replace my current project" exit sends `replace:projects:new` or
   `replace:projects:import`. Still app-interaction data, never purchase data:
   no purchase-success event is sent on Android (Play's undeclared Purchase
   history type, EXEC cycle 130).
   `import_edits` (26 Dec 2026) is web only: `own|sample:0|1|10|50`, how many
   changes were made to the first imported plan. The apps never send it.
   `import_step` (Android, 1.23.18) says how far an import got: the import and
   file windows opened, no file chosen, the kind of file (six fixed words),
   preview, walls found, Trace tapped, closed, or one fixed failure reason. App
   interactions, already declared. Never the file, its name, size or content.
   Since 1 Jan 2027 (website; Android from its next version) also, once per import,
   how many walls were found in four steps (`walls:0|1-5|6-20|21plus`) and
   `drew_wall`: a first wall was drawn by hand over the picture. Still app
   interactions: no new Data safety type. Never the exact number or the wall.
   `design_tool` (1 Jan 2027; website, Android from 1.23.40) says only that a Home
   style was tried (`home_style`) or furniture swapped (`swap`), once per visit
   each. App interactions, already declared. Never which one, or the plan.
   The 12th, `ai_chat_opened` (1.22.69), carries only where the plan-chat panel
   was opened from (`toast` or `card`); never the request text or the plan.
   The 13th, `ai_points` (1.22.73), carries only `short|packs_open|pack_tap` and
   the dialog it came from; never a pack, price, balance or purchase result.
   The 14th, `sun` (1.22.79), carries only `moved` (the 3D Time of day slider was
   moved, once per session); no time value, location or id.
   Since 1.22.85 (Android only) `pro_wall_action` may also carry `sheet:<wall>`
   and `ai_points` `pack_sheet:<dialog>`: the buy tap reached the Google Play
   purchase sheet, sent the same whether the user then paid, cancelled, got a
   pending payment or hit an error on the sheet. Never a product, price, cancel
   or purchase result. Still app-interaction data: no new Data safety type.
   Since 1.22.86 a code 3 (BILLING_UNAVAILABLE) failure is sent as
   `billing_error:3:<reason>`, reason one of blocked, api_v3, store_old, signed_out, country,
   no_service, busy, empty, other. The phone reads Play's debug message to pick
   the reason; the message itself is never sent. Still app-interaction data.
   `buy_wait:<step>` (Android): Google Play could not be reached for a buy tap,
   so the note with the box was shown, ticked or unticked, the payment window
   was opened when Play answered, or "finish getting Pro" was offered or tapped.
   Never a plan, a price or what happened in the window. The plan the buyer
   chose stays on the phone (at most three days). Still app-interaction data.
   Not sent (EXEC, 30 Dec 2026): whether Google Play installed the app, and the
   phone's Play Store version. The privacy page does not name them, and the
   form says no to Diagnostics.
   The 15th, `home` (1.22.95), counts use of the home screen and carries only
   `tab:<home|templates|projects|settings>` (the user moved to that tab, once per
   tab per session; not the tab the app opens on), `news:<article id>` (a news
   article was opened, once per article per session; the id comes from our own
   feed file, public/feed/v1/<lang>.json, and anything not shaped
   `[a-z0-9][a-z0-9-]{0,39}` is sent as `news:other`) or `action:<target>` (an
   article's button or "Try it" row was tapped; target one of templates,
   projects, pro, template:courtyard, template:modern). Never text the user
   typed, no project names, no ids of the user. Since 1.22.95 the Pro wall
   opened from an article also has its own source, `feed` (`pro_wall_shown`
   `feed`; `pro_wall_action` `buy_tap:feed`, `later:feed`, `sheet:feed`). Still
   app-interaction data: no new Data safety type.
6. **Cloud model catalog** (Cloudflare R2): plain GET downloads, no user data.
7. **Crash/feedback**: `mailto:` links the user sends themselves.

- No ads SDK, no crash SDK, no third-party analytics SDK (verified: no Firebase,
  Crashlytics, Sentry, Mixpanel, Amplitude, AdMob, Meta SDKs). The app does send
  its own first-party anonymous events, so "no analytics" is no longer true.
- Projects persist on-device in `localStorage`; signed-in users also sync to R2.
- **Privacy policy** is live at `https://homedesignerapp.com/privacy.html`.

## Action items (Play Console — cannot be fixed from the repo)

1. **Data safety form**: fill it from the Data safety notes. Declare purchase
   history, user IDs, photos, files, app interactions, other user content and
   device or other IDs as collected, and answer "users can request deletion: yes".
2. **Delete account URL**: `https://homedesignerapp.com/delete-account` (after deploy).
3. **Privacy policy URL**: `https://homedesignerapp.com/privacy.html`.
