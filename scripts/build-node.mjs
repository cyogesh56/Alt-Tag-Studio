// Bundles the parts that run outside the window: the command-line check and the desktop connections.
import { build } from 'esbuild';

const shared = { bundle: true, platform: 'node', format: 'cjs', legalComments: 'none', logLevel: 'warning' };
const only = process.argv[2];

// Committed to the repository, because GitHub runs actions straight from it.
if (!only || only === 'action') await build({ ...shared, target: 'node20', minify: true, entryPoints: ['src/node/cli-main.ts'], outfile: 'action/check.cjs' });
if (!only || only === 'app') {
  await build({ ...shared, target: 'node22', minify: true, entryPoints: ['src/node/mcp-server.ts'], outfile: 'dist/node/mcp-server.cjs' });
  await build({ ...shared, target: 'node22', external: ['electron'], entryPoints: ['src/node/desktop.ts'], outfile: 'dist/node/desktop.cjs' });
}
