// A small line-based highlighter. Only the lines on screen are tokenised, so the
// size of the file doesn't affect how fast the interface responds.

export type TokenKind = 'tag' | 'attr' | 'string' | 'comment' | 'heading' | 'text';
export interface Token {
  kind: TokenKind;
  text: string;
  /** Offset inside the line. */
  start: number;
}

/** What a line starts inside of. */
export type LineState = 'text' | 'tag' | 'comment' | '"' | "'";

export interface CodeModel {
  /** Offset of each line's first character. */
  starts: number[];
  states: LineState[];
}

const TAG_OPEN = /<(?=[a-z/!?])/i;

/** One pass over the text that records where lines start and what they start inside of. */
export function buildCodeModel(content: string, mixedCode = false): CodeModel {
  const starts = [0];
  const states: LineState[] = ['text'];
  let state: LineState = 'text';
  for (let i = 0; i < content.length; i++) {
    const c = content.charCodeAt(i);
    if (c === 10) {
      starts.push(i + 1);
      // In React and Astro files "<" can also mean "less than", so a wrong guess must not outlive its line.
      if (mixedCode) state = 'text';
      states.push(state);
      continue;
    }
    if (state === 'text') {
      if (c === 60) {
        if (content.startsWith('<!--', i)) { state = 'comment'; i += 3; }
        else if (TAG_OPEN.test(content.slice(i, i + 2))) state = 'tag';
      }
    } else if (state === 'comment') {
      if (c === 45 && content.startsWith('-->', i)) { state = 'text'; i += 2; }
    } else if (state === 'tag') {
      if (c === 62) state = 'text';
      else if (c === 34) state = '"';
      else if (c === 39) state = "'";
    } else if ((state === '"' && c === 34) || (state === "'" && c === 39)) {
      state = 'tag';
    }
  }
  return { starts, states };
}

export const lineText = (content: string, model: CodeModel, line: number) => {
  const end = line + 1 < model.starts.length ? model.starts[line + 1] - 1 : content.length;
  return content.slice(model.starts[line], end).replace(/\r$/, '');
};

/** Line number (0-based) that contains `offset`. */
export const lineOf = (model: CodeModel, offset: number) => {
  let lo = 0;
  let hi = model.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (model.starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
};

export function tokenizeLine(text: string, initial: LineState, isMarkdown = false): Token[] {
  const out: Token[] = [];
  let state = initial;
  let pos = 0;
  const push = (kind: TokenKind, end: number) => {
    if (end > pos) out.push({ kind, text: text.slice(pos, end), start: pos });
    pos = end;
  };
  if (isMarkdown && state === 'text' && /^#{1,6}\s/.test(text)) {
    push('heading', text.length);
    return out;
  }
  while (pos < text.length) {
    if (state === 'comment') {
      const end = text.indexOf('-->', pos);
      push('comment', end === -1 ? text.length : end + 3);
      if (end !== -1) state = 'text';
    } else if (state === '"' || state === "'") {
      const end = text.indexOf(state, pos);
      push('string', end === -1 ? text.length : end + 1);
      if (end !== -1) state = 'tag';
    } else if (state === 'tag') {
      const rest = text.slice(pos);
      const m = /^(?:\s+|\/?>|\?>|["']|=|[^\s=>"']+)/.exec(rest);
      const t = m ? m[0] : rest[0];
      if (t === '"' || t === "'") {
        const end = text.indexOf(t, pos + 1);
        push('string', end === -1 ? text.length : end + 1);
        state = end === -1 ? t : 'tag';
      } else if (t.endsWith('>')) {
        push('tag', pos + t.length);
        state = 'text';
      } else {
        push(/^[\s=]/.test(t) ? 'text' : 'attr', pos + t.length);
      }
    } else {
      const rel = text.slice(pos).search(TAG_OPEN);
      if (rel === -1) {
        push('text', text.length);
      } else {
        push('text', pos + rel);
        if (text.startsWith('<!--', pos)) {
          state = 'comment';
        } else {
          push('tag', pos + /^<[/!?]?[a-z0-9:-]*/i.exec(text.slice(pos))![0].length);
          state = 'tag';
        }
      }
    }
  }
  return out;
}
