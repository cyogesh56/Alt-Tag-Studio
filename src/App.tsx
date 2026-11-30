import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Settings, Sun, Moon, Zap, ArrowRight, Folder, FolderOpen, Check, Info, X, ExternalLink, Key, RotateCcw, Save, SaveAll, Copy, Type, ClipboardList } from 'lucide-react';
import { cn } from './lib/utils';
import { FileExplorer } from './components/FileExplorer';
import { Editor, EditorRef, FileStatus } from './components/Editor';
import { FileNode, saveProjectHandle, getProjectHandle, getProjectId, verifyPermission, buildFileTree, collectOpenDirs, EDITABLE_FILE_RE } from './lib/fileSystem';
import { ProviderDropdown } from './components/ProviderDropdown';
import { ProjectReport } from './components/ProjectReport';
import { EMPTY_KEYS, loadApiKeys, saveApiKeys } from './lib/keyStore';
import { AltTextPrefs, DEFAULT_ALT_PREFS, MODELS, testApiKey } from './lib/ai';

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
};

/** Status entries saved before v1.3 had no project id; give them to the first project opened. */
const adoptLegacyStatuses = (statuses: Record<string, FileStatus>, projectId: string) => {
  if (localStorage.getItem('legacyStatusesAdopted')) return statuses;
  localStorage.setItem('legacyStatusesAdopted', '1');
  const next: Record<string, FileStatus> = {};
  for (const [k, v] of Object.entries(statuses)) next[k.includes('::') ? k : `${projectId}::${k}`] = v;
  return next;
};

type AIProvider = 'gemini' | 'openai' | 'anthropic';

const PROVIDERS: Record<AIProvider, any> = {
  gemini: { id: 'gemini', name: 'Google Gemini', iconSrc: './icons/gemini.svg?v=2', color: 'text-indigo-500', bg: 'bg-indigo-50 dark:bg-indigo-500/10', border: 'border-indigo-100 dark:border-indigo-500/20', apiLink: 'https://aistudio.google.com/app/apikey' },
  openai: { id: 'openai', name: 'OpenAI ChatGPT', iconSrc: './icons/openai.svg?v=2', color: 'text-emerald-500', bg: 'bg-emerald-50 dark:bg-emerald-500/10', border: 'border-emerald-100 dark:border-emerald-500/20', apiLink: 'https://platform.openai.com/api-keys' },
  anthropic: { id: 'anthropic', name: 'Anthropic Claude', iconSrc: './icons/anthropic.svg?v=2', color: 'text-amber-500', bg: 'bg-amber-50 dark:bg-amber-500/10', border: 'border-amber-100 dark:border-amber-500/20', apiLink: 'https://console.anthropic.com/settings/keys' },
};

const ScreenOverlay = () => (
  <div className="fixed inset-0 z-[999] bg-[#F8FAFC] dark:bg-[#0B0F19] flex flex-col items-center justify-center p-6 text-center md:hidden">
      <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-800 flex items-center justify-center border border-slate-200 dark:border-slate-700 mb-6 shadow-sm p-2 flex-shrink-0">
         <img src="./logo.png" alt="Alt-Tag Studio" className="w-full h-full object-contain" />
      </div>
      <h2 className="text-2xl font-bold tracking-tight text-slate-800 dark:text-slate-100 mb-2">Screen Too Small</h2>
      <p className="text-slate-500 dark:text-slate-400 max-w-sm">
         Alt-Tag Studio requires a tablet or desktop size screen to provide the best editing experience.
      </p>
  </div>
);

interface Tab {
    path: string;
    handle: any;
}

