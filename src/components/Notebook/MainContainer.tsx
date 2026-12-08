import React, { useState, useRef, useCallback } from 'react';
import {
    Download, PlayCircle, Loader2, Info, Upload,
    Square, Printer, Eraser, FileText, Code, RefreshCw,
    Pencil, Check, CheckCircle2, CloudUpload, MoreVertical, PanelLeft, AlertTriangle
} from 'lucide-react';
import { useNotebook } from '../../state/AppNotebookContext';
import { CellItem } from './CellItem';
import { ErrorBoundary } from '../ErrorBoundary';
import { ConfirmationModal } from './ConfirmationModal';
import { DisclaimerModal } from './DisclaimerModal';
import { Sidebar } from './Sidebar';
import { AppThemeToggle } from '../AppThemeToggle';
import { useExport } from '../../hooks/useExport';
import { useEscapeKey } from '../../hooks/useEscapeKey';

export const MainContainer: React.FC = () => {
    const {
        cells, addCell, executeAll, interrupt, isReady, initError, retryInit, importNotebook,
        isSidebarOpen, setIsSidebarOpen, clearAllOutputs, resetNotebook, isGraphicsReady,
        graphicsError, retryGraphics,
        fileList, currentNotebookId, hasRunningCells, saveStatus, saveError, hasConflict, resolveConflict, renameNotebook
    } = useNotebook();
    const { exportJson, exportJupyter } = useExport();
    const [showMenu, setShowMenu] = useState(false);
    useEscapeKey(showMenu, useCallback(() => setShowMenu(false), []));
    const [showDisclaimer, setShowDisclaimer] = useState(false);
    const [showResetConfirmation, setShowResetConfirmation] = useState(false);
    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [editTitleValue, setEditTitleValue] = useState('');
    const cancelTitleEditRef = useRef(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const currentNotebook = fileList.find(m => m.id === currentNotebookId);

    const isExecutingAny = cells.some(c => c.isExecuting);

    const handleReset = () => {
        setShowResetConfirmation(true);
    };

    const handleExport = () => {
        exportJson(cells, currentNotebook?.title || 'notebook');
    };

    const handleExportJupyter = () => {
        void exportJupyter(cells, currentNotebook?.title || 'notebook');
    };

    const handlePrint = () => {
        window.print();
    };

    const handleImport = () => {
        fileInputRef.current?.click();
    };

    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = JSON.parse(e.target?.result as string);
                void importNotebook(data, file.name);
            } catch {
                alert('Failed to parse the file. Please choose a LogosEngine JSON export or a Jupyter (.ipynb) notebook.');
            }
        };
        reader.onerror = () => alert('Failed to read the file.');
        reader.readAsText(file);

        // Reset input so the same file can be selected again
        event.target.value = '';
    };

    const startEditingTitle = () => {
        // Always start from the current name: it may have been renamed from the sidebar
        setEditTitleValue(currentNotebook?.title || '');
        cancelTitleEditRef.current = false;
        setIsEditingTitle(true);
    };

    const handleSaveTitle = async () => {
        const cancelled = cancelTitleEditRef.current;
        cancelTitleEditRef.current = false;
        setIsEditingTitle(false);
        if (!cancelled && editTitleValue.trim() && currentNotebookId && editTitleValue.trim() !== currentNotebook?.title) {
            await renameNotebook(currentNotebookId, editTitleValue.trim());
        }
    };

    return (
        <div id="app-root" className="h-screen bg-[#FDFDFD] dark:bg-slate-950 flex flex-col overflow-hidden">
            <input
                ref={fileInputRef}
                type="file"
                accept=".json,.ipynb"
                onChange={handleFileChange}
                className="hidden"
            />

            {/* Header - Fixed at top */}
            <header className="print:hidden flex-none bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-b border-gray-200/60 dark:border-slate-800/60 px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 shadow-sm z-30">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 min-w-0">
                    <div className="flex items-center gap-3">
                        <div className="bg-white dark:bg-slate-800 p-1.5 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm"><img src={`${import.meta.env.BASE_URL}logo.png`} alt="LogosCalc" className="w-8 h-8 object-contain" /></div>
                        <div className="flex items-center">
                            <h1 className="text-xl font-black text-gray-900 dark:text-gray-100 tracking-tighter">Logos<span className="text-purple-600 dark:text-purple-400">Calc</span></h1>
                        </div>
                    </div>

                    <div className="hidden sm:block h-8 w-px bg-gray-200" />

                    <div className="flex items-center gap-3 min-w-0">
                        {isEditingTitle ? (
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={editTitleValue}
                                    onChange={(e) => setEditTitleValue(e.target.value)}
                                    onKeyDown={(e) => {
                                        // Enter / Escape while an IME composes text only commit or cancel the conversion
                                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                        // Blur triggers the single save via onBlur (avoids saving twice on Enter)
                                        if (e.key === 'Enter') e.currentTarget.blur();
                                        if (e.key === 'Escape') {
                                            cancelTitleEditRef.current = true;
                                            e.currentTarget.blur();
                                        }
                                    }}
                                    onBlur={handleSaveTitle}
                                    autoFocus
                                    className="bg-gray-50 dark:bg-slate-800 border border-purple-200 dark:border-purple-800 rounded-lg px-3 py-1 text-sm font-bold text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-purple-100 dark:focus:ring-purple-900 min-w-[120px] sm:min-w-[200px] max-w-full"
                                />
                                <button onClick={handleSaveTitle} className="text-green-600 hover:bg-green-50 p-1.5 rounded-lg transition-colors" title="Save name"><Check size={16} /></button>
                            </div>
                        ) : (
                            <div
                                className="group flex items-center gap-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800 px-3 py-1.5 rounded-xl transition-all"
                                onClick={startEditingTitle}
                            >
                                <span className="text-lg font-bold text-gray-900 dark:text-gray-100 tracking-tight">
                                    {currentNotebook?.title || 'Loading...'}
                                </span>
                                <Pencil size={14} className="text-gray-300 dark:text-gray-600 group-hover:text-purple-400 opacity-0 group-hover:opacity-100 transition-all" />
                            </div>
                        )}

                        <div className="flex items-center gap-1.5 px-2 py-1 rounded-sm text-[10px] font-bold uppercase tracking-wider">
                            {saveStatus === 'error' ? (
                                <div className="flex items-center gap-1.5 text-red-600 bg-red-50 px-2 py-0.5 rounded-sm border border-red-100" title={saveError ?? undefined} role="alert">
                                    <AlertTriangle size={12} />
                                    <span>Not saved</span>
                                </div>
                            ) : saveStatus === 'saving' ? (
                                <div className="flex items-center gap-1.5 text-amber-500 bg-amber-50 px-2 py-0.5 rounded-sm border border-amber-100/50">
                                    <CloudUpload size={12} className="animate-bounce" />
                                    <span>Saving...</span>
                                </div>
                            ) : (
                                <div className="flex items-center gap-1.5 text-green-500 bg-green-50 px-2 py-0.5 rounded-sm border border-green-100/50">
                                    <CheckCircle2 size={12} />
                                    <span>Saved</span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {initError ? (
                        <div className="flex items-center gap-2 px-3 py-1.5 bg-red-50 rounded-sm border border-red-200" role="alert" title={initError}>
                            <span className="text-xs font-semibold text-red-600">Engine error</span>
                            <button
                                onClick={retryInit}
                                className="text-xs font-bold text-red-700 underline hover:text-red-900"
                            >
                                Restart
                            </button>
                        </div>
                    ) : !isReady ? (
                        <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 rounded-sm border border-amber-100/50">
                            <Loader2 className="animate-spin text-amber-500" size={14} />
                            <span className="text-xs font-semibold text-amber-600">Initializing...</span>
                        </div>
                    ) : graphicsError ? (
                        <div className="flex items-center gap-2 px-3 py-1.5 bg-orange-50 rounded-sm border border-orange-200" role="alert" title={graphicsError}>
                            <span className="text-xs font-semibold text-orange-700">Plotting unavailable</span>
                            <button
                                onClick={retryGraphics}
                                className="text-xs font-bold text-orange-800 underline hover:text-orange-950"
                            >
                                Retry
                            </button>
                        </div>
                    ) : !isGraphicsReady ? (
                        <div className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 rounded-sm border border-blue-100/50">
                            <Loader2 className="animate-spin text-blue-500" size={14} />
                            <span className="text-xs font-semibold text-blue-600">Engine Ready</span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2 px-3 py-1.5 bg-green-50 rounded-sm border border-green-100/50">
                            <CheckCircle2 className="text-green-500" size={14} />
                            <span className="text-xs font-semibold text-green-600">Ready</span>
                        </div>
                    )}
                    <div className="h-6 w-px bg-gray-200 dark:bg-slate-800 mx-2" />
                    <AppThemeToggle />
                    <div className="h-6 w-px bg-gray-200 dark:bg-slate-800 mx-2" />
                    <div className="flex items-center bg-gray-100/50 dark:bg-slate-800/50 p-1 rounded-xl border border-gray-200/50 dark:border-slate-700/50 gap-1">
                        <button
                            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                            className={`flex items-center justify-center w-8 h-8 rounded-lg shadow-sm border transition-all ${isSidebarOpen ? 'bg-blue-50 dark:bg-slate-700 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-slate-600' : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700'}`}
                            title={isSidebarOpen ? "Close Sidebar" : "Open Sidebar"}
                        >
                            <PanelLeft size={16} />
                        </button>

                        <div className="h-6 w-px bg-gray-200 mx-1" />

                        {hasRunningCells && (
                            <button onClick={interrupt} className="flex items-center gap-2 px-4 py-1.5 bg-red-50 text-red-600 rounded-lg shadow-sm border border-red-200 hover:bg-red-100 transition-all font-medium text-xs animate-pulse">
                                <Square size={14} fill="currentColor" />Stop
                            </button>
                        )}
                        <button
                            onClick={executeAll}
                            disabled={!isReady || isExecutingAny}
                            className="flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-lg shadow-md border border-blue-500 hover:bg-blue-700 transition-all font-bold text-xs disabled:opacity-50"
                        >
                            <PlayCircle size={14} />Run All
                        </button>

                        <div className="h-6 w-px bg-gray-200 mx-1" />

                        <div className="relative">
                            <button
                                onClick={() => { setShowMenu(!showMenu); }}
                                className={`p-1.5 rounded-lg transition-all ${showMenu ? 'bg-gray-200 dark:bg-slate-700 text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200/50 dark:hover:bg-slate-700/50'}`}
                                title="More Actions"
                            >
                                <MoreVertical size={18} />
                            </button>

                            {showMenu && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                                    <div className="absolute top-full mt-2 right-0 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl w-56 py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                                        <button onClick={() => { handleImport(); setShowMenu(false); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors">
                                            <Upload size={14} />Import (.json / .ipynb)
                                        </button>
                                        <button onClick={() => { handleExport(); setShowMenu(false); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors">
                                            <Download size={14} />Export JSON
                                        </button>
                                        <button onClick={() => { handleExportJupyter(); setShowMenu(false); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors">
                                            <Download size={14} className="text-orange-500" />Export Jupyter (.ipynb)
                                        </button>
                                        <button onClick={() => { handlePrint(); setShowMenu(false); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors">
                                            <Printer size={14} />Print / PDF
                                        </button>

                                        <div className="h-px bg-gray-100 dark:bg-slate-700 my-2" />

                                        <button onClick={() => { clearAllOutputs(); setShowMenu(false); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors">
                                            <Eraser size={14} />Clear All Outputs
                                        </button>

                                        <div className="h-px bg-gray-100 dark:bg-slate-700 my-2" />

                                        <button onClick={() => { handleReset(); setShowMenu(false); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors">
                                            <RefreshCw size={14} />Delete All Notebooks
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </header>

            {/* Other-tab conflict / storage problems */}
            {hasConflict && (
                <div role="alert" className="print:hidden flex-none flex items-center justify-center gap-3 px-6 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200">
                    <AlertTriangle size={14} />
                    <span>This notebook was changed in another browser tab. Automatic saving is paused.</span>
                    <button onClick={() => void resolveConflict('reload')} className="font-bold underline">Load the other version</button>
                    <button onClick={() => void resolveConflict('keep')} className="font-bold underline">Keep and overwrite with mine</button>
                </div>
            )}
            {saveStatus === 'error' && saveError && (
                <div role="alert" className="print:hidden flex-none flex items-center justify-center gap-2 px-6 py-2 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                    <AlertTriangle size={14} />
                    <span>Your changes could not be saved: {saveError}</span>
                </div>
            )}

            {/* Main Content Area + Sidebar */}
            <div className="relative flex-1 flex overflow-hidden">
                {/* Scrollable Notebook Area */}
                <div id="notebook-scroll-area" className="flex-1 flex flex-col min-w-0 overflow-y-auto scroll-smooth">
                    <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-12">
                        {/* Print-only Notebook Title */}
                        <h1 className="hidden print:block text-3xl font-black text-gray-900 mb-6 border-b border-gray-200 pb-4">
                            {currentNotebook?.title || 'Notebook'}
                        </h1>
                        <div className="space-y-4">
                            {cells.map((cell, index) => (
                                <ErrorBoundary key={cell.id} resetKeys={[cell.content, cell.type, cell.outputs]}>
                                    <CellItem cell={cell} index={index} />
                                </ErrorBoundary>
                            ))}
                        </div>
                        <div className="mt-12 flex flex-col items-center gap-6 pb-24 print:hidden">
                            <div className="flex items-center gap-4">
                                <button
                                    onClick={() => addCell('code')}
                                    className="group flex flex-col items-center gap-2 text-gray-300 dark:text-slate-500 hover:text-blue-500 dark:hover:text-blue-400 transition-all"
                                >
                                    <div className="p-3 border-2 border-dashed border-gray-200 dark:border-slate-800 rounded-2xl group-hover:border-blue-200 dark:group-hover:border-blue-900 group-hover:bg-blue-50/50 dark:group-hover:bg-blue-900/20 transition-all">
                                        <Code size={20} />
                                    </div>
                                    <span className="text-[9px] font-bold">Code Cell</span>
                                </button>
                                <div className="h-10 w-px bg-gray-100 dark:bg-slate-800" />
                                <button
                                    onClick={() => addCell('markdown')}
                                    className="group flex flex-col items-center gap-2 text-gray-300 dark:text-slate-500 hover:text-purple-500 dark:hover:text-purple-400 transition-all"
                                >
                                    <div className="p-3 border-2 border-dashed border-gray-200 dark:border-slate-800 rounded-2xl group-hover:border-purple-200 dark:group-hover:border-purple-900 group-hover:bg-purple-50/50 dark:group-hover:bg-purple-900/20 transition-all">
                                        <FileText size={20} />
                                    </div>
                                    <span className="text-[9px] font-bold">Markdown Cell</span>
                                </button>
                            </div>
                        </div>
                    </main>
                    <footer className="print:hidden py-6 px-4 sm:px-8 border-t border-gray-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-gray-50/50 dark:bg-slate-900/50 mt-auto">
                        <div className="flex items-center gap-3 text-xs text-gray-400 font-mono">
                            <span>PYTHON 3.13</span><span className="opacity-30">•</span><span>SYMPY CORE</span><span className="opacity-30">•</span><span>BROWSER-WASM</span>
                        </div>
                        <div className="flex items-center gap-3">
                            <button
                                onClick={() => setShowDisclaimer(true)}
                                className="text-[10px] font-bold text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 uppercase tracking-tighter hover:underline transition-all"
                            >
                                Legal & Risk
                            </button>
                            <div className="flex items-center gap-1.5 px-3 py-1 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-sm shadow-sm cursor-help hover:border-blue-300 dark:hover:border-blue-900 transition-colors">
                                <Info size={12} className="text-blue-500" /><span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-tighter">Computational Notebook Environment</span>
                            </div>
                        </div>
                    </footer>
                </div>

                {/* Docked Sidebar */}
                <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
            </div>

            <DisclaimerModal isOpen={showDisclaimer} onClose={() => setShowDisclaimer(false)} />
            <ConfirmationModal
                isOpen={showResetConfirmation}
                onClose={() => setShowResetConfirmation(false)}
                onConfirm={resetNotebook}
            />
        </div>
    );
};
