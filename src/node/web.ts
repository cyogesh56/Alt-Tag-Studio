// Reads public web pages the way a signed-out visitor would: no cookies, no scripts, size and time limits.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';

export const USER_AGENT = 'Mozilla/5.0 (compatible; alt-text-check)';
const TIMEOUT = 20_000;

/** Addresses that belong to this computer or its local network. */
export const isPrivateAddress = (ip: string): boolean => {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4) {
    const [a, b] = v4.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
  }
  // Only ordinary internet addresses (2000::/3) count as public. 6to4 and NAT64 can wrap private ones.
  return !/^[23][0-9a-f]{3}:/i.test(ip) || /^(2002|64:ff9b):/i.test(ip);
};

const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, '');

export const isPrivateHost = async (url: URL): Promise<boolean> => {
  const host = hostOf(url);
  if (net.isIP(host)) return isPrivateAddress(host);
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  const found = await dns.promises.lookup(host, { all: true });
  return found.some((f) => isPrivateAddress(f.address));
};

export interface FetchOptions {
  allowPrivate?: boolean;
  maxBytes?: number;
  accept?: string;
  signal?: AbortSignal;
}
export interface Fetched {
  url: string;
  status: number;
  type: string;
  body: Buffer;
}

const once = (url: URL, o: FetchOptions): Promise<Fetched & { location?: string }> =>
  new Promise((resolve, reject) => {
    const blocked = () => new Error('That address is on a private network.');
    if (!o.allowPrivate && net.isIP(hostOf(url)) && isPrivateAddress(hostOf(url))) return reject(blocked());
    // The address is checked as the connection is made, so it can't change in between.
    const lookup = (host: string, options: any, done: any) =>
      dns.lookup(host, { ...options, all: true }, (err, found: any) => {
        if (err) return done(err);
        if (!o.allowPrivate && found.some((f: any) => isPrivateAddress(f.address))) return done(blocked());
        return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
      });
    const signal = o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT);
    const req = (url.protocol === 'https:' ? https : http).get(url, {
      lookup, signal,
      headers: { 'user-agent': USER_AGENT, accept: o.accept ?? '*/*', 'accept-encoding': 'gzip, deflate, br' },
    }, (res) => {
      const status = res.statusCode ?? 0;
      const base = { url: url.href, status, type: String(res.headers['content-type'] ?? '') };
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        return resolve({ ...base, body: Buffer.alloc(0), location: res.headers.location });
      }
      const coding = String(res.headers['content-encoding'] ?? '');
      const unzip = coding === 'br' ? zlib.createBrotliDecompress() : /gzip|deflate/.test(coding) ? zlib.createUnzip() : null;
      const stream = unzip ? res.pipe(unzip) : res;
      const parts: Buffer[] = [];
      let size = 0;
      stream.on('data', (d: Buffer) => {
        size += d.length;
        if (size > (o.maxBytes ?? 10e6)) {
          req.destroy();
          reject(new Error('That file is too large.'));
        } else parts.push(d);
      });
      stream.on('end', () => resolve({ ...base, body: Buffer.concat(parts) }));
      stream.on('error', reject);
      res.on('error', reject);
      res.on('aborted', () => reject(new Error('The connection was cut off.')));
    });
    req.on('error', reject);
  });

export async function fetchSafely(address: string, o: FetchOptions = {}): Promise<Fetched> {
  let url = new URL(address);
  for (let hop = 0; hop < 6; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only web addresses can be opened.');
    const r = await once(url, o);
    if (!r.location) return r;
    url = new URL(r.location, url);
  }
  throw new Error('The address keeps redirecting.');
}

const decodeHtml = (r: Fetched) => {
  const declared = /charset=["']?([\w-]+)/i.exec(r.type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(r.body.subarray(0, 2048).toString('latin1'))?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(r.body);
  } catch {
    return new TextDecoder().decode(r.body);
  }
};

// ---- robots.txt ---------------------------------------------------------------

/** Which paths a site asks automated visitors to leave alone. */
export const robotsRules = (text: string) => {
  const rules: { allow: boolean; path: string; test: RegExp }[] = [];
  let applies = false;
  let inAgents = false;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      applies = (inAgents && applies) || value === '*';
      inAgents = true;
      continue;
    }
    inAgents = false;
    if (applies && value) {
      const end = value.endsWith('$');
      const source = (end ? value.slice(0, -1) : value).split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      rules.push({ allow: key === 'allow', path: value, test: new RegExp(`^${source}${end ? '$' : ''}`) });
    }
  }
  return (path: string) => {
    const hit = rules.filter((r) => r.test.test(path)).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
    return !hit || hit.allow;
  };
};

// ---- Visiting a site ------------------------------------------------------------

export interface SitePage {
  url: string;
  html: string;
}
export interface SiteResult {
  pages: SitePage[];
  /** Pages that were found but not opened because of the limit. */
  more: number;
  failed: { url: string; reason: string }[];
  /** True when a page had no images until its scripts ran, and there was no way to run them. */
  needsBrowser: boolean;
}
export interface SiteOptions {
  maxPages: number;
  signal?: AbortSignal;
  onProgress?: (done: number, found: number) => void;
  /** Opens a page in a real browser window and returns its HTML after scripts have run. */
  render?: (url: string, allowPrivate: boolean) => Promise<string>;
}

