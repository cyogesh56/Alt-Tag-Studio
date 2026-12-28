import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PageFormat } from '../lib/formats';
import { ImageRef } from '../lib/images';
import { ImageStatus } from '../lib/status';
import { buildCodeModel, lineOf, lineText, Token, tokenizeLine, TokenKind } from '../lib/highlight';
import { StatusIcon, STATUS_TONE } from '../ui/status';
import { cn } from '../lib/utils';

const LINE = 20;
const OVERSCAN = 12;
/** Longer lines (minified pages) show an excerpt, centred on the selected image. */
const MAX_LINE = 3000;

const TONE: Record<TokenKind, string> = {
  tag: 'text-[var(--code-tag)]',
  attr: 'text-[var(--code-attr)]',
  string: 'text-[var(--code-string)]',
  comment: 'text-[var(--code-comment)]',
  heading: 'font-semibold',
  text: '',
};

const renderTokens = (tokens: Token[], from: number, to: number) =>
  tokens
    .filter((t) => t.start < to && t.start + t.text.length > from)
    .map((t) => (
      <span key={t.start} className={TONE[t.kind]}>{t.text.slice(Math.max(0, from - t.start), to - t.start)}</span>
    ));

interface CodePanelProps {
  fileName: string;
  content: string;
  format: PageFormat;
  images: ImageRef[];
  statuses: ImageStatus[];
  currentIndex: number;
  /** Image whose tag was just rewritten; it flashes once. */
  flash: { index: number; nonce: number } | null;
  onSelect: (index: number) => void;
}

export const CodePanel: React.FC<CodePanelProps> = memo(({ fileName, content, format, images, statuses, currentIndex, flash, onSelect }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);
  const model = useMemo(() => buildCodeModel(content, format === 'jsx' || format === 'astro'), [content, format]);
  const total = model.starts.length;
  const widest = useMemo(() => {
    let w = 0;
    for (let i = 0; i < total; i++) w = Math.max(w, (model.starts[i + 1] ?? content.length) - model.starts[i]);
    return Math.min(w, MAX_LINE + 2);
  }, [model, content, total]);

  useLayoutEffect(() => {
    const el = boxRef.current!;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    setHeight(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const current = images[currentIndex];
  const currentLine = current ? lineOf(model, current.startIndex) : 0;
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !current) return;
    const top = currentLine * LINE;
    const inView = top > el.scrollTop + LINE * 2 && top < el.scrollTop + el.clientHeight - LINE * 4;
    if (inView) return;
    const target = Math.max(0, top - el.clientHeight / 2);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Long jumps are instant: smooth-scrolling thousands of lines helps nobody.
    el.scrollTo({ top: target, left: 0, behavior: calm || Math.abs(target - el.scrollTop) > 2000 ? 'auto' : 'smooth' });
  }, [currentLine, currentIndex, fileName]); // eslint-disable-line react-hooks/exhaustive-deps

  const first = Math.max(0, Math.floor(scrollTop / LINE) - OVERSCAN);
  const last = Math.min(total - 1, Math.ceil((scrollTop + height) / LINE) + OVERSCAN);
  const gutter = `${Math.max(3, String(total).length) + 1}ch`;

  const rows: React.ReactNode[] = [];
  for (let n = first; n <= last; n++) {
    const lineStart = model.starts[n];
    let text = lineText(content, model, n);
    const fullLength = text.length;
    const here = images
      .map((img, i) => ({ i, from: img.startIndex - lineStart, to: img.endIndex - lineStart }))
      .filter((m) => m.from < fullLength && m.to > 0);
    let offset = 0;
    if (fullLength > MAX_LINE) {
      const focus = here.find((m) => m.i === currentIndex);
      offset = focus ? Math.max(0, focus.from - 200) : 0;
      text = text.slice(offset, offset + MAX_LINE);
    }
    const tokens = tokenizeLine(text, offset ? 'text' : model.states[n], format === 'md');
    const parts: React.ReactNode[] = [];
    let pos = 0;
    for (const m of here) {
      const from = Math.max(0, m.from - offset);
      const to = Math.min(text.length, m.to - offset);
      if (to <= from) continue;
      parts.push(<React.Fragment key={`t${pos}`}>{renderTokens(tokens, pos, from)}</React.Fragment>);
      const on = m.i === currentIndex;
      parts.push(
        <button
          key={`i${m.i}-${flash?.index === m.i ? flash.nonce : ''}`}
          type="button"
          tabIndex={-1}
          aria-current={on || undefined}
          onClick={() => onSelect(m.i)}
          className={cn('whitespace-pre rounded text-left transition-[background-color,box-shadow] duration-200', on ? 'bg-accent-soft shadow-[0_0_0_2px_var(--accent-soft),0_0_0_3px_var(--accent-ink)]' : 'hover:bg-pressed')}
          style={flash?.index === m.i ? { animation: 'flash 1200ms var(--ease-out)' } : undefined}
        >
          {renderTokens(tokens, from, to)}
        </button>,
      );
      pos = to;
    }
    parts.push(<React.Fragment key={`t${pos}`}>{renderTokens(tokens, pos, text.length)}</React.Fragment>);
    const mark = here[0];
    rows.push(
      <div key={n} className="absolute left-0 flex w-full whitespace-pre" style={{ top: n * LINE, height: LINE }}>
        <span aria-hidden="true" className="sticky left-0 z-10 flex shrink-0 select-none items-center justify-end gap-1 bg-surface pl-2 pr-4 text-muted" style={{ width: `calc(${gutter} + 48px)` }}>
          {mark && <span className={cn('mr-auto flex size-4 items-center justify-center rounded-full', STATUS_TONE[statuses[mark.i]])}><StatusIcon status={statuses[mark.i]} size={12} /></span>}
          {n + 1}
        </span>
        <span>
          {offset > 0 && <span className="text-muted">… </span>}
          {parts}
          {fullLength > offset + text.length && <span className="text-muted"> …</span>}
        </span>
      </div>,
    );
  }

  return (
    <div className="flex h-full flex-col bg-surface">
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-line px-4">
        <h2 className="text-sm font-medium">Code</h2>
        <span className="truncate text-xs text-muted">{total.toLocaleString()} lines</span>
      </header>
      <div
        ref={boxRef}
        tabIndex={0}
        role="region"
        aria-label={`Source code of ${fileName}`}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="min-h-0 flex-1 overflow-auto font-mono text-xs leading-5 outline-offset-[-2px]"
      >
        <div className="relative my-2" style={{ height: total * LINE, minWidth: `calc(${widest}ch + ${gutter} + 72px)` }}>{rows}</div>
      </div>
    </div>
  );
});
CodePanel.displayName = 'CodePanel';
