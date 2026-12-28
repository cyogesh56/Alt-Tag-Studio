import { describe, expect, it } from 'vitest';
import { auditContent } from './audit';
import { formatOf, isEditableFile } from './formats';
import { getImageContext, parseImages, writeAltText } from './images';
import { resolveImagePath } from './pages';

const REACT = `import Image from 'next/image';
import hero from './hero.png';
import { Image as Icon } from 'lucide-react';
const banner = require('../img/banner.jpg');

type Props<T> = { items: T[] };
// <img src="comment.png">
const html = '<img src="string.png">';

export default function Page({ items, user, ...rest }: Props<string>) {
  if (items.length < 3 && user > 1) return null;
  return (
    <main onClick={() => (a > b ? go() : null)}>
      <h1>Our mountain huts</h1>
      {/* <img src="hidden.png" /> */}
      <Image
        src={hero}
        width={300}
      />
      <Link href="/team"><img src="/logo.png" /> Meet the team</Link>
      <img src={banner} alt={"Tom &amp; Jerry"} />
      <img src={\`plain.png\`} alt="Fish &amp; chips" />
      {items.map((i) => <img key={i} src={i.photo} alt={i.name} onError={(e) => { if (e > 1) x(); }} />)}
      <img src="deco.png" alt="" /><img alt={undefined} src="undef.png" />
      <img {...rest} />
      <Icon size={16} /><Image size={2} />
    </main>
  );
}
`;

describe('React files', () => {
  const imgs = parseImages(REACT, 'jsx');
  it('finds rendered images only', () => {
    expect(imgs.map((i) => i.originalSrc)).toEqual(['./hero.png', '/logo.png', '../img/banner.jpg', 'plain.png', null, 'deco.png', 'undef.png', null]);
  });
  it('knows which alt text is written, missing, decorative or provided by code', () => {
    expect(imgs.map((i) => i.alt)).toEqual([null, null, 'Tom &amp; Jerry', 'Fish & chips', '{i.name}', '', null, '{...rest}']);
    expect(auditContent(REACT, 'jsx').issues.map((i) => `${i.line} ${i.kind}`)).toEqual(['16 missing', '20 missing', '24 decorative', '24 missing']);
  });
  it('writes alt text in the file’s own layout and escapes it', () => {
    const out = writeAltText(REACT, imgs[0], 'A "red" {hut} <b>');
    expect(out).toContain('        width={300}\n        alt="A &quot;red&quot; {hut} &lt;b&gt;"\n      />');
    expect(parseImages(out, 'jsx')[0].alt).toBe('A "red" {hut} <b>');
    expect(writeAltText(REACT, imgs[1], 'Home')).toContain('<img src="/logo.png" alt="Home" />');
    expect(writeAltText(REACT, imgs[6], 'Now set')).toContain('<img alt="Now set" src="undef.png" />');
    expect(writeAltText(REACT, imgs[7], 'After')).toContain('<img {...rest} alt="After" />');
  });
  it('leaves code-provided alt text alone unless it is really changed', () => {
    expect(writeAltText(REACT, imgs[4], '{i.name}')).toBe(REACT);
    expect(writeAltText(REACT, imgs[4], 'Hut')).toContain('src={i.photo} alt="Hut" onError');
  });
  it('reads headings, links and text around the image without the code', () => {
    const ctx = getImageContext(REACT, imgs[1], 'jsx');
    expect(ctx).toMatchObject({ heading: 'Our mountain huts', linkHref: '/team', linkText: 'Meet the team' });
    expect(ctx.nearbyText).not.toMatch(/items|onClick|import|=>/);
  });
  it('survives a file that is half-typed', () => {
    expect(parseImages('export default () => <div><img src="a.png" /><span', 'jsx').map((i) => i.originalSrc)).toEqual(['a.png']);
  });
  it('accepts Flow types in .js files', () => {
    expect(parseImages('// @flow\ntype A = {| a: ?string |};\nexport const X = (p: A) => <img src="a.png" />;', 'jsx')).toHaveLength(1);
  });
});

