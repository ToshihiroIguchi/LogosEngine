import { describe, expect, it } from 'vitest';
import { PALETTE_SNIPPETS, getCompletionTarget, isInStringOrComment, shouldInsertCall } from './completionContext';

const at = (code: string) => getCompletionTarget(code, code.length);

describe('getCompletionTarget', () => {
    it('completes plain names', () => {
        expect(at('y = sol')).toEqual({ text: 'sol', prefix: 'sol', isAttribute: false });
        expect(at('2x')).toEqual({ text: 'x', prefix: 'x', isAttribute: false });
    });

    it('completes attribute chains, also right after the dot', () => {
        expect(at('M.de')).toEqual({ text: 'M.de', prefix: 'de', isAttribute: true });
        expect(at('np.linalg.')).toEqual({ text: 'np.linalg.', prefix: '', isAttribute: true });
        expect(at('a = 1\nx.')).toEqual({ text: 'x.', prefix: '', isAttribute: true });
    });

    it('skips what cannot be resolved without running code', () => {
        expect(at('f(x).di')).toBeNull();
        expect(at('a[0].T.')).toBeNull();
        expect(at('1.5')).toBeNull();
        expect(at('1.e')).toBeNull();
        expect(at('x = ')).toBeNull();
    });

    it('skips strings and comments', () => {
        expect(at('print("sol')).toBeNull();
        expect(at('x = 1  # sol')).toBeNull();
        expect(at('"a#b" + sol')).toEqual({ text: 'sol', prefix: 'sol', isAttribute: false });
    });

    it('uses the cursor position, not the end of the code', () => {
        const code = 'M.de\nmore';
        expect(getCompletionTarget(code, 4)?.text).toBe('M.de');
    });
});

describe('isInStringOrComment', () => {
    it('tracks quotes, escapes and triple quotes on one line', () => {
        expect(isInStringOrComment('s = "a\\"b')).toBe(true);
        expect(isInStringOrComment("s = 'it''s' + x")).toBe(false);
        expect(isInStringOrComment('s = """doc')).toBe(true);
        expect(isInStringOrComment('s = """doc""" + x')).toBe(false);
    });
});

describe('shouldInsertCall', () => {
    it('adds a call unless it is written already or a bare name is expected', () => {
        expect(shouldInsertCall('y = ', '')).toBe(true);
        expect(shouldInsertCall('y = ', '(')).toBe(false);
        expect(shouldInsertCall('from sympy import ', '')).toBe(false);
        expect(shouldInsertCall('import ', '')).toBe(false);
        expect(shouldInsertCall('def ', '')).toBe(false);
        expect(shouldInsertCall('@', '')).toBe(false);
        expect(shouldInsertCall('A @ ', '')).toBe(true);
    });
});

describe('PALETTE_SNIPPETS', () => {
    it('offers single-call palette templates by function name', () => {
        const names = PALETTE_SNIPPETS.map((s) => s.name);
        expect(names).toEqual(expect.arrayContaining(['integrate', 'diff', 'limit', 'summation', 'series']));
        expect(names.filter((n) => n === 'integrate')).toHaveLength(2);
        // Multi-line templates (dsolve with a Function definition) would break an expression
        expect(names).not.toContain('f');
        expect(PALETTE_SNIPPETS.every((s) => !s.snippet.includes('\n'))).toBe(true);
    });
});