export default function App() {
  const [isLanding, setIsLanding] = useState(true);
  const [isSetup, setIsSetup] = useState(true);
  const [isDarkMode, setIsDarkMode] = useState(() => readJson('darkMode', true));

  const [projectDirHandle, setProjectDirHandle] = useState<any>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [fileTree, setFileTree] = useState<FileNode[]>([]);
  const [openTabs, setOpenTabs] = useState<Tab[]>([]);
  const [activeTabPath, setActiveTabPath] = useState<string | null>(null);

  const [aiProvider, setAiProvider] = useState<AIProvider>('gemini');
  const [apiKeys, setApiKeys] = useState<Record<string, string>>(EMPTY_KEYS);
  const [keysLoaded, setKeysLoaded] = useState(false);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [tempApiKeys, setTempApiKeys] = useState(apiKeys);
  const [isAutoSaveEnabled, setIsAutoSaveEnabled] = useState(() => readJson('autoSaveEnabled', true));
  const [altTextMemory, setAltTextMemory] = useState<Record<string, string>>(() => readJson('altTextMemory', {}));

  const [completedFiles, setCompletedFiles] = useState<Record<string, FileStatus>>(() => readJson('completedFiles', {}));

  const [unsavedFiles, setUnsavedFiles] = useState<Record<string, boolean>>({});

  const [autoSwitchEnabled, setAutoSwitchEnabled] = useState(() => readJson('autoSwitchEnabled', false));
  /** Optional model override per provider (empty = provider default). */
  const [providerModels, setProviderModels] = useState<Partial<Record<AIProvider, string>>>(() => readJson('providerModels', {}));
  useEffect(() => { localStorage.setItem('providerModels', JSON.stringify(providerModels)); }, [providerModels]);
  const [altPrefs, setAltPrefs] = useState<AltTextPrefs>(() => ({ ...DEFAULT_ALT_PREFS, ...readJson('altTextPrefs', {}) }));
  useEffect(() => { localStorage.setItem('altTextPrefs', JSON.stringify(altPrefs)); }, [altPrefs]);

  useEffect(() => {
      loadApiKeys().then((keys) => {
          setApiKeys(keys);
          setKeysLoaded(true);
      });
  }, []);

  useEffect(() => {
      if (keysLoaded) saveApiKeys(apiKeys);
  }, [apiKeys, keysLoaded]);

  useEffect(() => { localStorage.setItem('darkMode', JSON.stringify(isDarkMode)); }, [isDarkMode]);
  useEffect(() => { localStorage.setItem('autoSaveEnabled', JSON.stringify(isAutoSaveEnabled)); }, [isAutoSaveEnabled]);
  useEffect(() => { localStorage.setItem('autoSwitchEnabled', JSON.stringify(autoSwitchEnabled)); }, [autoSwitchEnabled]);

  useEffect(() => {
      if (!projectDirHandle) {
          setProjectId(null);
          return;
      }
      let cancelled = false;
      getProjectId(projectDirHandle).then((id) => {
          if (cancelled) return;
          setCompletedFiles((prev) => adoptLegacyStatuses(prev, id));
          setProjectId(id);
      });
      return () => { cancelled = true; };
  }, [projectDirHandle]);

  useEffect(() => {
      localStorage.setItem('altTextMemory', JSON.stringify(altTextMemory));
  }, [altTextMemory]);

  useEffect(() => {
      localStorage.setItem('completedFiles', JSON.stringify(completedFiles));
  }, [completedFiles]);

  const [toast, setToast] = useState<{ message: string; type: 'info' | 'success' | 'error' } | null>(null);
  const [showOpenConfirm, setShowOpenConfirm] = useState(false);
  const [needsPermission, setNeedsPermission] = useState(false);
  const [pagesOnly, setPagesOnly] = useState(() => readJson('explorerPagesOnly', false));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [jumpRequests, setJumpRequests] = useState<Record<string, { index: number; nonce: number }>>({});
  useEffect(() => { localStorage.setItem('explorerPagesOnly', JSON.stringify(pagesOnly)); }, [pagesOnly]);
  
  const editorsRef = useRef<Record<string, EditorRef>>({});

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((message: string, type: 'info' | 'success' | 'error' = 'info') => {
      setToast({ message, type });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const handleUnsavedChange = useCallback((path: string, isUnsaved: boolean) => {
      setUnsavedFiles(prev => {
          if (!!prev[path] === isUnsaved) return prev;
          const next = { ...prev };
          if (isUnsaved) next[path] = true;
          else delete next[path];
          return next;
      });
  }, []);

  const unsavedCount = Object.values(unsavedFiles).filter(Boolean).length;

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  useEffect(() => {
      const loadPersistedState = async () => {
          const handle = await getProjectHandle();
          if (handle) {
             setProjectDirHandle(handle);
             setIsLanding(false);
             setIsSetup(false);
             if (await verifyPermission(handle, true)) {
                 const tree = await buildFileTree(handle);
                 setFileTree(tree);
             } else {
                 setNeedsPermission(true);
             }
          }
      };
      loadPersistedState();
  }, []);

  useEffect(() => {
      const handleBeforeUnload = (e: BeforeUnloadEvent) => {
          const hasUnsaved = Object.values(unsavedFiles).some(v => v);
          if (hasUnsaved) {
              e.preventDefault();
              e.returnValue = '';
          }
      };
      window.addEventListener('beforeunload', handleBeforeUnload);
      return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [unsavedFiles]);

  // Unsaved changes are confirmed by the "Open a new project?" popover before this runs.
  const openProject = async () => {
      try {
          const dirHandle = await (window as any).showDirectoryPicker();
          await saveProjectHandle(dirHandle);
          setOpenTabs([]);
          setActiveTabPath(null);
          setUnsavedFiles({});
          setNeedsPermission(false);
          setProjectDirHandle(dirHandle);
          await loadFileTree(dirHandle);
          setIsSetup(false);
          setShowOpenConfirm(false);
      } catch (e) {
          // The user cancelled the folder picker.
          setShowOpenConfirm(false);
      }
  };

  const loadFileTree = async (handle: any) => {
      try {
          if (await verifyPermission(handle, true)) {
              const tree = await buildFileTree(handle);
              setFileTree(tree);
          }
      } catch (e) {
          console.error(e);
          showToast("Failed to load project files", 'error');
      }
  };

  const handleRestoreSession = async () => {
      await loadFileTree(projectDirHandle);
      setIsSetup(false);
  };

  // Re-read the folder from disk (new, renamed or deleted files) and keep open folders open.
  const refreshFileTree = async () => {
      if (!projectDirHandle || isRefreshing) return;
      setIsRefreshing(true);
      try {
          const tree = await buildFileTree(projectDirHandle, '', collectOpenDirs(fileTree));
          setFileTree(tree);
          showToast('File list refreshed.', 'success');
      } catch {
          showToast('Could not read the project folder.', 'error');
      } finally {
          setIsRefreshing(false);
      }
  };

  const handleToggleDir = (path: string) => {
      const toggleNode = (nodes: FileNode[]): FileNode[] => {
          return nodes.map(n => {
              if (n.path === path && n.kind === 'directory') {
                  return { ...n, isOpen: !n.isOpen };
              }
              if (n.children) {
                  return { ...n, children: toggleNode(n.children) };
              }
              return n;
          });
      };
      setFileTree(toggleNode(fileTree));
  };

  const handleFileClick = async (node: FileNode) => {
      if (!EDITABLE_FILE_RE.test(node.name)) {
          return;
      }
      
      const exists = openTabs.find(t => t.path === node.path);
      if (!exists) {
          setOpenTabs([...openTabs, { path: node.path, handle: node.handle }]);
      }
      setActiveTabPath(node.path);
  };

  const closeTab = (path: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (unsavedFiles[path] && !window.confirm(`${path.split('/').pop()} has unsaved changes. Close it and discard them?`)) {
          return;
      }
      handleUnsavedChange(path, false);
      const newTabs = openTabs.filter(t => t.path !== path);
      setOpenTabs(newTabs);
      if (activeTabPath === path) {
          setActiveTabPath(newTabs.length > 0 ? newTabs[newTabs.length - 1].path : null);
      }
  };

  const activeTab = openTabs.find(t => t.path === activeTabPath);
  
  type KeyTestState = { state: 'testing' } | { state: 'ok'; models: string[] } | { state: 'error'; error: string };
  const [keyTests, setKeyTests] = useState<Partial<Record<AIProvider, KeyTestState>>>({});
  const runKeyTest = async (provider: AIProvider) => {
      setKeyTests(prev => ({ ...prev, [provider]: { state: 'testing' } }));
      const result = await testApiKey(provider, tempApiKeys[provider] || '');
      setKeyTests(prev => ({ ...prev, [provider]: 'error' in result ? { state: 'error', error: result.error } : { state: 'ok', models: result.models } }));
  };

  const saveApiKey = (providerId: string) => {
      setApiKeys(prev => ({ ...prev, [providerId]: tempApiKeys[providerId] }));
      showToast(`${PROVIDERS[providerId as AIProvider].name} API key saved!`, 'success');
  };

  if (isLanding) {
      return (
          <div className="relative min-h-screen bg-[#F8FAFC] dark:bg-[#0B0F19] flex flex-col items-center justify-center p-6 text-slate-900 dark:text-slate-100 font-sans animate-fade-in">
              <ScreenOverlay />
              <button onClick={() => setIsDarkMode(!isDarkMode)} className="absolute top-6 right-6 p-2 rounded-full text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 bg-white/50 dark:bg-slate-900/50 hover:bg-white dark:hover:bg-slate-800 transition-colors border border-slate-200 dark:border-slate-800" title="Toggle theme">
                  {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
              <div className="max-w-4xl w-full flex flex-col items-center text-center gap-6">
                  <div className="flex items-center justify-center gap-4 mb-2">
                      <div className="w-12 h-12 md:w-16 md:h-16 rounded-2xl bg-white dark:bg-slate-800 flex items-center justify-center border border-slate-200 dark:border-slate-700 shadow-sm p-1.5 flex-shrink-0">
                          <img src="./logo.png" alt="Alt-Tag Studio" className="w-full h-full object-contain" />
                      </div>
                      <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-slate-800 dark:text-slate-100">Alt-Tag Studio</h1>
                  </div>
                  <p className="text-lg text-slate-500 dark:text-slate-400 max-w-xl leading-relaxed">
                      Automate the tedious process of writing WCAG-compliant alt texts. 
                      Local file processing keeps your assets private, seamlessly analyzing your entire project directory.
                  </p>
                  
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full mt-8 text-left">
                       <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col items-start hover:shadow-md transition-shadow duration-300">
                           <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-500/10 rounded-lg flex items-center justify-center text-emerald-600 dark:text-emerald-400 mb-4 font-bold border border-emerald-100 dark:border-emerald-500/20">1</div>
                           <h3 className="font-bold text-slate-800 dark:text-slate-200 mb-2">Configure Provider</h3>
                           <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">Select your preferred AI provider and enter your API key to power the vision models.</p>
                       </div>
                       <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col items-start hover:shadow-md transition-shadow duration-300">
                           <div className="w-10 h-10 bg-blue-50 dark:bg-blue-500/10 rounded-lg flex items-center justify-center text-blue-600 dark:text-blue-400 mb-4 font-bold border border-blue-100 dark:border-blue-500/20">2</div>
                           <h3 className="font-bold text-slate-800 dark:text-slate-200 mb-2">Open Project Folder</h3>
                           <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">Select your entire website's root directory. Files stay safely on disk.</p>
                       </div>
                       <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col items-start hover:shadow-md transition-shadow duration-300">
                           <div className="w-10 h-10 bg-indigo-50 dark:bg-indigo-500/10 rounded-lg flex items-center justify-center text-indigo-600 dark:text-indigo-400 mb-4 font-bold border border-indigo-100 dark:border-indigo-500/20">3</div>
                           <h3 className="font-bold text-slate-800 dark:text-slate-200 mb-2">Generate & Save</h3>
                           <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">AI writes the alt text for each image. Click Update & Next to inject it instantly into your HTML.</p>
                       </div>
                  </div>
                  <button 
                     onClick={() => setIsLanding(false)}
                     className="mt-8 px-8 py-4 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400 text-white rounded-xl font-bold transition-all shadow-md hover:shadow-lg flex items-center gap-2 text-lg active:scale-95"
                  >
                     Start Studio <ArrowRight className="w-5 h-5" />
                  </button>
              </div>
          </div>
      );
  }

  if (isSetup) {
      return (
        <div className="relative h-screen w-full bg-[#F8FAFC] dark:bg-[#0B0F19] flex flex-col items-center justify-center p-6 text-slate-900 dark:text-slate-100 font-sans animate-fade-in">
          <ScreenOverlay />
          <button 
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="absolute top-6 right-6 p-2 rounded-full text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 bg-white/50 dark:bg-slate-900/50 hover:bg-white dark:hover:bg-slate-800 transition-colors border border-slate-200 dark:border-slate-800"
              title="Toggle theme"
          >
              {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>

          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-sm flex flex-col gap-8">
            <div className="flex items-center gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
               <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-center border border-slate-200 dark:border-slate-700 shadow-sm p-1.5 flex-shrink-0">
                 <img src="./logo.png" alt="Alt-Tag Studio" className="w-full h-full object-contain" />
               </div>
                <div>
                 <h1 className="text-2xl font-bold tracking-tight text-slate-800 dark:text-slate-100 mb-1">Alt-Tag Studio Setup</h1>
                 <p className="text-slate-500 dark:text-slate-400 text-sm">Configure your AI provider to begin.</p>
               </div>
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                  <label className="text-sm font-bold text-slate-700 dark:text-slate-300">Default AI Provider</label>
                  <ProviderDropdown 
                      value={aiProvider} 
                      onChange={(val) => setAiProvider(val as AIProvider)} 
                      providers={PROVIDERS} 
                  />
              </div>

              <div className="flex flex-col gap-2">
                  <div className="flex justify-between items-center">
                      <label className="text-sm font-bold text-slate-700 dark:text-slate-300">API Key</label>
                      <a href={PROVIDERS[aiProvider].apiLink} target="_blank" rel="noreferrer" className="text-xs text-indigo-500 hover:underline flex items-center gap-1">Get Key <ExternalLink className="w-3 h-3"/></a>
                  </div>
                  <div className="flex gap-2">
                      <input 
                          type="password"
                          value={apiKeys[aiProvider]}
                          onChange={(e) => setApiKeys({ ...apiKeys, [aiProvider]: e.target.value })}
                          placeholder={`Enter your ${PROVIDERS[aiProvider].name} API Key`}
                          className="flex-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-900 text-sm focus:ring-2 focus:ring-indigo-500 outline-none font-mono"
                      />
                  </div>
              </div>

              <div className="h-px bg-slate-200 dark:bg-slate-800 my-2"></div>

              {projectDirHandle ? (
                  <button 
                      onClick={handleRestoreSession}
                      className="btn-premium w-full py-4 bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white rounded-xl font-bold transition-all flex items-center justify-center gap-2"
                  >
                      <FolderOpen className="w-5 h-5" /> Restore Previous Project Session
                  </button>
              ) : null}
              <button 
                  onClick={openProject}
                  className="btn-premium w-full py-4 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400 text-white rounded-xl font-bold transition-all flex items-center justify-center gap-2"
              >
                  <Folder className="w-5 h-5" /> Open Project Folder
              </button>
            </div>
          </div>
        </div>
      );
  }

  return (
    <div className="flex h-screen w-full bg-[#F8FAFC] dark:bg-[#0B0F19] font-sans text-slate-900 dark:text-slate-100 overflow-hidden animate-fade-in">
       <ScreenOverlay />
       
       {/* Left Sidebar (Activity Bar) */}
       <aside className="w-16 flex flex-col items-center py-4 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 z-20">
          <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-center border border-slate-200 dark:border-slate-700 mb-6 shadow-sm p-1">
             <img src="./logo.png" alt="Alt-Tag Studio" className="w-full h-full object-contain" />
          </div>
          <div className="flex-1 flex flex-col gap-4 w-full px-2">
             <div className="relative group w-full">
                 <button aria-label="Settings" onClick={() => { setTempApiKeys(apiKeys); setIsSettingsOpen(true); }} className="w-full aspect-square flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors focus:ring-2 focus:ring-indigo-500 outline-none">
                    <Settings className="w-5 h-5" aria-hidden="true" />
                 </button>
                 <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 bg-slate-800 dark:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity shadow-sm z-50">
                     Settings
                 </div>
             </div>
             
             <div className="relative group w-full">
                 <button aria-label="Project report" aria-haspopup="dialog" disabled={fileTree.length === 0} onClick={() => setIsReportOpen(true)} className="w-full aspect-square flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-30 disabled:hover:bg-transparent focus:ring-2 focus:ring-indigo-500 outline-none">
                    <ClipboardList className="w-5 h-5" aria-hidden="true" />
                 </button>
                 <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 bg-slate-800 dark:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity shadow-sm z-50">
                     Project Report
                 </div>
             </div>

             {/* File Operation Buttons (Target active tab) */}
             <div className="h-px bg-slate-200 dark:bg-slate-800 w-8 mx-auto my-1" role="separator"></div>
             
             <div className="relative group w-full">
                 <button aria-label="Restore Original File" disabled={!activeTab} onClick={() => activeTabPath && editorsRef.current[activeTabPath]?.restoreOriginal()} className="w-full aspect-square flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-30 disabled:hover:bg-transparent focus:ring-2 focus:ring-indigo-500 outline-none">
                    <RotateCcw className="w-5 h-5" aria-hidden="true" />
                 </button>
                 <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 bg-slate-800 dark:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity shadow-sm z-50">
                     Restore Original File
                 </div>
             </div>
             
             <div className="relative group w-full">
                 <button aria-label="Save File" disabled={!activeTab} onClick={() => activeTabPath && editorsRef.current[activeTabPath]?.saveFile()} className="w-full aspect-square flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-30 disabled:hover:bg-transparent focus:ring-2 focus:ring-indigo-500 outline-none">
                    <Save className="w-5 h-5" aria-hidden="true" />
                 </button>
                 <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 bg-slate-800 dark:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity shadow-sm z-50">
                     Save File (In Place)
                 </div>
             </div>

             <div className="relative group w-full">
                 <button aria-label="Save All Files" disabled={!activeTab} onClick={async () => {
                     let savedCount = 0;
                     let failedCount = 0;
                     for (const path of Object.keys(editorsRef.current)) {
                         if (unsavedFiles[path]) {
                             if (await editorsRef.current[path]?.saveFile()) savedCount++;
                             else failedCount++;
                         }
                     }
                     if (failedCount > 0) showToast(`${savedCount} saved, ${failedCount} not saved.`, "error");
                     else if (savedCount > 0) showToast(`${savedCount} file${savedCount === 1 ? '' : 's'} saved.`, "success");
                     else showToast("No unsaved files to save.", "info");
                 }} className="w-full aspect-square flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-30 disabled:hover:bg-transparent focus:ring-2 focus:ring-indigo-500 outline-none">
                    <SaveAll className="w-5 h-5" aria-hidden="true" />
                 </button>
                 <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 bg-slate-800 dark:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity shadow-sm z-50">
                     Save All Files
                 </div>
             </div>
             
             <div className="relative group w-full">
                 <button aria-label="Save a Copy" disabled={!activeTab} onClick={() => activeTabPath && editorsRef.current[activeTabPath]?.saveCopy()} className="w-full aspect-square flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-30 disabled:hover:bg-transparent focus:ring-2 focus:ring-indigo-500 outline-none">
                    <Copy className="w-5 h-5" aria-hidden="true" />
                 </button>
                 <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 bg-slate-800 dark:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity shadow-sm z-50">
                     Save a Copy
                 </div>
             </div>
          </div>
          
          <div className="relative w-full px-2">
              <div className="relative group w-full flex justify-center mt-auto">
                  <button aria-label="Open Project" aria-haspopup="dialog" onClick={() => setShowOpenConfirm(true)} className="w-12 aspect-square flex items-center justify-center rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-900/30 dark:hover:text-red-400 transition-colors focus:ring-2 focus:ring-indigo-500 outline-none">
                     <Folder className="w-5 h-5" aria-hidden="true" />
                  </button>
                  <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 bg-slate-800 dark:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity shadow-sm z-50">
                      Open Project
                  </div>
              </div>
              {showOpenConfirm && (
                  <div role="alertdialog" aria-modal="true" aria-label="Confirm Open Project" className="absolute left-16 bottom-0 ml-2 w-48 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl rounded-xl p-3 z-[9999] animate-fade-in">
                      <p className="text-sm text-slate-800 dark:text-slate-200 font-bold mb-1">Open a new project?</p>
                      <p className={cn("text-xs mb-3", unsavedCount > 0 ? "text-red-600 dark:text-red-400 font-medium" : "text-slate-500 dark:text-slate-400")}>
                          {unsavedCount > 0 ? `${unsavedCount} file${unsavedCount === 1 ? ' has' : 's have'} unsaved changes that will be lost.` : 'Open tabs will be closed.'}
                      </p>
                      <div className="flex gap-2">
                          <button autoFocus onClick={() => setShowOpenConfirm(false)} className="flex-1 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-700 rounded-lg text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 outline-none">Cancel</button>
                          <button onClick={openProject} className="flex-1 py-1.5 text-xs font-medium bg-indigo-600 rounded-lg text-white focus:ring-2 focus:ring-indigo-500 outline-none">Confirm</button>
                      </div>
                  </div>
              )}
          </div>
          <div className="relative group">
              <button aria-label="Toggle Theme" onClick={() => setIsDarkMode(!isDarkMode)} className="w-12 aspect-square flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors mt-2 focus:ring-2 focus:ring-indigo-500 outline-none">
                 {isDarkMode ? <Sun className="w-5 h-5" aria-hidden="true" /> : <Moon className="w-5 h-5" aria-hidden="true" />}
              </button>
              <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1.5 bg-slate-800 dark:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity shadow-sm z-50">
                  Toggle Theme
              </div>
          </div>
       </aside>

       {/* Static Panes for Explorer and Editor */}
       <div className="flex flex-1 min-w-0 overflow-hidden relative">
           
           {needsPermission && (
               <div className="absolute inset-0 z-[100] bg-white/80 dark:bg-[#0B0F19]/80 backdrop-blur-sm flex items-center justify-center">
                   <div className="bg-white dark:bg-slate-800 p-8 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 flex flex-col items-center max-w-sm text-center animate-fade-in">
                       <FolderOpen className="w-12 h-12 text-indigo-500 mb-4" />
                       <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 mb-2">Resume Session</h3>
                       <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">Click below to grant permission and resume your previous project session.</p>
                       <button onClick={async () => {
                           if (await verifyPermission(projectDirHandle, true)) {
                               const tree = await buildFileTree(projectDirHandle);
                               setFileTree(tree);
                               setNeedsPermission(false);
                           } else {
                               showToast("Permission denied.", "error");
                           }
                       }} className="btn-premium px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold w-full transition-colors outline-none focus:ring-2 focus:ring-indigo-500">
                           Grant Permission & Resume
                       </button>
                   </div>
               </div>
           )}

           <div className="w-64 flex flex-col bg-slate-50 dark:bg-[#0f1423] z-10 border-r border-slate-200 dark:border-slate-800 shrink-0">
               <FileExplorer
                   tree={fileTree}
                   onToggleDir={handleToggleDir}
                   onFileClick={handleFileClick}
                   activePath={activeTabPath}
                   completedFiles={completedFiles}
                   statusPrefix={projectId ? `${projectId}::` : null}
                   unsavedFiles={unsavedFiles}
                   onRefresh={refreshFileTree}
                   isRefreshing={isRefreshing}
                   pagesOnly={pagesOnly}
                   onTogglePagesOnly={() => setPagesOnly(v => !v)}
               />
           </div>

           <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-white dark:bg-[#0B0F19]">
               {/* Tab Bar */}
               <div className="h-12 border-b border-slate-200 dark:border-slate-800 flex overflow-x-auto bg-slate-50 dark:bg-slate-900/50">
                   {openTabs.map(tab => (
                       <div 
                           key={tab.path}
                           onClick={() => setActiveTabPath(tab.path)}
                           className={cn(
                               "flex items-center gap-2 px-4 border-r border-slate-200 dark:border-slate-800 cursor-pointer min-w-0 group",
                               activeTabPath === tab.path ? "bg-white dark:bg-[#0B0F19] text-indigo-600 dark:text-indigo-400 border-t-2 border-t-indigo-500" : "text-slate-600 dark:text-slate-400 hover:bg-white/50 dark:hover:bg-slate-800/50 border-t-2 border-t-transparent"
                           )}
                       >
                           <span className="truncate text-sm font-medium">{tab.handle.name}</span>
                           <button 
                               onClick={(e) => closeTab(tab.path, e)}
                               className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 transition-all"
                           >
                               <X className="w-3 h-3" />
                           </button>
                       </div>
                   ))}
               </div>

               {/* Editor area */}
               {openTabs.length > 0 && projectId ? (
                   openTabs.map(tab => (
                       <div key={tab.path} className={activeTabPath === tab.path ? "flex-1 overflow-hidden relative" : "hidden"}>
                           <Editor 
                               ref={(el) => {
                                   if (el) editorsRef.current[tab.path] = el;
                                   else delete editorsRef.current[tab.path];
                               }}
                               filePath={tab.path}
                               fileHandle={tab.handle} 
                               projectDirHandle={projectDirHandle}
                               projectId={projectId}
                               apiKeys={apiKeys}
                               aiProvider={aiProvider} 
                               showToast={showToast} 
                               isAutoSaveEnabled={isAutoSaveEnabled} 
                               autoSwitchEnabled={autoSwitchEnabled}
                               altTextMemory={altTextMemory}
                               setAltTextMemory={setAltTextMemory}
                               completedFiles={completedFiles}
                               setCompletedFiles={setCompletedFiles}
                               onUnsavedChange={handleUnsavedChange}
                               providerModels={providerModels}
                               altPrefs={altPrefs}
                               jumpRequest={jumpRequests[tab.path]}
                               isActive={activeTabPath === tab.path && !isSettingsOpen && !isReportOpen}
                           />
                       </div>
                   ))
               ) : (
                   <div className="flex-1 flex flex-col items-center justify-center text-slate-400 dark:text-slate-500">
                        <div className="w-24 h-24 mb-6 opacity-20 dark:opacity-10">
                            <img src="./logo.png" alt="" aria-hidden="true" className="w-full h-full grayscale" />
                        </div>
                       <p>Select an HTML file from the explorer to begin.</p>
                   </div>
               )}
           </div>
       </div>

       {/* Settings Modal */}
        {isSettingsOpen && (
          <div role="dialog" aria-modal="true" aria-label="Settings" className="fixed inset-0 bg-slate-900/50 backdrop-blur-md z-[100] flex items-center justify-center p-6 animate-fade-in">
              <div className="glass-panel rounded-2xl p-6 w-full max-w-xl shadow-float flex flex-col max-h-[90vh] animate-slide-up">
                 <header className="flex justify-between items-center mb-6">
                     <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                         <Settings className="w-5 h-5" /> Settings
                     </h2>
                 </header>
                 <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar space-y-8">
                     <section>
                         <h3 className="text-sm font-bold tracking-wider text-slate-500 uppercase mb-4 flex items-center gap-2"><Key className="w-4 h-4"/> API Keys</h3>
                         <div className="space-y-4">
                             {(Object.keys(PROVIDERS) as AIProvider[]).map(provider => {
                                 const test = keyTests[provider];
                                 return (
                                 <div key={provider} className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
                                     <div className="flex justify-between items-center mb-2">
                                         <label htmlFor={`key-${provider}`} className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                                             <img src={PROVIDERS[provider].iconSrc} className={cn("w-4 h-4", provider === 'anthropic' && "dark:invert")} alt="" aria-hidden="true" />
                                             {PROVIDERS[provider].name} API key
                                         </label>
                                         <a href={PROVIDERS[provider].apiLink} target="_blank" rel="noreferrer" className="text-xs text-indigo-500 hover:underline flex items-center gap-1">Get Key <ExternalLink className="w-3 h-3" aria-hidden="true"/></a>
                                     </div>
                                     <div className="flex gap-2">
                                         <input 
                                             id={`key-${provider}`}
                                             type="password"
                                             autoComplete="off"
                                             value={tempApiKeys[provider] || ''}
                                             onChange={(e) => {
                                                 setTempApiKeys(prev => ({ ...prev, [provider]: e.target.value }));
                                                 setKeyTests(prev => ({ ...prev, [provider]: undefined }));
                                             }}
                                             placeholder={`Paste your ${PROVIDERS[provider].name} API key`}
                                             className="flex-1 p-2.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm focus:ring-2 focus:ring-indigo-500 outline-none font-mono"
                                         />
                                         <button onClick={() => runKeyTest(provider)} disabled={!tempApiKeys[provider]?.trim() || test?.state === 'testing'} className="px-3 rounded-lg text-sm font-bold border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors">
                                             {test?.state === 'testing' ? 'Testing…' : 'Test'}
                                         </button>
                                         <button onClick={() => saveApiKey(provider)} className="px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-bold transition-colors">
                                             Save
                                         </button>
                                     </div>
                                     <p role="status" className={cn("text-xs mt-2 min-h-4", test?.state === 'ok' ? "text-emerald-600 dark:text-emerald-400" : test?.state === 'error' ? "text-red-600 dark:text-red-400" : "text-slate-500")}>
                                         {test?.state === 'ok' && `Key works. ${test.models.length} compatible model${test.models.length === 1 ? '' : 's'} available.`}
                                         {test?.state === 'error' && `Key test failed: ${test.error}`}
                                     </p>
                                     <div className="flex items-center gap-2 mt-1">
                                         <label htmlFor={`model-${provider}`} className="text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">Model</label>
                                         <input
                                             id={`model-${provider}`}
                                             list={`models-${provider}`}
                                             value={providerModels[provider] ?? ''}
                                             onChange={(e) => setProviderModels(prev => ({ ...prev, [provider]: e.target.value }))}
                                             placeholder={`${MODELS[provider]} (default)`}
                                             className="flex-1 p-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono focus:ring-2 focus:ring-indigo-500 outline-none"
                                         />
                                         {providerModels[provider] && (
                                             <button onClick={() => setProviderModels(prev => { const next = { ...prev }; delete next[provider]; return next; })} className="text-xs text-indigo-500 hover:underline shrink-0">Use default</button>
                                         )}
                                         <datalist id={`models-${provider}`}>
                                             {(test?.state === 'ok' ? test.models : []).map(m => <option key={m} value={m} />)}
                                         </datalist>
                                     </div>
                                     <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">The model must accept images. Run Test to list the models your key can use.</p>
                                 </div>
                                 );
                             })}
                         </div>
                     </section>
                     
                     <section aria-labelledby="alt-style-heading">
                         <h3 id="alt-style-heading" className="text-sm font-bold tracking-wider text-slate-500 uppercase mb-4 flex items-center gap-2"><Type className="w-4 h-4" aria-hidden="true"/> Alt-text style</h3>
                         <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col gap-4">
                             <div className="grid grid-cols-2 gap-3">
                                 <label className="flex flex-col gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                                     Length
                                     <select value={altPrefs.length} onChange={(e) => setAltPrefs(p => ({ ...p, length: e.target.value as AltTextPrefs['length'] }))} className="p-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none">
                                         <option value="short">Short — one sentence, under 125 characters</option>
                                         <option value="detailed">Detailed — up to 250 characters</option>
                                     </select>
                                 </label>
                                 <label className="flex flex-col gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                                     Language
                                     <select value={altPrefs.language} onChange={(e) => setAltPrefs(p => ({ ...p, language: e.target.value }))} className="p-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none">
                                         <option value="page">Match the page</option>
                                         {['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Dutch', 'Hindi', 'Japanese', 'Korean', 'Chinese (Simplified)', 'Arabic'].map(l => <option key={l} value={l}>{l}</option>)}
                                     </select>
                                 </label>
                             </div>
                             <label className="flex flex-col gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                                 House style (optional)
                                 <textarea value={altPrefs.instructions} maxLength={500} onChange={(e) => setAltPrefs(p => ({ ...p, instructions: e.target.value }))} placeholder='e.g. "Refer to the company as Acme. Use British spelling."' className="p-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-normal focus:ring-2 focus:ring-indigo-500 outline-none resize-none h-16" />
                             </label>
                             <div className="flex items-center justify-between">
                                 <div className="flex flex-col mr-4">
                                     <span id="use-context-label" className="font-bold text-slate-800 dark:text-slate-200 text-sm">Use page context</span>
                                     <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">Sends the page title, nearest heading, caption, link destination and about 600 characters of nearby text with each image. Gives much better alt text, especially for linked images.</span>
                                 </div>
                                 <button role="switch" aria-checked={altPrefs.useContext} aria-labelledby="use-context-label" onClick={() => setAltPrefs(p => ({ ...p, useContext: !p.useContext }))} className={cn("w-12 h-6 rounded-full transition-colors relative flex-shrink-0", altPrefs.useContext ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600")}>
                                     <div className={cn("w-4 h-4 bg-white rounded-full absolute top-1 transition-all", altPrefs.useContext ? "left-7" : "left-1")}></div>
                                 </button>
                             </div>
                         </div>
                     </section>

                     <section>
                         <h3 className="text-sm font-bold tracking-wider text-slate-500 uppercase mb-4 flex items-center gap-2"><Settings className="w-4 h-4"/> Preferences</h3>

                         <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                             <div className="flex flex-col mr-4">
                                 <span className="font-bold text-slate-800 dark:text-slate-200 text-sm">Auto-Switch on Quota Error</span>
                                 <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">If your active model runs out of quota (429), automatically switch to the next saved API key and continue generating.</span>
                                 {Object.values(apiKeys).filter(v => v.trim() !== '').length < 2 && (
                                     <span className="text-xs text-amber-500 mt-1 font-medium">Requires at least 2 API keys saved to enable.</span>
                                 )}
                             </div>
                             <button 
                                 disabled={Object.values(apiKeys).filter(v => v.trim() !== '').length < 2}
                                 onClick={() => setAutoSwitchEnabled(!autoSwitchEnabled)} 
                                 className={cn(
                                     "w-12 h-6 rounded-full transition-colors relative flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed", 
                                     autoSwitchEnabled && Object.values(apiKeys).filter(v => v.trim() !== '').length >= 2 ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"
                                 )}
                             >
                                 <div className={cn("w-4 h-4 bg-white rounded-full absolute top-1 transition-all", autoSwitchEnabled && Object.values(apiKeys).filter(v => v.trim() !== '').length >= 2 ? "left-7" : "left-1")}></div>
                             </button>
                         </div>

                         <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between mt-4">
                             <div className="flex flex-col mr-4">
                                 <span className="font-bold text-slate-800 dark:text-slate-200 text-sm">Auto-Save every 5 minutes</span>
                                 <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">Automatically save the HTML file in the background.</span>
                             </div>
                             <button onClick={() => setIsAutoSaveEnabled(!isAutoSaveEnabled)} className={cn("w-12 h-6 rounded-full transition-colors relative flex-shrink-0", isAutoSaveEnabled ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600")}>
                                 <div className={cn("w-4 h-4 bg-white rounded-full absolute top-1 transition-all", isAutoSaveEnabled ? "left-7" : "left-1")}></div>
                             </button>
                         </div>

                         <div className="bg-red-50 dark:bg-red-900/10 p-4 rounded-xl border border-red-200 dark:border-red-800/30 flex items-center justify-between mt-8">
                             <div className="flex flex-col mr-4">
                                 <span className="font-bold text-red-800 dark:text-red-400 text-sm">Clear Alt-Text Memory</span>
                                 <span className="text-xs text-red-600/80 dark:text-red-400/80 mt-1">Alt-text memory saves your previously generated alt-texts and auto-fills them when the same image is found. Clearing this will delete all saved associations.</span>
                             </div>
                             <button onClick={() => {
                                 if (window.confirm("Are you sure you want to clear all saved alt-text memory? This action cannot be undone.")) {
                                     setAltTextMemory({});
                                     showToast("Alt-text memory cleared.", 'success');
                                 }
                             }} className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-bold transition-colors whitespace-nowrap outline-none focus:ring-2 focus:ring-red-500">
                                 Clear Memory
                             </button>
                         </div>
                     </section>
                 </div>
                  <footer className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-3 shrink-0">
                      <button autoFocus onClick={() => {
                          const unsavedKey = (Object.keys(PROVIDERS) as AIProvider[]).find(p => (tempApiKeys[p] || '') !== (apiKeys[p] || ''));
                          if (unsavedKey && !window.confirm(`Your ${PROVIDERS[unsavedKey].name} key change was not saved. Close Settings and discard it?`)) return;
                          setIsSettingsOpen(false);
                      }} className="px-6 py-2.5 rounded-xl font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">Close</button>
                  </footer>
             </div>
         </div>
       )}

       {isReportOpen && (
           <ProjectReport
               tree={fileTree}
               getOpenContent={(path) => editorsRef.current[path]?.getContent()}
               onClose={() => setIsReportOpen(false)}
               onOpenImage={(node, index) => {
                   if (!openTabs.some(t => t.path === node.path)) setOpenTabs(tabs => [...tabs, { path: node.path, handle: node.handle }]);
                   setActiveTabPath(node.path);
                   setJumpRequests(prev => ({ ...prev, [node.path]: { index, nonce: Date.now() } }));
                   setIsReportOpen(false);
               }}
           />
       )}

       {toast && (
          <div role="status" aria-live="polite" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] animate-toast-in glass-panel px-6 py-4 rounded-xl shadow-float flex items-center gap-3">
              {toast.type === 'error' ? <Zap className="w-5 h-5 text-red-500" /> : toast.type === 'success' ? <Check className="w-5 h-5 text-emerald-500" /> : <Info className="w-5 h-5 text-indigo-500" />}
              <p className={cn("text-sm font-bold", toast.type === 'error' ? "text-red-500" : "text-slate-800 dark:text-slate-100")}>{toast.message}</p>
          </div>
       )}
    </div>
  );
}
