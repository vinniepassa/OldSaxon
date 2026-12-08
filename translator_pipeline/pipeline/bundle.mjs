// Bundle a pipeline script (which imports the app's own src/lib modules) for Node, via esbuild's JS API.
//   node pipeline/bundle.mjs generate      → build/generate.mjs
import { build } from 'esbuild';

const name = process.argv[2];
await build({
  entryPoints: [`pipeline/${name}.mjs`],
  outfile: `build/${name}.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'warning',
});
