import http from 'node:http';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditSite } from '../lib/website';
import { fetchSafely, isPrivateAddress, parseAddress, robotsRules, visitSite } from './web';

const LOGO = '<a href="/"><img src="/logo.png"></a>';
const PAGES: Record<string, string> = {
  '/': `${LOGO}<noscript><img src="https://tracker.example/x.gif"></noscript><a href="/about">A</a><a href='team/'>T</a><a href="/private/x">P</a><a href="/moved">M</a><a href="/broken">B</a><a href="/file.pdf">F</a><a href="/about?sort=1">S</a><a href="https://elsewhere.example/">E</a><!-- <a href="/ghost">G</a> -->`,
  '/about': `${LOGO}<img src="a.png" alt="A hut"><img src="data:image/gif;base64,R0" data-src="/late.png"><a href="/about#team">x</a><a href="/">home</a>`,
  '/team/': `<base href="/img/">${LOGO}<img src="t.png" alt="t.png">`,
  '/app': '<div id="root"></div><script>root.innerHTML = "<img src=/late.png>"</script>',
};
let server: http.Server;
let base = '';
const visited: string[] = [];
beforeAll(async () => {
  server = http.createServer((req, res) => {
    const path = req.url!;
    visited.push(path);
    if (path === '/robots.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end('User-agent: *\nDisallow: /private/');
    if (path === '/moved') return res.writeHead(302, { location: '/about' }).end();
    if (path === '/loop') return res.writeHead(302, { location: '/loop' }).end();
    if (path === '/big') return res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }).end(zlib.gzipSync(Buffer.alloc(30e6)));
    const html = PAGES[path];
    if (!html) return res.writeHead(404, { 'content-type': 'text/html' }).end('no');
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'br' }).end(zlib.brotliCompressSync(html));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(() => { server.close(); });

describe('visiting a website', () => {
  it('follows its own pages once, within the site’s rules', async () => {
    visited.length = 0;
    const r = await visitSite(base, { maxPages: 25 });
    expect(r.pages.map((p) => new URL(p.url).pathname).sort()).toEqual(['/', '/about', '/team/']);
    expect(r.failed).toEqual([{ url: `${base}/broken`, reason: 'Error 404' }]);
    expect(visited.filter((v) => /private|pdf|sort|ghost/.test(v))).toEqual([]);

    const sites = auditSite(r.pages);
    const issues = sites.flatMap((p) => p.audit.issues.map((i) => [new URL(i.src!).pathname, i.kind, i.alsoOn ?? 0]));
    expect(issues.sort()).toEqual([['/img/t.png', 'suspicious', 0], ['/late.png', 'missing', 0], ['/logo.png', 'missing', 2]]);
    expect(sites.reduce((n, p) => n + p.audit.total, 0)).toBe(4);
  });
  it('stops at the page limit', async () => {
    const r = await visitSite(base, { maxPages: 1 });
    expect([r.pages.length, r.more]).toEqual([1, 4]);
  });
  it('uses a real browser only when a page is empty without one', async () => {
    const opened: string[] = [];
    const r = await visitSite(`${base}/app`, { maxPages: 1, render: async (u) => { opened.push(u); return '<img src="/late.png">'; } });
    expect(opened).toEqual([`${base}/app`]);
    expect(auditSite(r.pages)[0].audit.total).toBe(1);
    expect((await visitSite(`${base}/app`, { maxPages: 1 })).needsBrowser).toBe(true);
  });
  it('explains problems plainly', async () => {
    await expect(visitSite(`${base}/broken`, { maxPages: 1 })).rejects.toThrow('error (404)');
    await expect(visitSite('http://127.0.0.1:9', { maxPages: 1 })).rejects.toThrow('Nothing answered');
    await expect(visitSite(`${base}/loop`, { maxPages: 1 })).rejects.toThrow('redirecting');
    await expect(visitSite(`${base}/big`, { maxPages: 1 })).rejects.toThrow('too large');
  });
  it('keeps public pages away from the private network', async () => {
    await expect(fetchSafely(base)).rejects.toThrow('private network');
    await expect(fetchSafely(base.replace('127.0.0.1', 'localhost'))).rejects.toThrow('private network');
    await expect(fetchSafely('file:///etc/passwd')).rejects.toThrow('Only web addresses');
    expect(['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.169.254', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '::', '2002:7f00:1::'].every(isPrivateAddress)).toBe(true);
    expect(['1.1.1.1', '172.32.0.1', '2606:4700::1111'].some(isPrivateAddress)).toBe(false);
  });
  it('understands typed addresses', () => {
    expect(parseAddress(' example.com/a ').url.href).toBe('https://example.com/a');
    expect(parseAddress('localhost:3000').url.href).toBe('http://localhost:3000/');
    expect(parseAddress('example.com:8080').url.href).toBe('https://example.com:8080/');
    for (const bad of ['', 'hello', 'javascript:alert(1)', 'file:///etc/passwd', 'https://u:p@example.com']) expect(() => parseAddress(bad)).toThrow();
  });
  it('reads robots.txt', () => {
    const ok = robotsRules('User-agent: Other\nDisallow: /\n\nUser-agent: *\nDisallow: /a\nAllow: /a/b\nDisallow: /*.php$ # x');
    expect([ok('/'), ok('/a/x'), ok('/a/b/c'), ok('/x.php'), ok('/x.php5')]).toEqual([true, false, true, false, true]);
  });
});
