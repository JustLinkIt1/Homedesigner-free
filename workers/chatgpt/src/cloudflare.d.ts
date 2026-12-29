// The page's own types are loaded here as well (src/interior.ts uses the app's
// furnisher), and Cloudflare's global set would clash with them. These two are
// all that the shared code from design-sync needs.
type D1Database = import('@cloudflare/workers-types/index').D1Database;
type Ai = import('@cloudflare/workers-types/index').Ai;
