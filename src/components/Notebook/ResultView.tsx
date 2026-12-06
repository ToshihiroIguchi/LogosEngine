import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check, ChevronDown, Code, Table, FileText, Eraser, CornerDownRight } from 'lucide-react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import type { Output } from '../../types';
import { cn } from '../../lib/utils';

interface CellOutputProps {
    outputs: Output[];
    executionCount?: number;
    /** The result is still in the engine's Out[n] (false for outputs restored from storage). */
    isLive?: boolean;
    onFixError?: (variables: string[]) => void;
    onMathAction?: (action: string) => void;
    /** Inserts a new cell that refers to this result as Out[n], without running it. */
    onUseResult?: () => void;
    onClear?: () => void;
}

/** Copies text and reports success for a short while, for the check mark feedback. */
function useCopy(): [boolean, (text: string) => Promise<boolean>] {
    const [copied, setCopied] = useState(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => {
        if (timerRef.current) clearTimeout(timerRef.current);
    }, []);
    const copy = async (text: string) => {
        try {
            await navigator.clipboard.writeText(text);
        } catch (err) {
            console.error('Failed to copy text: ', err);
            return false;
        }
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2000);
        return true;
    };
    return [copied, copy];
}

const OutLabel: React.FC<{ executionCount?: number; isLive: boolean }> = ({ executionCount, isLive }) => {
    const [copied, copy] = useCopy();
    const labelClass = "text-[11px] font-bold font-mono tracking-tighter whitespace-nowrap";

    if (!executionCount) {
        return <span className={cn(labelClass, "text-gray-400 dark:text-slate-400")}>Out:</span>;
    }
    if (!isLive) {
        // Restored from storage or from before an engine restart: Out[n] does not exist in the engine
        return (
            <span
                className={cn(labelClass, "text-gray-300 dark:text-slate-600 cursor-help")}
                title={`Out[${executionCount}] is not available in this session. Run the cell again to use this result.`}
                data-testid="out-label-stale"
            >
                {`Out [${executionCount}]:`}
            </span>
        );
    }
    return (
        <button
            type="button"
            onClick={() => void copy(`Out[${executionCount}]`)}
            className={cn(labelClass, "text-gray-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer")}
            title={`Copy Out[${executionCount}] to use this result in another cell`}
            data-testid="out-label"
        >
            {copied ? 'Copied' : `Out [${executionCount}]:`}
        </button>
    );
};

