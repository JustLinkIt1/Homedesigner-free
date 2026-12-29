// Deploys what build.mjs made, and tells the server which window it is.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const version = readFileSync(new URL('./dist/version.txt', import.meta.url), 'utf8').trim();
const run = spawnSync('npx', ['wrangler', 'deploy', '--var', `WIDGET_VERSION:${version}`, ...process.argv.slice(2)], { stdio: 'inherit', shell: true, cwd: new URL('.', import.meta.url) });
process.exit(run.status ?? 1);
