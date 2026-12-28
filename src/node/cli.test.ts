import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { matcher, parseArgs, run } from './cli';
import { insideFolder } from './files';

let root: string;
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'alt-check-'));
  write('index.html', '<h1>x</h1>\n<img src="a.png">\n<img src="b.png" alt="b.png">');
  write('src/App.tsx', 'export default () => <img src="/c.png" />;');
  write('src/App.test.tsx', 'export default () => <img src="/test.png" />;');
  write('drafts/old.html', '<img src="d%0A::error::x,y:z\n.png">');
  write('node_modules/x/index.html', '<img src="never.png">');
  write('fine/ok.html', '<img src="ok.png" alt="A red hut">');
});
afterAll(() => fs.rmSync(root, { recursive: true }));

const go = async (args: string[], env = {}) => {
  const out: string[] = [];
  const code = await run(args, env, (s) => out.push(s));
  return { code, out: out.join('\n') };
};

describe('command-line check', () => {
  it('fails on missing alt text and says where', async () => {
    const { code, out } = await go([root]);
    expect(code).toBe(1);
    expect(out).toContain('index.html\n      2  missing  a.png');
    expect(out).toContain('5 images in 4 files: 3 missing alt text, 1 to review, 0 decorative.');
    expect(out).not.toMatch(/never\.png|test\.png/);
  });
  it('passes when allowed to', async () => {
    expect((await go([root, '--fail-on', 'never'])).code).toBe(0);
    expect((await go([root, '--max-missing', '3'])).code).toBe(0);
    expect((await go([root, '--max-missing', '2'])).code).toBe(1);
    expect((await go([path.join(root, 'fine')])).code).toBe(0);
    expect((await go([root, '--ignore', 'drafts/', '--ignore', '*.tsx', '--max-missing', '1'])).code).toBe(0);
    expect((await go([root, '--max-missing', '3', '--fail-on', 'review'])).code).toBe(1);
  });
  it('explains wrong options', async () => {
    expect((await go(['--nope'])).code).toBe(2);
    expect((await go([path.join(root, 'nowhere')])).code).toBe(2);
    expect(parseArgs([], { INPUT_PATH: 'site', 'INPUT_FAIL-ON': 'review', INPUT_IGNORE: 'a\nb, c' })).toMatchObject({ folder: 'site', failOn: 'review', ignore: ['a', 'b', 'c'] });
  });
  it('writes GitHub notes that page content cannot break out of', async () => {
    const summary = path.join(root, 'summary.md');
    const { out } = await go([root], { GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: path.dirname(root), GITHUB_STEP_SUMMARY: summary });
    const [quoted, notes] = out.split(/\n::end-[\w-]+::\n/);
    expect(quoted).toMatch(/^::stop-commands::end-/);
    expect(notes.split('\n')).toHaveLength(4);
    expect(notes).toContain(`::error file=${path.basename(root)}/index.html,line=2,title=Missing alt text::a.png: No alt text`);
    expect(notes).toContain('d%250A::error::x,y:z%0A.png');
    expect(fs.readFileSync(summary, 'utf8')).toContain('| index.html | 2 | a.png | No alt text |');
    fs.rmSync(summary);
  });
  it('matches ignore patterns', () => {
    const m = matcher(['drafts/**', '*.tmp.html', 'a/*/c.md']);
    expect(['drafts/x/y.html', 'z/q.tmp.html', 'a/b/c.md'].every(m)).toBe(true);
    expect(['draftsx/y.html', 'a/b/d/c.md', 'xtmp.html'].some(m)).toBe(false);
  });
  it('does not follow links out of the folder', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'alt-out-'));
    fs.writeFileSync(path.join(outside, 'secret.html'), '<img src="s.png">');
    fs.symlinkSync(outside, path.join(root, 'link'));
    expect((await go([root])).out).not.toContain('secret');
    await expect(insideFolder(root, 'link/secret.html')).rejects.toThrow('outside');
    await expect(insideFolder(root, '../')).rejects.toThrow('outside');
    fs.unlinkSync(path.join(root, 'link'));
    fs.rmSync(outside, { recursive: true });
  });
});
