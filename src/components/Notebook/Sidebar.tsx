import React from 'react';
import { useNotebook } from '../../state/AppNotebookContext';
import { Database, X, Hash, BookCopy, Info, FolderOpen, Trash2, Search, HelpCircle, Sigma, Plus, Sliders } from 'lucide-react';
import { NotebookExplorer } from './NotebookExplorer';
import { DefineVariableModal } from './DefineVariableModal';
import { SYMBOL_CATEGORIES } from '../../constants/symbols';
import { EXAMPLES } from '../../constants/examples';
import DOMPurify from 'dompurify';
import { KatexRenderer } from '../UI/KatexRenderer';
import { useDarkMode } from '../../hooks/useDarkMode'; // Assuming this hook exists
import { cn } from '../../lib/utils'; // Assuming this utility exists
import type { Variable } from '../../types';
import { safeStorage } from '../../utils/safeStorage';

// Docs links must open in a new tab: navigating this tab away would discard the engine state
function sanitizeDocHtml(html: string): string {
    DOMPurify.addHook('afterSanitizeAttributes', (node) => {
        const href = node.tagName === 'A' ? node.getAttribute('href') : null;
        // In-page anchors (footnotes, citations) stay in place
        if (href && !href.startsWith('#')) {
            node.setAttribute('target', '_blank');
            node.setAttribute('rel', 'noopener noreferrer');
        }
    });
    try {
        return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
    } finally {
        DOMPurify.removeHook('afterSanitizeAttributes');
    }
}

const MIN_WIDTH = 250;
const NARROW_QUERY = '(max-width: 767px)';

interface SidebarProps {
    isOpen: boolean;
    onClose: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
    const { variables, activeDocumentation, setActiveDocumentation, openDocumentation, activeTab, setActiveTab, deleteVariable, searchDocs, searchResults, insertTextAtCursor, insertExample } = useNotebook();
    const [searchQuery, setSearchQuery] = React.useState('');
    const [expandedExampleCategory, setExpandedExampleCategory] = React.useState<string | null>(null);
    const [isDefineModalOpen, setIsDefineModalOpen] = React.useState(false);
    const [editingVariable, setEditingVariable] = React.useState<Variable | null>(null);
    useDarkMode(); // Use the dark mode hook to trigger re-renders for dark mode classes

    const [width, setWidth] = React.useState(() => {
        const saved = safeStorage.get('logos-sidebar-width');
        const parsed = saved ? Number.parseInt(saved, 10) : NaN;
        return Number.isFinite(parsed) && parsed >= MIN_WIDTH ? parsed : 320;
    });
    const [isResizing, setIsResizing] = React.useState(false);

    // On narrow screens the sidebar floats over the notebook instead of squeezing the editor
    const [isNarrow, setIsNarrow] = React.useState(() => window.matchMedia(NARROW_QUERY).matches);
    React.useEffect(() => {
        const mql = window.matchMedia(NARROW_QUERY);
        const onChange = (e: MediaQueryListEvent) => setIsNarrow(e.matches);
        mql.addEventListener('change', onChange);
        return () => mql.removeEventListener('change', onChange);
    }, []);

