import { run } from './cli';

run(process.argv.slice(2), process.env, (s) => console.log(s)).then(
  (code) => { process.exitCode = code; },
  (e) => { console.error(e?.message ?? e); process.exitCode = 2; },
);
