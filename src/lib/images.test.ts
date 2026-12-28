import { describe, expect, it } from 'vitest';
import { getImageContext, parseImages, writeAltText } from './images';

describe('parseImages (HTML)', () => {
  it('finds real images and skips ones inside comments, scripts and styles', () => {
    const html = `<!-- <img src="c.png"> --><script>const s='<img src="s.png">'</script><style>/* <img src="x.png"> */</style><img src="a.png"><img src=b.png>`;
    expect(parseImages(html).map((i) => i.originalSrc)).toEqual(['a.png', 'b.png']);
  });

  it('reads src, not data-src or data-alt, and handles ">" inside quoted values', () => {
    const [img] = parseImages(`<img data-src="lazy.png" src='real.png' data-alt="nope" title="x > y">`);
    expect(img.originalSrc).toBe('real.png');
    expect(img.alt).toBeNull();
  });

  it('falls back to data-src, then the first srcset candidate', () => {
    expect(parseImages('<img data-src="lazy.png">')[0].originalSrc).toBe('lazy.png');
    expect(parseImages('<img srcset="one.png 1x, two.png 2x">')[0].originalSrc).toBe('one.png');
  });

  it('distinguishes missing alt (null) from decorative alt ("") and decodes entities', () => {
    const imgs = parseImages('<img src="a.png"><img src="b.png" alt=""><img src="c.png" alt="Tom &amp; Jerry">');
    expect(imgs.map((i) => i.alt)).toEqual([null, '', 'Tom & Jerry']);
  });
});

describe('parseImages (Markdown)', () => {
  it('treats ![](x) as missing alt and ignores code blocks and inline code', () => {
    const md = 'Text ![](a.png) `![no](n.png)`\n```\n![no](f.png)\n```\n![Logo [v2]](<b c.png> "t")';
    const imgs = parseImages(md, 'md');
    expect(imgs.map((i) => [i.originalSrc, i.alt])).toEqual([['a.png', null], ['b c.png', 'Logo [v2]']]);
  });

  it('does not mistake an <img/...> Markdown target for an HTML tag', () => {
    expect(parseImages('![x](<img/a.png>)', 'md')).toHaveLength(1);
  });
});

describe('writeAltText', () => {
  const payload = `It's "red" <b> & ' onerror='x\nnext line`;

  it('escapes AI text so it cannot break out of a single-quoted attribute', () => {
    const html = `<img src="a.png" alt='old'>`;
    const out = writeAltText(html, parseImages(html)[0], payload);
    expect(out).toBe(`<img src="a.png" alt="It's &quot;red&quot; &lt;b&gt; &amp; ' onerror='x next line">`);
    // Re-parsing yields one image with exactly the intended text.
    const [again] = parseImages(out);
    expect(again.alt).toBe(`It's "red" <b> & ' onerror='x next line`);
  });

  it('adds alt when missing and keeps self-closing tags', () => {
    const html = '<img src="a.png" />';
    expect(writeAltText(html, parseImages(html)[0], 'A cat')).toBe('<img src="a.png" alt="A cat" />');
  });

  it('writes an empty alt for decorative images', () => {
    const html = '<img src="a.png">';
    expect(writeAltText(html, parseImages(html)[0], '')).toBe('<img src="a.png" alt="">');
  });

  it('escapes brackets in Markdown alt and keeps the target unchanged', () => {
    const md = '![](<img/a b.png> "title")';
    expect(writeAltText(md, parseImages(md, 'md')[0], 'a ] (x) [y]')).toBe('![a \\] (x) \\[y\\]](<img/a b.png> "title")');
  });
});

describe('getImageContext', () => {
  const html = `<html lang="en-GB"><head><title>Acme &amp; Co</title></head><body>
<h1>Fresh bread</h1><p>Baked at 4am.</p>
<figure><img src="img/hero.png"><figcaption>Our <b>shop</b></figcaption></figure>
<h2>Visit</h2><a href="/about"><img src="img/icon.png"> About us</a>
<a href="/x">x</a><img src="img/team.png">`;
  const [hero, icon, team] = parseImages(html);

  it('collects title, language, heading and figure caption', () => {
    expect(getImageContext(html, hero, 'html')).toMatchObject({ pageTitle: 'Acme & Co', pageLanguage: 'en-GB', heading: 'Fresh bread', caption: 'Our shop', fileName: 'hero.png' });
  });

  it('notes the link an image sits in, but not a link that already closed', () => {
    expect(getImageContext(html, icon, 'html')).toMatchObject({ linkHref: '/about', linkText: 'About us', heading: 'Visit' });
    expect(getImageContext(html, team, 'html').linkHref).toBeUndefined();
  });

  it('marks where the image sits in the nearby text', () => {
    expect(getImageContext(html, team, 'html').nearbyText).toMatch(/\[image\]$/);
  });
});
