// Turns check results into text for a terminal, GitHub or another program.
import type { CheckedPage, Totals } from './files';

// Page content ends up in these messages, so everything GitHub treats specially is escaped.
const data = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const property = (s: string) => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
const cell = (s: string) => s.replace(/\s+/g, ' ').replace(/[\\`*_{}[\]()#+!|<>~@]/g, (c) => `&#${c.charCodeAt(0)};`);
const short = (s: string, max = 90) => (s.length > max ? `${s.slice(0, max)}…` : s);

const nameOf = (src: string | null) => (src ? short(src.startsWith('data:') ? 'embedded image' : src) : 'image');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const summaryLine = (t: Totals) =>
  t.images === 0 ? 'No images found.' : `${plural(t.images, 'image')} in ${plural(t.pages, 'file')}: ${t.missing} missing alt text, ${t.suspicious} to review, ${t.decorative} decorative.`;

export const asText = (pages: CheckedPage[], t: Totals) => {
  const lines: string[] = [];
  for (const p of pages) {
    const issues = p.audit.issues.filter((i) => i.kind !== 'decorative');
    if (p.error) lines.push('', p.path, `  could not be read: ${p.error}`);
    if (!issues.length) continue;
    lines.push('', p.path);
    // Control characters could otherwise restyle the terminal.
    for (const i of issues) lines.push(`  ${String(i.line).padStart(5)}  ${i.kind === 'missing' ? 'missing' : 'review '}  ${nameOf(i.src)}${i.kind === 'missing' ? '' : `  (${i.reason})`}`.replace(/[\x00-\x1f\x7f]/g, ' '));
  }
  return [...lines, '', summaryLine(t)].join('\n').trimStart();
};

/** Notes GitHub shows on the changed lines of a pull request. `prefix` is the checked folder inside the repository. */
export const asAnnotations = (pages: CheckedPage[], prefix: string, reviewIsError: boolean) =>
  pages.flatMap((p) => p.audit.issues.filter((i) => i.kind !== 'decorative').map((i) => {
    const level = i.kind === 'missing' || reviewIsError ? 'error' : 'warning';
    const title = i.kind === 'missing' ? 'Missing alt text' : 'Alt text needs review';
    return `::${level} file=${property(prefix + p.path)},line=${i.line},title=${property(title)}::${data(`${nameOf(i.src)}: ${i.reason}`)}`;
  }));

const MAX_ROWS = 200;
export const asMarkdown = (pages: CheckedPage[], t: Totals, passed: boolean) => {
  const rows = pages.flatMap((p) => p.audit.issues.filter((i) => i.kind !== 'decorative').map((i) => `| ${cell(p.path)} | ${i.line} | ${cell(nameOf(i.src))} | ${cell(i.reason)} |`));
  return [
    `## ${passed ? '✅' : '❌'} Alt text check`, '', summaryLine(t), '',
    ...(rows.length ? ['| File | Line | Image | Problem |', '| --- | --- | --- | --- |', ...rows.slice(0, MAX_ROWS)] : []),
    ...(rows.length > MAX_ROWS ? ['', `…and ${rows.length - MAX_ROWS} more.`] : []), '',
  ].join('\n');
};