const VUE = `<script setup lang="ts">
import hero from '@/assets/hero.png'
const s = '<img src="x.png">'
</script>
<template>
  <h2>{{ title }} Huts</h2>
  <template v-if="a > b"><img :src="hero" /></template>
  <img src="@/assets/logo.svg" :alt="t('logo')">
  <img v-for="p in photos" :key="p.id" v-bind:src="p.url" :alt="'Fixed text'" @error="() => { x > 1 }">
  <NuxtImg src="/a.png" /><Image :rows="2" /><img v-bind="attrs">
  <!-- <img src="no.png"> -->
</template>
<style>.a { background: url(x.png) }</style>`;

describe('Vue files', () => {
  const imgs = parseImages(VUE, 'vue');
  it('reads bound and plain attributes', () => {
    expect(imgs.map((i) => [i.originalSrc, i.alt])).toEqual([
      ['@/assets/hero.png', null], ['@/assets/logo.svg', "{t('logo')}"], [null, 'Fixed text'], ['/a.png', null], [null, '{...attrs}'],
    ]);
  });
  it('replaces a bound alt with plain text', () => {
    expect(writeAltText(VUE, imgs[2], 'New "text"')).toContain(`v-bind:src="p.url" alt="New &quot;text&quot;" @error`);
    expect(writeAltText(VUE, imgs[0], 'Hut')).toContain('<img :src="hero" alt="Hut" />');
  });
});

const ASTRO = `---
import { Image } from 'astro:assets';
import hero from '../assets/hero.png';
const { alt, posts } = Astro.props;
const x = "<img src='no.png'>";
---
<h1>Don't miss {posts.length} huts</h1>
<Image src={hero} />
<Image src={hero} {alt} />
{posts.map((p) => <a href={p.url}><img src={p.img} alt={\`Photo of \${p.name}\`} /></a>)}
{/* <img src="no2.png"> */}
<img src="/a.png" class:list={['a', { b: 1 > 0 }]} />
<img src=b.png>
`;

describe('Astro files', () => {
  const imgs = parseImages(ASTRO, 'astro');
  it('handles frontmatter, expressions and shorthand', () => {
    expect(imgs.map((i) => [i.originalSrc, i.alt])).toEqual([
      ['../assets/hero.png', null], ['../assets/hero.png', '{alt}'], [null, '{`Photo of ${p.name}`}'], ['/a.png', null], ['b.png', null],
    ]);
  });
  it('writes in place', () => {
    expect(writeAltText(ASTRO, imgs[3], 'A')).toContain(`{ b: 1 > 0 }]} alt="A" />`);
    expect(writeAltText(ASTRO, imgs[4], 'B')).toContain('<img src=b.png alt="B">');
    expect(writeAltText(ASTRO, imgs[0], 'C')).toContain('<Image src={hero} alt="C" />');
  });
});

describe('file kinds and folders', () => {
  it('knows which files to read', () => {
    expect(['a.tsx', 'b.vue', 'c.astro', 'd.js', 'e.HTML'].every(isEditableFile)).toBe(true);
    expect(['a.test.tsx', 'b.stories.jsx', 'c.ts', 'vite.config.js', 'd.min.js', 'README'].some(isEditableFile)).toBe(false);
    expect(formatOf('a.TSX')).toBe('jsx');
  });
  it('finds images in public folders and behind @/ paths', async () => {
    const files = new Set(['web/public/logo.png', 'web/src/assets/a.png', 'web/src/pages/b.png']);
    const dir = (path: string): any => ({
      getDirectoryHandle: async (n: string) => dir(`${path}${n}/`),
      getFileHandle: async (n: string) => {
        if (!files.has(path + n)) throw new Error('missing');
        return { getFile: async () => new File(['x'], n) };
      },
    });
    const key = async (src: string) => (await resolveImagePath(dir(''), 'web/src/pages/index.tsx', src)).key;
    expect(await key('/logo.png')).toBe('web/public/logo.png');
    expect(await key('@/assets/a.png')).toBe('web/src/assets/a.png');
    expect(await key('./b.png')).toBe('web/src/pages/b.png');
  });
});
