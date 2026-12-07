import { SYMBOL_CATEGORIES } from '../constants/symbols';

export interface CompletionTarget {
    /** What the worker completes: a name ("sol") or an attribute chain ("M.de", "np.linalg."). */
    text: string;
    /** The identifier being typed (possibly empty right after a dot). */
    prefix: string;
    isAttribute: boolean;
}

/** Whether the end of a single line sits inside a string literal or a comment. Triple-quoted strings spanning lines are not tracked. */
export function isInStringOrComment(line: string): boolean {
    let quote: string | null = null;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quote) {
            if (ch === '\\') {
                i++;
            } else if (line.startsWith(quote, i)) {
                i += quote.length - 1;
                quote = null;
            }
        } else if (ch === '#') {
            return true;
        } else if (ch === '"' || ch === "'") {
            quote = line.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
            i += quote.length - 1;
        }
    }
    return quote !== null;
}

/**
 * Finds what to complete at the cursor. Returns null when there is nothing to complete:
 * an empty name, a comment or string, or an attribute of something that is not a plain
 * name chain (e.g. "f(x).di" or "1.5"), which could only be known by running code.
 */
export function getCompletionTarget(code: string, position: number): CompletionTarget | null {
    const before = code.slice(0, position);
    const line = before.slice(before.lastIndexOf('\n') + 1);
    if (isInStringOrComment(line)) return null;

    const match = line.match(/((?:[A-Za-z_]\w*\.)*)([A-Za-z_]\w*)?$/);
    if (!match) return null;
    const [whole, chain, prefix = ''] = match;
    if (!chain && !prefix) return null;

    // Attribute of a longer expression ("f(x).di", "a[0].T.", "1.e"): unknown without running code
    const charBefore = line[line.length - whole.length - 1];
    if (charBefore === '.') return null;
    return { text: chain + prefix, prefix, isAttribute: chain !== '' };
}

/**
 * Whether accepting a callable should also insert "()": not when the call is already
 * written, nor in statements that take a bare name (import, def, class, decorators).
 */
export function shouldInsertCall(lineBeforeWord: string, nextChar: string): boolean {
    if (nextChar === '(') return false;
    return !/^\s*(from|import)\b/.test(lineBeforeWord)
        && !/^\s*(def|class)\s+$/.test(lineBeforeWord)
        && !/^\s*@\s*$/.test(lineBeforeWord);
}

export interface PaletteSnippet {
    /** Function name the snippet completes, e.g. "integrate". */
    name: string;
    title: string;
    description: string;
    snippet: string;
}

/** Templates from the symbol palette that are a single call with placeholders, offered in the completion list. */
export const PALETTE_SNIPPETS: PaletteSnippet[] = SYMBOL_CATEGORIES.flatMap((category) =>
    category.items.flatMap((item) => {
        const name = item.code.match(/^([A-Za-z_]\w*)\(/)?.[1];
        if (!name || item.code.includes('\n') || !/\$\{\d+:/.test(item.code)) return [];
        return [{ name, title: item.name, description: item.description ?? '', snippet: item.code }];
    })
);