const NOT_A_PAGE = /\.(?!html?$|php$|aspx?$|jsp$)[a-z0-9]{2,5}$/i;

const linksIn = (html: string, page: string) => {
  const clean = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  const base = /<base\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(clean)?.[1];
  const out: string[] = [];
  for (const m of clean.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    try {
      const url = new URL((m[1] ?? m[2] ?? m[3]).replace(/&amp;/g, '&').trim(), new URL(base ?? page, page));
      // Addresses with a query are mostly the same page sorted, filtered or tracked differently.
      if (url.search || NOT_A_PAGE.test(url.pathname)) continue;
      url.hash = '';
      out.push(url.href);
    } catch { /* not a link */ }
  }
  return out;
};

export const parseAddress = (text: string): { url: URL; guessed: boolean } => {
  const t = text.trim();
  const typed = /^https?:\/\//i.test(t);
  if (!t || (!typed && /^[a-z][a-z0-9+.-]*:(?!\d+(\/|$))/i.test(t))) throw new Error('Enter a web address, such as example.com.');
  const local = /^(localhost|127\.|\[?::1|[\w-]+\.localhost)/i.test(t);
  let url: URL;
  try {
    url = new URL(typed ? t : `${local ? 'http' : 'https'}://${t}`);
  } catch {
    throw new Error('Enter a web address, such as example.com.');
  }
  if (!local && !hostOf(url).includes('.') && !net.isIP(hostOf(url))) throw new Error('Enter a web address, such as example.com.');
  if (url.username || url.password) throw new Error('Addresses with a password in them can’t be checked.');
  return { url, guessed: !typed && !local };
};

const explain = (e: any): string => {
  const code = e?.code ?? e?.cause?.code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'No website was found at that address.';
  if (code === 'ECONNREFUSED') return 'Nothing answered at that address.';
  if (e?.name === 'TimeoutError' || code === 'ETIMEDOUT') return 'The website took too long to answer.';
  if (/CERT|SSL|TLS/.test(String(code))) return 'The website’s security certificate has a problem.';
  return e?.message || 'The page could not be opened.';
};

export async function visitSite(address: string, o: SiteOptions): Promise<SiteResult> {
  const { url: first, guessed } = parseAddress(address);
  const allowPrivate = await isPrivateHost(first).catch(() => false);
  const accept = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1';
  const get = (url: string) => fetchSafely(url, { allowPrivate, accept, signal: o.signal });

  let start: Fetched;
  try {
    start = await get(first.href).catch((e) => {
      if (!guessed || o.signal?.aborted) throw e;
      return get(first.href.replace(/^https/, 'http')).catch(() => { throw e; });
    });
  } catch (e) {
    throw new Error(o.signal?.aborted ? 'Stopped.' : explain(e));
  }
  if (start.status >= 400) throw new Error(`The website answered with an error (${start.status}).`);

  const origin = new URL(start.url).origin;
  const allowed = await fetchSafely(`${origin}/robots.txt`, { allowPrivate, maxBytes: 500_000, signal: o.signal })
    .then((r) => (r.status === 200 && /text\/plain/i.test(r.type) ? robotsRules(r.body.toString('utf8')) : () => true))
    .catch(() => () => true);

  const result: SiteResult = { pages: [], more: 0, failed: [], needsBrowser: false };
  const key = (url: string) => url.replace(/\/(index\.html?)?$/, '');
  const seen = new Set([key(start.url), key(first.href)]);
  const queue: string[] = [];
  let rendered = 0;

  const take = async (r: Fetched) => {
    if (!/html/i.test(r.type)) throw new Error('This is not a web page.');
    let html = decodeHtml(r);
    // Some sites are empty until their scripts run.
    if (!/<img\b/i.test(html.replace(/<(noscript|script)\b[\s\S]*?<\/\1\s*>/gi, '')) && /<script\b/i.test(html)) {
      if (o.render && rendered < 25) {
        rendered++;
        html = await o.render(r.url, allowPrivate).catch(() => html);
      } else if (!o.render) result.needsBrowser = true;
    }
    result.pages.push({ url: r.url, html });
    for (const link of linksIn(html, r.url)) {
      if (new URL(link).origin !== origin || seen.has(key(link)) || !allowed(new URL(link).pathname)) continue;
      seen.add(key(link));
      queue.push(link);
    }
  };
  const report = () => o.onProgress?.(result.pages.length + result.failed.length, Math.min(o.maxPages, result.pages.length + result.failed.length + queue.length));

  await take(start);
  report();
  let started = 1;
  let active = 0;
  await new Promise<void>((done) => {
    const next = () => {
      if (o.signal?.aborted || ((!queue.length || started >= o.maxPages) && active === 0)) return done();
      while (queue.length && active < 4 && started < o.maxPages) {
        const url = queue.shift()!;
        started++;
        active++;
        get(url)
          .then(async (r) => {
            if (new URL(r.url).origin !== origin) return; // moved to another site
            if (r.status >= 400) throw new Error(`Error ${r.status}`);
            if (r.url !== url) {
              if (seen.has(key(r.url)) && key(r.url) !== key(url)) return; // leads to a page already checked
              seen.add(key(r.url));
            }
            await take(r);
          })
          .catch((e) => { if (!o.signal?.aborted) result.failed.push({ url, reason: explain(e) }); })
          .finally(() => { active--; report(); next(); });
      }
    };
    next();
  });
  result.more = queue.length;
  return result;
}
