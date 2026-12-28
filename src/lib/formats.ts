// The kinds of files Alt-Tag Studio understands.

export type PageFormat = 'html' | 'md' | 'jsx' | 'vue' | 'astro';

const BY_EXTENSION: Record<string, PageFormat> = {
  html: 'html', htm: 'html', md: 'md', markdown: 'md', jsx: 'jsx', tsx: 'jsx', js: 'jsx', vue: 'vue', astro: 'astro',
};
// Tests and stories never reach visitors.
const NOT_A_PAGE = /\.(test|spec|stories|story|config|min)\.[a-z]+$/i;

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

export const isEditableFile = (name: string) => name.includes('.') && extensionOf(name) in BY_EXTENSION && !NOT_A_PAGE.test(name);

export const formatOf = (name: string): PageFormat => BY_EXTENSION[extensionOf(name)] ?? 'html';

/** Component files usually have no images, so they are only listed once one is found. */
export const isComponentFile = (name: string) => !['html', 'md'].includes(formatOf(name));

/** Bigger script files are bundles, not something a person edits. */
export const MAX_COMPONENT_CHARS = 600_000;
