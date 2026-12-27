import { describe, expect, it } from 'vitest';
import { buildCodeModel, lineOf, lineText, tokenizeLine } from './highlight';

const page = '<!-- a\n<img src="x"> -->\n<p title="one\ntwo">Hi</p>\n<img src="a.png"\n  alt="A > B">\n';
const model = buildCodeModel(page);
const kinds = (line: number) => tokenizeLine(lineText(page, model, line), model.states[line]).map((t) => t.kind);

describe('highlight', () => {
  it('splits text into lines and finds them by offset', () => {
    expect(model.starts).toHaveLength(7);
    expect(lineText(page, model, 3)).toBe('two">Hi</p>');
    expect(lineOf(model, page.indexOf('Hi'))).toBe(3);
  });
  it('carries comments, strings and tags across lines', () => {
    expect(kinds(1)[0]).toBe('comment');
    expect(kinds(3)[0]).toBe('string');
    expect(kinds(5)).toContain('attr');
  });
  it('never loses a character', () => {
    for (let i = 0; i < model.starts.length; i++) {
      const text = lineText(page, model, i);
      expect(tokenizeLine(text, model.states[i]).map((t) => t.text).join('')).toBe(text);
    }
  });
});
