// What AI apps can ask Alt-Tag Studio to do.
import fs from 'node:fs/promises';
import path from 'node:path';
import { AltTextPrefs, buildPrompt, DEFAULT_ALT_PREFS } from '../lib/prompt';
import { formatOf, isEditableFile } from '../lib/formats';
import { getImageContext, parseImages, writeAltText } from '../lib/images';
import { resolveImagePath } from '../lib/pages';
import { auditSite } from '../lib/website';
import { checkFolder, folderHandle, insideFolder, readPage, totalsOf } from './files';
import { summaryLine } from './report';
import { fetchSafely, isPrivateHost, visitSite, SiteOptions } from './web';

const text = (description: string) => ({ type: 'string' as const, description });
const FOLDER = text('One of the folders returned by list_folders.');
const PAGE = text('Path of the file inside the folder, as returned by check_folder.');
const IMAGE = { type: 'integer' as const, minimum: 1, description: 'Number of the image in that file, as returned by check_folder.' };
const reads = (title: string, openWorldHint = false) => ({ title, readOnlyHint: true, openWorldHint });

export const TOOLS = [
  {
    name: 'list_folders',
    description: 'List the website folders the user allows AI apps to use.',
    inputSchema: { type: 'object' as const, properties: {} },
    annotations: reads('List website folders'),
  },
  {
    name: 'check_folder',
    description: 'Find images without alt text, or with alt text that looks wrong, in a website folder (HTML, Markdown, React, Vue and Astro files).',
    inputSchema: {
      type: 'object' as const,
      properties: { folder: FOLDER, include_decorative: { type: 'boolean' as const, description: 'Also list images marked decorative (empty alt).' }, start: { type: 'integer' as const, minimum: 0, description: 'Skip this many results, to continue a long list.' } },
      required: ['folder'],
    },
    annotations: reads('Check a folder'),
  },
  {
    name: 'get_image',
    description: 'See one image from a page, with the text around it and the user’s rules for writing alt text. Call this before set_alt_text.',
    inputSchema: { type: 'object' as const, properties: { folder: FOLDER, page: PAGE, image: IMAGE }, required: ['folder', 'page', 'image'] },
    annotations: reads('Look at an image'),
  },
  {
    name: 'set_alt_text',
    description: 'Write alt text for one image into its file. Use an empty string only for images that are purely decorative.',
    inputSchema: {
      type: 'object' as const,
      properties: { folder: FOLDER, page: PAGE, image: IMAGE, src: text('The image address returned by check_folder or get_image, to be sure it is the right image.'), alt: text('The alt text, as plain text.') },
      required: ['folder', 'page', 'image', 'src', 'alt'],
    },
    annotations: { title: 'Write alt text', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'check_website',
    description: 'Find images without alt text on a live website, starting from an address and following its own links. Cannot change the website.',
    inputSchema: { type: 'object' as const, properties: { url: text('Web address to start from.'), max_pages: { type: 'integer' as const, minimum: 1, maximum: 50, description: 'How many pages to open (default 10).' } }, required: ['url'] },
    annotations: reads('Check a website', true),
  },
  {
    name: 'get_website_image',
    description: 'See an image found by check_website, with the text around it and the user’s rules for writing alt text.',
    inputSchema: { type: 'object' as const, properties: { page: text('Page address returned by check_website.'), src: text('Image address returned by check_website.') }, required: ['page', 'src'] },
    annotations: reads('Look at a website image', true),
  },
];

export interface ToolHost {
  folders: () => string[];
  canWrite: () => boolean;
  prefs: () => Partial<AltTextPrefs>;
  /** Make an image small enough, and in a format, that AI apps accept. */
  prepare: (image: File) => Promise<{ data: string; mimeType: string }>;
  render?: SiteOptions['render'];
  onWritten: () => void;
}

class ToolError extends Error {}
const PAGE_SIZE = 100;

export const createTools = (host: ToolHost) => {
  let site: ReturnType<typeof auditSite> = [];
  let siteIsPrivate = false;

  const folder = (args: any) => {
    const found = host.folders().find((f) => f === args.folder || path.resolve(f) === path.resolve(String(args.folder)));
    if (!found) throw new ToolError('The user has not allowed that folder. Use one from list_folders, or ask them to add it in Alt-Tag Studio under Settings > Connections.');
    return found;
  };
  const load = async (args: any) => {
    const root = folder(args);
    const page = String(args.page);
    if (!isEditableFile(path.basename(page))) throw new ToolError('That is not a page Alt-Tag Studio can edit.');
    const content = await readPage(root, page).catch((e) => { throw new ToolError(e.code === 'ENOENT' ? 'There is no such file. Run check_folder again.' : e.message); });
    const format = formatOf(page);
    const image = parseImages(content, format)[Number(args.image) - 1];
    if (!image) throw new ToolError('There is no image with that number. Run check_folder again.');
    return { root, page: page.split(path.sep).join('/'), content, format, image };
  };
  const describe = async (file: File | null, facts: Record<string, unknown>, prompt: string, why = 'The image could not be opened, so describe it only if the user can tell you what it shows.') => {
    let picture: { data: string; mimeType: string } | null = null;
    if (file) picture = await host.prepare(file).catch(() => null);
    return [
      ...(picture ? [{ type: 'image' as const, ...picture }] : []),
      { type: 'text' as const, text: `${JSON.stringify(facts, null, 2)}\n\n${picture ? prompt : why}` },
    ];
  };
  const prompt = (ctx: any) => buildPrompt({ ...DEFAULT_ALT_PREFS, ...host.prefs() }, ctx);

  const run: Record<string, (args: any) => Promise<any[] | object>> = {
    list_folders: async () => {
      const folders = host.folders();
      return { folders, can_write: host.canWrite(), ...(folders.length ? {} : { note: 'None yet. The user can add one in Alt-Tag Studio under Settings > Connections.' }) };
    },
    check_folder: async (args) => {
      const pages = await checkFolder(folder(args));
      const all = pages.flatMap((p) => p.audit.issues.filter((i) => args.include_decorative || i.kind !== 'decorative')
        .map((i) => ({ page: p.path, image: i.index + 1, line: i.line, src: i.src, problem: i.kind === 'missing' ? 'missing alt text' : i.reason, ...(i.alt ? { alt: i.alt } : {}) })));
      const start = Math.max(0, Number(args.start) || 0);
      const more = all.length - start - PAGE_SIZE;
      return { summary: summaryLine(totalsOf(pages)), images: all.slice(start, start + PAGE_SIZE), ...(more > 0 ? { more, next_start: start + PAGE_SIZE } : {}) };
    },
    get_image: async (args) => {
      const { root, page, content, format, image } = await load(args);
      const found = image.originalSrc ? await resolveImagePath(folderHandle(root), page, image.originalSrc) : null;
      return describe(found?.status === 'found' ? found.file : null, { page, image: Number(args.image), src: image.originalSrc ?? '', current_alt: image.alt }, prompt(getImageContext(content, image, format)),
        image.srcExpr ? `Code chooses this image (${image.srcExpr}), so there is no single file to look at.` : found?.status === 'remote' ? 'This image is hosted online, not in the folder.' : undefined);
    },
    set_alt_text: async (args) => {
      if (!host.canWrite()) throw new ToolError('The user has turned off writing for AI apps. They can turn it on in Alt-Tag Studio under Settings > Connections.');
      if (typeof args.alt !== 'string' || args.alt.length > 1000) throw new ToolError('alt must be text of at most 1,000 characters.');
      const { root, page, content, image } = await load(args);
      if ((image.originalSrc ?? '') !== args.src) throw new ToolError(`Image ${args.image} is now "${image.originalSrc ?? ''}". The file changed, so run check_folder again.`);
      if (image.altExpr) throw new ToolError(`Code provides this alt text (${image.altExpr}), so it should be changed there.`);
      if (content.includes('\uFFFD')) throw new ToolError('This file is not saved as UTF-8, so writing to it could damage it.');
      await fs.writeFile(await insideFolder(root, page), writeAltText(content, image, args.alt));
      host.onWritten();
      return { saved: true, page, image: Number(args.image), alt: args.alt };
    },
    check_website: async (args) => {
      const visit = await visitSite(String(args.url), { maxPages: Math.min(50, Math.max(1, Number(args.max_pages) || 10)), render: host.render });
      site = auditSite(visit.pages);
      siteIsPrivate = await isPrivateHost(new URL(visit.pages[0].url)).catch(() => false);
      const issues = site.flatMap((p) => p.audit.issues.filter((i) => i.kind !== 'decorative')
        .map((i) => ({ page: p.url, src: i.src?.slice(0, 500), problem: i.kind === 'missing' ? 'missing alt text' : i.reason, ...(i.alt ? { alt: i.alt } : {}), ...(i.alsoOn ? { also_on_pages: i.alsoOn } : {}) })));
      return {
        summary: summaryLine(totalsOf(site)), images: issues.slice(0, PAGE_SIZE), ...(issues.length > PAGE_SIZE ? { not_shown: issues.length - PAGE_SIZE } : {}),
        ...(visit.more ? { pages_not_opened: visit.more } : {}), ...(visit.failed.length ? { failed: visit.failed.slice(0, 20) } : {}),
      };
    },
    get_website_image: async (args) => {
      const page = site.find((p) => p.url === args.page);
      // Only addresses that were found on the page can be opened.
      const image = page?.images.find((i) => i.originalSrc === args.src);
      if (!page || !image) throw new ToolError('Run check_website first, and use a page and src it returned.');
      const r = await fetchSafely(image.originalSrc!, { allowPrivate: siteIsPrivate, accept: 'image/*', maxBytes: 20e6 }).catch(() => null);
      const file = r && r.status < 400 ? new File([new Uint8Array(r.body)], 'image', { type: r.type.split(';')[0] }) : null;
      return describe(file, { page: page.url, src: image.originalSrc, current_alt: image.alt }, prompt(getImageContext(page.html, image, 'html')));
    },
  };

  return async (name: string, args: any) => {
    try {
      if (!Object.hasOwn(run, name)) throw new ToolError('Unknown tool.');
      const result = await run[name](args ?? {});
      return { content: Array.isArray(result) ? result : [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    } catch (e: any) {
      return { isError: true, content: [{ type: 'text', text: e?.message || 'Something went wrong.' }] };
    }
  };
};
