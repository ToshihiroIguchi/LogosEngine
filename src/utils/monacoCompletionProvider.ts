import type { languages } from 'monaco-editor';
import type { CompletionItem, CompletionResponse } from '../worker/workerTypes';
import { PALETTE_SNIPPETS, getCompletionTarget, shouldInsertCall } from './completionContext';

type Monaco = typeof import('monaco-editor');

let isRegistered = false;
let activeGetCompletions: ((code: string, position: number) => Promise<CompletionResponse>) | null = null;

export function updateActiveCompletionProvider(
    getCompletions: (code: string, position: number) => Promise<CompletionResponse>
): void {
    activeGetCompletions = getCompletions;
}

function toMonacoKind(monaco: Monaco, kind: CompletionItem['kind']): languages.CompletionItemKind {
    const kinds = monaco.languages.CompletionItemKind;
    switch (kind) {
        case 'Function': return kinds.Function;
        case 'Variable': return kinds.Variable;
        case 'Class': return kinds.Class;
        case 'Module': return kinds.Module;
        case 'Keyword': return kinds.Keyword;
        case 'Property': return kinds.Property;
        default: return kinds.Text;
    }
}

export function registerPythonCompletionProvider(
    monaco: Monaco,
    getCompletions: (code: string, position: number) => Promise<CompletionResponse>
): void {
    // Keep reference updated
    activeGetCompletions = getCompletions;

    if (isRegistered) {
        return;
    }

    monaco.languages.registerCompletionItemProvider('python', {
        triggerCharacters: ['.'],
        provideCompletionItems: async (model, position) => {
            const code = model.getValue();
            const offset = model.getOffsetAt(position);
            const target = getCompletionTarget(code, offset);
            if (!target) {
                return { suggestions: [] };
            }

            const word = model.getWordUntilPosition(position);
            const range = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endColumn: position.column
            };
            const lineContent = model.getLineContent(position.lineNumber);
            // The character after the word under the cursor: "(" means the call is already written
            const nextChar = lineContent.slice(position.column - 1).match(/^\w*(.?)/)?.[1] ?? '';
            const allowCall = shouldInsertCall(lineContent.slice(0, word.startColumn - 1), nextChar);
            const snippetRule = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;

            let completions: CompletionItem[] = [];
            if (activeGetCompletions) {
                try {
                    completions = (await activeGetCompletions(code, offset)).completions;
                } catch (err) {
                    console.error('[Monaco] Completion provider error:', err);
                }
            }

            const suggestions: languages.CompletionItem[] = completions.map(item => {
                const withCall = allowCall && item.call === true;
                return {
                    label: item.label,
                    kind: toMonacoKind(monaco, item.kind),
                    detail: item.detail,
                    documentation: item.documentation,
                    // Identifiers contain no snippet syntax, so they need no escaping
                    insertText: withCall ? `${item.label}($0)` : item.label,
                    insertTextRules: withCall ? snippetRule : undefined,
                    sortText: item.label,
                    range
                };
            });

            // Templates from the symbol palette work even before the engine is ready
            if (!target.isAttribute && allowCall) {
                const shadowed = new Set(completions
                    .filter(item => item.kind !== 'Function' && item.kind !== 'Class')
                    .map(item => item.label));
                for (const snippet of PALETTE_SNIPPETS) {
                    if (!snippet.name.startsWith(target.prefix) || shadowed.has(snippet.name)) continue;
                    suggestions.push({
                        label: { label: snippet.name, detail: ` ${snippet.title}`, description: 'template' },
                        kind: monaco.languages.CompletionItemKind.Snippet,
                        detail: snippet.description,
                        documentation: { value: '```python\n' + snippet.snippet.replace(/\$\{\d+:([^}]+)\}/g, '$1') + '\n```' },
                        insertText: snippet.snippet,
                        insertTextRules: snippetRule,
                        filterText: snippet.name,
                        // Right after the plain name
                        sortText: `${snippet.name}~${snippet.title}`,
                        range
                    });
                }
            }

            return { suggestions };
        }
    });
    isRegistered = true;
}