export const ResultView: React.FC<CellOutputProps> = ({ outputs, executionCount, isLive = false, onFixError, onMathAction, onUseResult, onClear }) => {
    // Errors are always shown, even when Python gave them no message (assert False, raise ValueError())
    const validOutputs = outputs.filter(o => o.type === 'error' || (o.value && o.value.trim().length > 0));

    if (validOutputs.length === 0) return null;

    return (
        <div className="mt-1 space-y-4 border-l-2 border-gray-100 dark:border-slate-700 pl-4 py-2 bg-gray-50/30 dark:bg-slate-800/30 rounded-r-lg">
            {validOutputs.map((output, idx) => {
                const canReuse = output.type !== 'image' && !!output.isResult && isLive && !!executionCount;
                const showUseMenu = canReuse && !!onUseResult;
                const showMathMenu = canReuse && !!output.mathActions && !!onMathAction;
                return (
                <div key={`${output.timestamp}-${idx}`} className="group/output relative flex gap-4 animate-in fade-in slide-in-from-top-1 duration-300">
                    <div className="flex-shrink-0 w-14 pt-1 text-right">
                        {output.isResult && <OutLabel executionCount={executionCount} isLive={isLive} />}
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col gap-1 relative pr-10 [@media(hover:none)]:pr-0">
                        {output.type === 'latex' ? (
                            <LatexRenderer value={output.value} fallback={output.rawText} />
                        ) : output.type === 'image' ? (
                            <div className="py-2">
                                <img src={output.value} alt="Plot" className="max-w-full h-auto rounded shadow-sm bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-700" />
                            </div>
                        ) : output.type === 'error' ? (
                            <div className="bg-[#FFF5F5] dark:bg-red-950/30 rounded-lg border border-[#FFE3E3] dark:border-red-900/50 overflow-hidden shadow-sm">
                                <div className="p-3 flex gap-3 items-start">
                                    <div className="bg-[#FF9B9B] dark:bg-red-700 p-1.5 rounded-full shadow-inner mt-0.5">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className="text-[11px] font-bold text-[#E53E3E] dark:text-red-300 uppercase tracking-wider font-mono bg-white dark:bg-slate-900 px-2 py-0.5 rounded border border-[#FED7D7] dark:border-red-900/50">
                                                {output.errorName || 'Error'}
                                            </span>
                                            {output.lineNo && (
                                                <span className="text-[10px] text-[#A0AEC0] dark:text-slate-400 font-mono">
                                                    at line {output.lineNo}
                                                </span>
                                            )}
                                        </div>
                                        {output.value && (
                                            <div className="font-mono text-sm font-medium text-[#2D3748] dark:text-slate-200 leading-snug select-text whitespace-pre-wrap">
                                                {output.value}
                                            </div>
                                        )}
                                        {(output.missingVariables && output.missingVariables.length > 0) && onFixError && (
                                            <div className="mt-3 pt-2 border-t border-[#FFE3E3]/50 dark:border-red-900/30">
                                                <button
                                                    onClick={() => onFixError!(output.missingVariables!)}
                                                    className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-md text-xs font-medium transition-colors border border-blue-200 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 dark:text-blue-300 dark:border-blue-900"
                                                >
                                                    <span className="text-lg">💡</span>
                                                    Define <span className="font-mono bg-blue-100 dark:bg-blue-900/50 px-1 rounded mx-0.5 font-bold">
                                                        {output.missingVariables.join(', ')}
                                                    </span> as Symbol(s) & Insert
                                                </button>
                                            </div>
                                        )}
                                        {output.traceback && (
                                            <div className="mt-3 pt-2 border-t border-[#FFE3E3]/50 dark:border-red-900/30">
                                                <details className="group">
                                                    <summary className="text-[11px] text-[#E53E3E] dark:text-red-300 cursor-pointer hover:underline select-none flex items-center gap-1.5 font-bold transition-all w-fit opacity-80 hover:opacity-100">
                                                        <ChevronDown size={12} className="transition-transform group-open:rotate-180" />
                                                        Traceback
                                                    </summary>
                                                    <div className="mt-3 relative">
                                                        <pre className="text-[11px] text-[#C53030] dark:text-red-400 whitespace-pre-wrap font-mono bg-white/60 dark:bg-slate-900/60 p-3 rounded-lg border border-[#FED7D7]/50 dark:border-red-900/30 overflow-x-auto select-text leading-relaxed">
                                                            {output.traceback}
                                                        </pre>
                                                    </div>
                                                </details>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <pre className={cn(
                                "text-sm whitespace-pre-wrap font-mono leading-relaxed px-1",
                                output.stream === 'stderr'
                                    ? "text-amber-700 dark:text-amber-300"
                                    : "text-gray-800 dark:text-gray-200"
                            )}>
                                {output.value}
                            </pre>
                        )}

                        {/* Unified Toolbar */}
                        {/* Plots have nothing to copy as text, but can still be cleared */}
                        {(output.type !== 'image' || onClear) && (
                            // Hidden until hover and floating over the output; on touch screens (no hover) it is
                            // always shown, below the output so that it does not cover the result
                            <div className="absolute top-0 right-0 opacity-0 group-hover/output:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:self-end transition-opacity z-10">
                                <div className="flex items-center gap-0.5 p-1 bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm border border-gray-200 dark:border-slate-700 rounded-lg shadow-sm">
                                    {showUseMenu && (
                                        <>
                                            <UseResultMenu executionCount={executionCount!} onUse={onUseResult!} />
                                            <div className="w-px h-3 bg-gray-200 dark:bg-slate-700 mx-1" />
                                        </>
                                    )}
                                    {showMathMenu && (
                                        <>
                                            <MathActionMenu onAction={onMathAction!} />
                                            <div className="w-px h-3 bg-gray-200 dark:bg-slate-700 mx-1" />
                                        </>
                                    )}
                                    {output.type !== 'image' && <CopyMenu output={output} />}
                                    {onClear && (
                                        <>
                                            {output.type !== 'image' && <div className="w-px h-3 bg-gray-200 dark:bg-slate-700 mx-1" />}
                                            <ClearButton onClear={onClear} />
                                        </>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                );
            })}
        </div>
    );
};

const ClearButton: React.FC<{ onClear: () => void }> = ({ onClear }) => (
    <button
        onClick={onClear}
        className="p-1 px-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-colors"
        title="Clear Output"
    >
        <Eraser size={14} />
    </button>
);

/** Closes a dropdown when the user presses outside it. */
function useOutsideClose(menuRef: React.RefObject<HTMLDivElement | null>, close: () => void) {
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                close();
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [menuRef, close]);
}

const menuItemClass = "w-full text-left px-3 py-2 text-xs text-gray-700 dark:text-gray-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 flex items-center gap-2 transition-colors font-medium";

const UseResultMenu: React.FC<{ executionCount: number; onUse: () => void }> = ({ executionCount, onUse }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [copied, copy] = useCopy();
    const menuRef = useRef<HTMLDivElement>(null);
    const close = React.useCallback(() => setIsOpen(false), []);
    useOutsideClose(menuRef, close);
    const ref = `Out[${executionCount}]`;

    return (
        <div className={cn("relative", isOpen ? 'z-50' : '')} ref={menuRef}>
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="p-1 px-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded transition-colors flex items-center gap-1"
                title={`Use this result (${ref}) in another calculation`}
                data-testid="use-result-menu"
            >
                {copied ? <Check size={14} className="text-green-500" /> : <CornerDownRight size={14} />}
                <ChevronDown size={10} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div className="absolute top-full right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg shadow-xl z-50 py-1 min-w-[180px] animate-in fade-in zoom-in-95 duration-150">
                    <div className="px-3 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-gray-50 dark:border-slate-800 mb-1">
                        Use as <span className="font-mono normal-case">{ref}</span>
                    </div>
                    <button
                        onClick={() => {
                            onUse();
                            setIsOpen(false);
                        }}
                        className={menuItemClass}
                        data-testid="use-result-new-cell"
                    >
                        <CornerDownRight size={12} className="text-blue-400" />
                        Use in new cell
                    </button>
                    <button
                        onClick={async () => {
                            if (await copy(ref)) setIsOpen(false);
                        }}
                        className={menuItemClass}
                    >
                        <Copy size={12} className="text-blue-400" />
                        Copy reference
                    </button>
                </div>
            )}
        </div>
    );
};

const CopyMenu: React.FC<{ output: Output }> = ({ output }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [copied, copy] = useCopy();
    const menuRef = useRef<HTMLDivElement>(null);
    const close = React.useCallback(() => setIsOpen(false), []);
    useOutsideClose(menuRef, close);

    const handleCopy = async (text: string) => {
        if (await copy(text)) setIsOpen(false);
    };

    return (
        <div
            className={cn(
                "relative",
                isOpen ? 'z-50' : ''
            )}
            ref={menuRef}
        >
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="p-1 px-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded transition-colors flex items-center gap-1"
                title="Copy options"
            >
                {copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
                <ChevronDown size={10} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div className="absolute top-full right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg shadow-xl z-50 py-1 min-w-[140px] animate-in fade-in zoom-in-95 duration-150">
                    <button
                        onClick={() => handleCopy(
                            output.type === 'error'
                                ? [`${output.errorName || 'Error'}: ${output.value}`, output.traceback].filter(Boolean).join('\n\n')
                                : output.value
                        )}
                        className="w-full text-left px-3 py-2 text-xs text-gray-700 dark:text-gray-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 flex items-center gap-2 transition-colors font-medium border-b border-gray-50 dark:border-slate-700 last:border-0"
                    >
                        <FileText size={12} className="text-blue-400" />
                        {output.type === 'latex' ? 'Copy as LaTeX' : output.type === 'error' ? 'Copy error' : 'Copy text'}
                    </button>
                    {output.type === 'latex' && output.rawText && (
                        <button
                            onClick={() => handleCopy(output.rawText!)}
                            className="w-full text-left px-3 py-2 text-xs text-gray-700 dark:text-gray-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 flex items-center gap-2 transition-colors font-medium border-b border-gray-50 dark:border-slate-700 last:border-0"
                        >
                            <Code size={12} className="text-purple-400" />
                            Copy as Code
                        </button>
                    )}
                    {output.tsv && (
                        <button
                            onClick={() => handleCopy(output.tsv!)}
                            className="w-full text-left px-3 py-2 text-xs text-green-700 hover:bg-green-50 flex items-center gap-2 transition-colors font-medium"
                        >
                            <Table size={12} className="text-green-500" />
                            Copy for Excel
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

interface MathActionMenuProps {
    onAction: (action: string) => void;
}

const MathActionMenu: React.FC<MathActionMenuProps> = ({ onAction }) => {
    const [isOpen, setIsOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);
    const close = React.useCallback(() => setIsOpen(false), []);
    useOutsideClose(menuRef, close);

    const actions = [
        { label: 'Expand', value: 'expand', icon: 'Expand' },
        { label: 'Factor', value: 'factor', icon: 'Factor' },
        { label: 'Simplify', value: 'simplify', icon: '✨' },
        { label: 'Numerical', value: 'N', icon: '123' },
    ];

    return (
        <div
            className={cn(
                "relative",
                isOpen ? 'z-50' : ''
            )}
            ref={menuRef}
        >
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="p-1 px-1.5 text-gray-400 hover:text-purple-500 hover:bg-purple-50 dark:hover:bg-purple-900/20 rounded transition-colors flex items-center gap-1"
                title="Math actions"
            >
                <div className="font-mono text-[10px] font-bold">fx</div>
                <ChevronDown size={10} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div className="absolute top-full right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg shadow-xl z-50 py-1 min-w-[120px] animate-in fade-in zoom-in-95 duration-150">
                    <div className="px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-gray-50 dark:border-slate-800 mb-1">
                        Compute
                    </div>
                    {actions.map((action) => (
                        <button
                            key={action.value}
                            onClick={() => {
                                onAction(action.value);
                                setIsOpen(false);
                            }}
                            className="w-full text-left px-3 py-1.5 text-xs text-gray-700 dark:text-gray-300 hover:bg-purple-50 dark:hover:bg-purple-900/20 hover:text-purple-700 dark:hover:text-purple-300 flex items-center gap-2 transition-colors font-medium"
                        >
                            <span className="w-4 text-center opacity-70">{action.icon === '✨' ? '✨' : '𝑓'}</span>
                            {action.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};


const LatexRenderer: React.FC<{ value: string; fallback?: string }> = ({ value, fallback }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!containerRef.current) return;
        try {
            katex.render(value, containerRef.current, {
                throwOnError: true,
                displayMode: true,
                fleqn: true
            });
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setFailed(false);
        } catch {
            // KaTeX cannot draw every SymPy expression; show the plain text instead of red error markup
            setFailed(true);
        }
    }, [value]);

    // The math container stays mounted so a later value can render again after a failure
    return (
        <>
            {failed && (
                <pre className="text-gray-800 dark:text-gray-200 text-sm whitespace-pre-wrap font-mono leading-relaxed px-1">
                    {fallback || value}
                </pre>
            )}
            <div className={cn("overflow-x-auto py-1 text-blue-900 dark:text-blue-200 text-left", failed && "hidden")}>
                <div ref={containerRef} />
            </div>
        </>
    );
};
