// The command-line check, also run by the GitHub Action.
import fs from 'node:fs';
import path from 'node:path';
import { checkFolder, totalsOf } from './files';
import { asAnnotations, asMarkdown, asText } from './report';

const HELP = `Check a website's files for images without alt text.

Usage: alt-text-check [folder] [options]

  --fail-on <missing|review|never>  What makes the check fail (default: missing)
  --max-missing <number>            Allow this many images without alt text (default: 0)
  --ignore <pattern>                Skip matching files, e.g. "drafts/**" (can be repeated)
  --json                            Print the results as JSON
  --help                            Show this message

Checks HTML, Markdown, React (.jsx, .tsx, .js), Vue and Astro files.`;

export interface Options {
  folder: string;
  failOn: 'missing' | 'review' | 'never';
  maxMissing: number;
  ignore: string[];
  json: boolean;
}

class UsageError extends Error {}

export const parseArgs = (args: string[], env: Record<string, string | undefined> = {}): Options | null => {
  // GitHub passes the action's settings as INPUT_ variables.
  const input = (name: string) => env[`INPUT_${name.toUpperCase()}`]?.trim() || undefined;
  let folder = input('path');
  let failOn = input('fail-on') ?? 'missing';
  let maxMissing = input('max-missing') ?? '0';
  const ignore = (input('ignore') ?? '').split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const value = () => {
      if (args[i + 1] === undefined) throw new UsageError(`${args[i]} needs a value.`);
      return args[++i];
    };
    if (args[i] === '--help' || args[i] === '-h') return null;
    else if (args[i] === '--json') json = true;
    else if (args[i] === '--fail-on') failOn = value();
    else if (args[i] === '--max-missing') maxMissing = value();
    else if (args[i] === '--ignore') ignore.push(value());
    else if (args[i].startsWith('-')) throw new UsageError(`Unknown option ${args[i]}.`);
    else folder = args[i];
  }
  if (!['missing', 'review', 'never'].includes(failOn)) throw new UsageError('fail-on must be missing, review or never.');
  if (!/^\d+$/.test(maxMissing)) throw new UsageError('max-missing must be a whole number.');
  return { folder: folder ?? '.', failOn: failOn as Options['failOn'], maxMissing: Number(maxMissing), ignore, json };
};

/** "drafts/**" and "*.tmp.html" style patterns. "*" stays inside one folder, "**" crosses folders. */
export const matcher = (patterns: string[]) => {
  const tests = patterns.map((p) => {
    const clean = p.replace(/^\.?\//, '').replace(/\/$/, '/**');
    const source = clean.split(/(\*\*\/|\*\*|\*|\?)/).map((part) =>
      part === '**/' ? '(?:.*/)?' : part === '**' ? '.*' : part === '*' ? '[^/]*' : part === '?' ? '[^/]' : part.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('');
    return new RegExp(`^${clean.includes('/') ? '' : '(?:.*/)?'}${source}$`);
  });
  return (file: string) => tests.some((t) => t.test(file));
};

export async function run(args: string[], env: Record<string, string | undefined>, print: (s: string) => void): Promise<number> {
  let options: Options | null;
  try {
    options = parseArgs(args, env);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    print(`${e.message}\n\n${HELP}`);
    return 2;
  }
  if (!options) {
    print(HELP);
    return 0;
  }
  const root = path.resolve(options.folder);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    print(`There is no folder at ${root}.`);
    return 2;
  }
  const ignored = matcher(options.ignore);
  const pages = await checkFolder(root, (p) => !ignored(p));
  const totals = totalsOf(pages);
  const passed = options.failOn === 'never' || (totals.missing <= options.maxMissing && (options.failOn !== 'review' || totals.suspicious === 0));

  if (options.json) {
    print(JSON.stringify({ passed, totals, pages: pages.filter((p) => p.audit.issues.length || p.error).map((p) => ({ path: p.path, error: p.error, issues: p.audit.issues })) }, null, 2));
  } else if (env.GITHUB_ACTIONS === 'true') {
    // The results quote the site's own files, so GitHub is told not to act on anything in them.
    const stop = `end-${crypto.randomUUID()}`;
    print(`::stop-commands::${stop}\n${asText(pages, totals)}\n::${stop}::`);
    const relative = path.relative(env.GITHUB_WORKSPACE ?? process.cwd(), root).split(path.sep).join('/');
    for (const line of asAnnotations(pages, relative ? `${relative}/` : '', options.failOn === 'review')) print(line);
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, asMarkdown(pages, totals, passed));
    if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `missing=${totals.missing}\nreview=${totals.suspicious}\nimages=${totals.images}\n`);
  } else {
    print(asText(pages, totals));
  }
  return passed ? 0 : 1;
}
