import { describe, expect, it } from 'vitest';
import { resolveImagePath } from './fileSystem';

// Minimal in-memory stand-in for FileSystemDirectoryHandle.
type Tree = { [name: string]: Tree | string };
const dir = (tree: Tree): any => ({
  async getDirectoryHandle(name: string) {
    const entry = tree[name];
    if (!entry || typeof entry === 'string') throw new DOMException('Not found', 'NotFoundError');
    return dir(entry);
  },
  async getFileHandle(name: string) {
    const entry = tree[name];
    if (typeof entry !== 'string') throw new DOMException('Not found', 'NotFoundError');
    return { getFile: async () => new File([entry], name, { type: 'image/png' }) };
  },
});

const root = dir({
  img: { 'logo.png': 'root-logo', 'photo one.png': 'photo' },
  blog: { 'post.html': '', img: { 'logo.png': 'blog-logo' } },
});

describe('resolveImagePath', () => {
  it('resolves relative to the page folder first', async () => {
    const r = await resolveImagePath(root, 'blog/post.html', 'img/logo.png');
    expect(r.status).toBe('found');
    expect(r.status === 'found' && (await r.file.text())).toBe('blog-logo');
    expect(r.key).toBe('blog/img/logo.png');
  });

  it('handles ../, query strings, hashes and %20', async () => {
    const r = await resolveImagePath(root, 'blog/post.html', '../img/photo%20one.png?v=3#top');
    expect(r).toMatchObject({ status: 'found', key: 'img/photo one.png' });
  });

  it('resolves root-relative paths from the project root', async () => {
    const r = await resolveImagePath(root, 'blog/post.html', '/img/logo.png');
    expect(r.status === 'found' && (await r.file.text())).toBe('root-logo');
  });

  it('falls back to the project root for site-root style relative paths', async () => {
    const r = await resolveImagePath(root, 'blog/post.html', 'img/photo%20one.png');
    expect(r).toMatchObject({ status: 'found', key: 'img/photo one.png' });
  });

  it('reports online images as remote and refuses to climb above the root', async () => {
    expect((await resolveImagePath(root, 'index.html', 'https://cdn.example.com/a.png')).status).toBe('remote');
    expect((await resolveImagePath(root, 'index.html', '//cdn.example.com/a.png')).status).toBe('remote');
    expect((await resolveImagePath(root, 'index.html', '../../etc/passwd')).status).toBe('missing');
  });

  it('decodes data: URIs', async () => {
    const r = await resolveImagePath(root, 'index.html', 'data:image/png;base64,aGk=');
    expect(r.status === 'found' && (await r.file.text())).toBe('hi');
  });
});