    const startResizing = React.useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        setIsResizing(true);
        // Start dragging immediately
        document.body.style.cursor = 'col-resize';
    }, []);

    const stopResizing = React.useCallback(() => {
        setIsResizing(false);
        safeStorage.set('logos-sidebar-width', width.toString());
        document.body.style.cursor = '';
    }, [width]);

    const resize = React.useCallback((e: MouseEvent) => {
        if (isResizing) {
            const newWidth = window.innerWidth - e.clientX;
            // Min 250px, Max 80% of window
            if (newWidth >= MIN_WIDTH && newWidth < window.innerWidth * 0.8) {
                setWidth(newWidth);
            }
        }
    }, [isResizing]);

    const containerRef = React.useRef<HTMLDivElement>(null);

    // Resizing logic
    React.useEffect(() => {
        if (isResizing) {
            window.addEventListener('mousemove', resize);
            window.addEventListener('mouseup', stopResizing);
        }
        return () => {
            window.removeEventListener('mousemove', resize);
            window.removeEventListener('mouseup', stopResizing);
        };
    }, [isResizing, resize, stopResizing]);

    // OLD KaTeX Effect removed in favor of KatexRenderer component

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault();
        if (searchQuery.trim()) {
            searchDocs(searchQuery.trim());
        }
    };

    const handleInsertSymbol = (code: string) => {
        // Snippets manage their own cursor position via placeholders
        const hasSnippet = /\$\{\d+:[^}]+\}/.test(code);
        const offset = hasSnippet ? 0 : (code.endsWith('()') ? -1 : 0);
        insertTextAtCursor(code, offset);
    };

    if (!isOpen) return null;

    return (
        <div
            className={cn(
                "print:hidden bg-white dark:bg-slate-900 border-l border-gray-200 dark:border-slate-800 flex flex-col shrink-0 h-full animate-in slide-in-from-right-10 duration-300 group/sidebar",
                isNarrow ? "absolute right-0 top-0 bottom-0 z-30 shadow-2xl" : "relative"
            )}
            style={isNarrow
                ? { width: 'min(100%, 360px)' }
                : { width: `${width}px`, minWidth: `${MIN_WIDTH}px`, maxWidth: '80vw', transition: isResizing ? 'none' : 'width 0.3s ease-in-out' }}
        >
            {/* Drag Handle (desktop only) */}
            {!isNarrow && (
                <div
                    className={`absolute left-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-blue-400 z-20 transition-colors ${isResizing ? 'bg-blue-500' : 'bg-transparent'}`}
                    onMouseDown={startResizing}
                />
            )}

            {/* Compact Header */}
            <div className="flex-none p-3 border-b border-gray-100 dark:border-slate-800 flex items-center gap-2 bg-gray-50/50 dark:bg-slate-900/50">
                <div className="flex-1 flex bg-gray-200/50 dark:bg-slate-800 p-1 rounded-lg border border-gray-200/50 dark:border-slate-700/50">
                    <button
                        onClick={() => setActiveTab('files')}
                        className={cn(
                            "flex-1 flex items-center justify-center p-2 rounded-md transition-all",
                            activeTab === 'files'
                                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm border border-gray-200/50 dark:border-slate-600/50'
                                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                        )}
                        title="File Explorer (Notebooks)"
                    >
                        <FolderOpen size={18} />
                    </button>
                    <button
                        onClick={() => setActiveTab('variables')}
                        className={cn(
                            "flex-1 flex items-center justify-center p-2 rounded-md transition-all",
                            activeTab === 'variables'
                                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm border border-gray-200/50 dark:border-slate-600/50'
                                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                        )}
                        title="Variable Inspector"
                    >
                        <Database size={18} />
                    </button>
                    <button
                        onClick={() => setActiveTab('documentation')}
                        className={cn(
                            "flex-1 flex items-center justify-center p-2 rounded-md transition-all",
                            activeTab === 'documentation'
                                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm border border-gray-200/50 dark:border-slate-600/50'
                                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                        )}
                        title="Documentation Search"
                    >
                        <HelpCircle size={18} />
                    </button>
                    <button
                        onClick={() => setActiveTab('symbols')}
                        className={cn(
                            "flex-1 flex items-center justify-center p-2 rounded-md transition-all",
                            activeTab === 'symbols'
                                ? 'bg-white dark:bg-slate-700 text-purple-600 dark:text-purple-400 shadow-sm border border-gray-200/50 dark:border-slate-600/50'
                                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                        )}
                        title="Common Symbols"
                    >
                        <Sigma size={18} />
                    </button>
                    <button
                        onClick={() => setActiveTab('examples')}
                        className={cn(
                            "flex-1 flex items-center justify-center p-2 rounded-md transition-all",
                            activeTab === 'examples'
                                ? 'bg-white dark:bg-slate-700 text-purple-600 dark:text-purple-400 shadow-sm border border-gray-200/50 dark:border-slate-600/50'
                                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                        )}
                        title="Examples"
                    >
                        <BookCopy size={18} />
                    </button>
                </div>

                <button
                    onClick={onClose}
                    className="p-2 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-slate-800 rounded-lg transition-all"
                    title="Close Sidebar"
                >
                    <X size={16} />
                </button>
            </div>

            <div
                ref={containerRef}
                className={`flex-1 overflow-y-auto ${isResizing ? 'select-none pointer-events-none' : ''}`}
            >
                {activeTab === 'files' ? (
                    <NotebookExplorer />
                ) : activeTab === 'variables' ? (
                    <div className="flex flex-col h-full">
                        {/* Variables Tab Header */}
                        <div className="p-3 border-b border-gray-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between sticky top-0 z-10">
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                                <Database size={14} className="text-blue-500" />
                                Variables ({variables.length})
                            </span>
                            <button
                                onClick={() => {
                                    setEditingVariable(null);
                                    setIsDefineModalOpen(true);
                                }}
                                className="flex items-center gap-1 px-2.5 py-1 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-600 dark:text-blue-400 text-xs font-bold rounded-md transition-all border border-blue-200 dark:border-blue-800 shadow-xs cursor-pointer"
                                title="Define new variable or set numerical assumptions"
                            >
                                <Plus size={13} />
                                Define Variable
                            </button>
                        </div>

                        {variables.length === 0 ? (
                            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center animate-in fade-in duration-500">
                                <div className="w-12 h-12 bg-gray-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                                    <Hash size={24} className="text-gray-300 dark:text-slate-600" />
                                </div>
                                <p className="text-sm text-gray-400 dark:text-slate-400 font-medium">No variables defined yet.</p>
                                <p className="text-xs text-gray-500 dark:text-slate-500 mt-2">Run a cell or define a variable with numerical ranges.</p>
                                <button
                                    onClick={() => {
                                        setEditingVariable(null);
                                        setIsDefineModalOpen(true);
                                    }}
                                    className="mt-4 flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all cursor-pointer"
                                >
                                    <Plus size={14} />
                                    Define Variable
                                </button>
                            </div>
                        ) : (
                            <div className="divide-y divide-gray-50 dark:divide-slate-800 animate-in fade-in slide-in-from-bottom-2 duration-300 overflow-y-auto flex-1">
                                {variables.map((v) => (
                                    <div key={v.name} className="p-4 hover:bg-gray-50 dark:hover:bg-slate-800/50 transition-colors group">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <div className="flex items-center gap-2 truncate">
                                                <span className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400 truncate">{v.name}</span>
                                                {v.rangeSummary && (
                                                    <span
                                                        className="px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold font-mono text-emerald-700 dark:text-emerald-300 rounded shadow-xs"
                                                        title={`Assumptions: ${v.rangeSummary}`}
                                                    >
                                                        {v.rangeSummary}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="px-1.5 py-0.5 bg-gray-100 dark:bg-slate-800 text-[10px] font-bold text-gray-500 dark:text-gray-400 rounded uppercase">
                                                    {v.type}
                                                </span>
                                                {v.assumptions != null && (
                                                    <button
                                                        onClick={() => {
                                                            setEditingVariable(v);
                                                            setIsDefineModalOpen(true);
                                                        }}
                                                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 p-1 hover:bg-blue-100 dark:hover:bg-blue-900/30 text-gray-400 dark:text-gray-500 hover:text-blue-600 dark:hover:text-blue-400 rounded transition-all cursor-pointer"
                                                        title="Set assumptions & numerical range"
                                                    >
                                                        <Sliders size={13} />
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => {
                                                        if (confirm(`Delete variable '${v.name}'?`)) {
                                                            deleteVariable(v.name);
                                                        }
                                                    }}
                                                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 p-1 hover:bg-red-100 dark:hover:bg-red-900/30 text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 rounded transition-all cursor-pointer"
                                                    title="Delete variable"
                                                >
                                                    <Trash2 size={12} />
                                                </button>
                                            </div>
                                        </div>
                                        <div className="font-mono text-[11px] text-gray-600 dark:text-gray-300 break-all bg-white dark:bg-slate-900 p-2 border border-gray-100 dark:border-slate-800 rounded-md shadow-sm group-hover:border-blue-100 dark:group-hover:border-blue-900 transition-colors">
                                            {v.value}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ) : activeTab === 'documentation' ? (
                    <div className="flex flex-col h-full">
                        <div className="p-4 border-b border-gray-100 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-10">
                            <form onSubmit={handleSearch} className="relative">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Search docs (e.g. sin, Matrix)..."
                                    className="w-full pl-9 pr-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900 focus:border-blue-300 dark:focus:border-blue-700 transition-all placeholder:text-gray-400 dark:placeholder:text-gray-500 text-gray-900 dark:text-gray-100"
                                />
                            </form>
                        </div>
                        {activeDocumentation ? (
                            <div className="p-5 animate-in fade-in slide-in-from-bottom-2 duration-300 flex-1 overflow-y-auto">
                                {searchResults && (
                                    <button
                                        onClick={() => setActiveDocumentation(null)}
                                        className="mb-4 text-xs flex items-center gap-1 text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors font-medium"
                                    >
                                        ← Back to results
                                    </button>
                                )}
                                <div className="mb-6">
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className="text-[10px] font-bold text-blue-500 dark:text-blue-400 uppercase tracking-widest">{activeDocumentation.module || 'Built-in'}</span>
                                    </div>
                                    <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-2 truncate">{activeDocumentation.name}</h3>
                                    {activeDocumentation.signature && (
                                        <div className="bg-gray-900 dark:bg-black rounded-lg p-3 font-mono text-xs text-blue-300 dark:text-blue-400 overflow-x-auto border border-gray-800 dark:border-slate-800 shadow-inner">
                                            <code className="whitespace-nowrap">{activeDocumentation.name}{activeDocumentation.signature}</code>
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-4">
                                    <div className="flex items-center gap-2 text-gray-400 dark:text-gray-500 border-b border-gray-100 dark:border-slate-800 pb-2">
                                        <Info size={14} />
                                        <span className="text-[10px] font-bold uppercase tracking-widest">Description</span>
                                    </div>
                                    {activeDocumentation.htmlContent ? (
                                    <div
                                        className="text-xs text-gray-700 dark:text-gray-300 font-sans leading-relaxed prose prose-sm prose-blue dark:prose-invert max-w-none 
                                                       prose-headings:text-gray-900 dark:prose-headings:text-gray-100 prose-headings:font-bold prose-headings:mb-2 prose-headings:mt-4
                                                       prose-p:mb-3 prose-p:mt-0
                                                       prose-ul:my-2 prose-li:my-0.5
                                                       prose-code:bg-gray-100 dark:prose-code:bg-slate-800 prose-code:px-1 prose-code:rounded prose-code:text-blue-600 dark:prose-code:text-blue-400
                                                       prose-pre:bg-gray-900 dark:prose-pre:bg-black prose-pre:text-blue-100 dark:prose-pre:text-blue-200"
                                        dangerouslySetInnerHTML={{
                                            __html: sanitizeDocHtml(activeDocumentation.htmlContent)
                                        }}
                                    />
                                    ) : (
                                        // A plain docstring is text, not markup ("x < y" must not be parsed as HTML)
                                        <pre className="text-xs text-gray-700 dark:text-gray-300 font-mono leading-relaxed whitespace-pre-wrap break-words">
                                            {activeDocumentation.docstring}
                                        </pre>
                                    )}
                                </div>
                            </div>
                        ) : searchResults ? (
                            <div className="divide-y divide-gray-50 dark:divide-slate-800 overflow-y-auto flex-1">
                                {/* Symbols (Name Match) */}
                                {searchResults.symbols.length > 0 && (
                                    <div className="p-2">
                                        <div className="px-2 py-1.5 text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider bg-gray-50/50 dark:bg-slate-800/50 rounded flex items-center gap-2">
                                            <span>Symbols</span>
                                            <span className="bg-gray-200 dark:bg-slate-700 text-gray-500 dark:text-gray-400 px-1.5 rounded-sm text-[9px]">{searchResults.symbols.length}</span>
                                        </div>
                                        <div className="mt-1 space-y-0.5">
                                            {searchResults.symbols.map((doc) => (
                                                <button
                                                    type="button"
                                                    key={doc.name}
                                                    onClick={() => openDocumentation(doc)}
                                                    className="w-full text-left p-2 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-md group transition-all"
                                                >
                                                    <div className="flex items-center justify-between">
                                                        <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 group-hover:text-blue-700 dark:group-hover:text-blue-300">{doc.name}</span>
                                                        <span className="text-[9px] text-gray-400 dark:text-gray-500 group-hover:text-blue-400 dark:group-hover:text-blue-300">{doc.module}</span>
                                                    </div>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Mentions (Docstring Match) */}
                                {searchResults.mentions.length > 0 && (
                                    <div className="p-2">
                                        <div className="px-2 py-1.5 text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider bg-gray-50/50 dark:bg-slate-800/50 rounded flex items-center gap-2">
                                            <span>Mentions</span>
                                            <span className="bg-gray-200 dark:bg-slate-700 text-gray-500 dark:text-gray-400 px-1.5 rounded-sm text-[9px]">{searchResults.mentions.length}</span>
                                        </div>
                                        <div className="mt-1 space-y-0.5">
                                            {searchResults.mentions.map((doc, idx) => (
                                                <button
                                                    type="button"
                                                    key={`${doc.name}-${idx}`}
                                                    onClick={() => openDocumentation(doc)}
                                                    className="w-full text-left p-2 hover:bg-purple-50 dark:hover:bg-purple-900/20 rounded-md group transition-all"
                                                >
                                                    <div className="flex items-center justify-between mb-1">
                                                        <span className="font-mono text-xs font-bold text-gray-700 dark:text-gray-200 group-hover:text-purple-700 dark:group-hover:text-purple-300">{doc.name}</span>
                                                        <span className="text-[9px] text-gray-400 dark:text-gray-500">{doc.module}</span>
                                                    </div>
                                                    {doc.snippet && (
                                                        <div className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight border-l-2 border-gray-200 dark:border-slate-700 pl-2 group-hover:border-purple-200 dark:group-hover:border-purple-800 font-sans">
                                                            {doc.snippet}
                                                        </div>
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {searchResults.symbols.length === 0 && searchResults.mentions.length === 0 && (
                                    <div className="p-8 text-center bg-gray-50 dark:bg-slate-800/50 m-4 rounded-lg border border-gray-100 dark:border-slate-700">
                                        <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">No results found.</p>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center p-8 text-center animate-in fade-in duration-500">
                                <div className="w-12 h-12 bg-gray-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                                    <BookCopy size={24} className="text-gray-300 dark:text-slate-600" />
                                </div>
                                <p className="text-sm text-gray-400 dark:text-slate-400 font-medium">No documentation loaded.</p>
                                <p className="text-xs text-gray-500 dark:text-slate-500 mt-2 italic">Search above to view documentation.</p>
                            </div>
                        )}
                    </div>
                ) : activeTab === 'symbols' ? (
                    <div className="flex flex-col h-full overflow-y-auto divide-y divide-gray-50 dark:divide-slate-800 animate-in fade-in slide-in-from-bottom-2 duration-300">
                        {SYMBOL_CATEGORIES.map((category) => (
                            <div key={category.category} className="p-2">
                                <h3 className="text-[10px] font-bold text-gray-400 dark:text-gray-500 mb-2 flex items-center gap-2">
                                    {category.category}
                                </h3>
                                <div className={`grid gap-1 ${category.layout === 'wide' ? 'grid-cols-2' : 'grid-cols-6'}`}>
                                    {category.items.map((item) => (
                                        <button
                                            key={item.name}
                                            onClick={() => handleInsertSymbol(item.code)}
                                            className={cn(
                                                "flex flex-col items-center justify-center p-0.5 rounded border border-gray-100 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-800/50 hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:border-blue-200 dark:hover:border-blue-800 transition-all group relative",
                                                category.layout === 'wide' ? 'h-9 w-full px-3' : (item.colSpan ? 'h-9 w-full' : 'h-9 w-9'),
                                                item.colSpan === 2 && "col-span-2"
                                            )}
                                            title={item.description ? `${item.name}: ${item.description}` : `${item.name} (${item.code})`}
                                        >
                                            <span className="text-sm text-gray-800 dark:text-gray-200 group-hover:scale-110 transition-transform">
                                                {item.icon ? (
                                                    <item.icon size={18} className="text-gray-600 dark:text-gray-400" />
                                                ) : item.label ? (
                                                    <span className={cn(
                                                        "text-gray-600 dark:text-gray-400",
                                                        category.layout === 'wide' ? 'font-sans text-xs font-semibold' : 'font-bold text-[11px]'
                                                    )}>
                                                        {item.label}
                                                    </span>
                                                ) : (
                                                    <KatexRenderer tex={item.latex} />
                                                )}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                ) : activeTab === 'examples' ? (
                    <div className="flex flex-col h-full overflow-y-auto animate-in fade-in slide-in-from-bottom-2 duration-300">
                        {EXAMPLES.map((category, catIdx) => {
                            const isExpanded = expandedExampleCategory === category.category;
                            return (
                                <div key={catIdx} className="border-b border-gray-100 dark:border-slate-800 last:border-b-0">
                                    <button
                                        onClick={() => setExpandedExampleCategory(prev => prev === category.category ? null : category.category)}
                                        className="w-full flex items-center justify-between px-4 py-3 bg-gray-50/50 dark:bg-slate-900 hover:bg-gray-100/80 dark:hover:bg-slate-800 transition-colors outline-none focus:outline-none"
                                    >
                                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                            {category.category}
                                        </span>
                                        {isExpanded ? (
                                            <FolderOpen size={14} className="text-blue-500 dark:text-blue-400" />
                                        ) : (
                                            <FolderOpen size={14} className="text-gray-400 dark:text-gray-600" />
                                        )}
                                    </button>

                                    {isExpanded && (
                                        <div className="bg-white dark:bg-slate-950">
                                            {category.items.map((example, itemIdx) => (
                                                <button
                                                    key={itemIdx}
                                                    onClick={() => insertExample(example.code)}
                                                    className="w-full text-left pl-8 pr-4 py-2 hover:bg-blue-50 dark:hover:bg-blue-900/10 transition-colors flex flex-col gap-0.5 outline-none focus:outline-none border-l-2 border-transparent hover:border-blue-500 dark:hover:border-blue-400"
                                                >
                                                    <div className="text-xs font-semibold text-gray-700 dark:text-gray-300 transition-colors flex items-center gap-2">
                                                        <span className="w-1 h-1 rounded-full bg-blue-400 dark:bg-blue-500"></span>
                                                        {example.title}
                                                    </div>
                                                    <div className="text-[10px] text-gray-400 dark:text-gray-500 font-mono truncate max-w-full opacity-80 pl-3">
                                                        {example.code.split('\n').find(line => !line.startsWith('#') && line.trim()) || 'Code...'}
                                                    </div>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                ) : null}
            </div>

            <DefineVariableModal
                isOpen={isDefineModalOpen}
                onClose={() => {
                    setIsDefineModalOpen(false);
                    setEditingVariable(null);
                }}
                initialVariable={editingVariable}
            />
        </div>
    );
};
