import React, { useEffect, useState } from 'react';
import { Copy, FilePlus2 } from 'lucide-react';
import { Button } from '../ui/controls';
import { Sheet, useFeedback } from '../ui/overlays';

const FILE = 'alt-text.yml';

const workflow = (missing: number) => `name: Alt text

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  alt-text:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: cyogesh56/Alt-Tag-Studio@main
        with:
          fail-on: missing
          max-missing: ${missing}
`;

/** Adds a small file to the project that makes GitHub check every change for missing alt text. */
export const GithubCheck: React.FC<{ open: boolean; onClose: () => void; root: any; missing: number }> = ({ open, onClose, root, missing }) => {
  const { toast } = useFeedback();
  const [current, setCurrent] = useState<string | null>(null);
  const text = workflow(missing);
  const folder = async (create: boolean) => (await root.getDirectoryHandle('.github', { create })).getDirectoryHandle('workflows', { create });
  useEffect(() => {
    if (!open) return;
    setCurrent(null);
    (async () => setCurrent(await (await (await (await folder(false)).getFileHandle(FILE)).getFile()).text()))().catch(() => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    try {
      const writable = await (await (await folder(true)).getFileHandle(FILE, { create: true })).createWritable();
      await writable.write(text);
      await writable.close();
      toast('GitHub check added. Commit and push it to turn it on.', 'success');
      onClose();
    } catch {
      toast('The file could not be written. You can copy the text instead.', 'error');
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Check alt text on GitHub" className="max-w-xl">
      <div className="flex flex-col gap-4 overflow-y-auto p-6">
        <p className="text-sm text-muted">
          GitHub will check every pull request and point out new images without alt text.
          {missing > 0 && ` ${missing} image${missing === 1 ? ' is' : 's are'} missing alt text today, so the check allows ${missing} and fails on any more. Lower the number as you fix them.`}
        </p>
        <pre tabIndex={0} aria-label={`Contents of .github/workflows/${FILE}`} className="overflow-x-auto rounded-xl bg-sunken p-4 font-mono text-xs leading-5">{text}</pre>
        <p className="text-xs text-muted">Saved as <span className="font-mono">.github/workflows/{FILE}</span></p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => navigator.clipboard.writeText(text).then(() => toast('Copied.', 'success'))}><Copy size={16} aria-hidden="true" /> Copy</Button>
          <Button variant="primary" disabled={current === text} onClick={add}><FilePlus2 size={16} aria-hidden="true" /> {current === text ? 'Already added' : current ? 'Replace existing check' : 'Add to project'}</Button>
        </div>
      </div>
    </Sheet>
  );
};
