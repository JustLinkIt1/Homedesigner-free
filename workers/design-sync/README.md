# HomeDesigner plan sync

This Worker keeps signed-in users' projects in the private
`homedesigner-user-data` R2 bucket. It accepts only Google ID tokens issued for
HomeDesigner's web OAuth client, then namespaces every object by the verified
Google `sub`. ID tokens are never written to storage.

Deploy from this directory with `npm ci`, `npx wrangler r2 bucket create
homedesigner-user-data`, then `npm run deploy`. The resulting `workers.dev` URL
must match `VITE_CLOUD_SYNC_URL` in the app's production environment.

## Billing entitlement setup

Android uses Google Play Billing directly. Web checkout remains RevenueCat Web
Billing backed by Stripe. Both sources resolve through `GET /v1/entitlement`.

Before deploying the billing cutover:

1. Apply D1 migrations: `npx wrangler d1 migrations apply homedesigner-community --remote`.
2. In Google Play Console, give a service account access to the HomeDesigner app
   and permission to view orders/subscriptions and manage orders.
3. Save that service account's complete JSON key as an encrypted Worker secret:
   `npx wrangler secret put GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`.
4. Keep `REVENUECAT_SECRET_KEY` and `REVENUECAT_PROJECT_ID`; they remain the
   source of truth for Stripe-backed web purchases.

Never add the service-account JSON file to this repository or to the client
bundle. The Worker verifies Play purchase tokens with `purchases.productsv2`,
acknowledges unacknowledged purchases, and stores only the verified receipt
metadata in D1.

## iPhone app (App Store)

The iPhone app needs these on top of the above. Secrets are set by the owner
with `npx wrangler secret put NAME` (never committed, never pasted into chat):

| Name | What it is | Needed for |
|---|---|---|
| `APPLE_IAP_KEY_ID`, `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_PRIVATE_KEY` | An **In-App Purchase** key from App Store Connect → Users and Access → Integrations (the `.p8` text) | Checking Pro and point pack purchases with Apple (`/v1/apple/*`, `/v1/points/apple/claim`). Without them those routes answer 503. |
| `SESSION_SECRET` | 32+ random characters (`openssl rand -base64 48`) | iPhone sign-in (`/v1/auth/session`). Without it the iPhone app cannot sign in. Changing it signs every iPhone out. |
| `APPLE_TEAM_ID`, `APPLE_SIWA_KEY_ID`, `APPLE_SIWA_PRIVATE_KEY` | A **Sign in with Apple** key from developer.apple.com → Keys, plus the Team ID | Revoking Sign in with Apple when an account is deleted (App Store guideline 5.1.1). Optional for sign-in itself. |

`GOOGLE_IOS_CLIENT_ID` is a plain var (public value) in `wrangler.jsonc`: the
iPhone app's Google OAuth client id. The same value goes into
`.env.production` as `VITE_GOOGLE_IOS_CLIENT_ID`.

Migrations `0017_apple_purchases.sql` and `0018_sessions.sql` must be applied
before deploying.
