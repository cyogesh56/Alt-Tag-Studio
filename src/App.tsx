import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { Check, ClipboardList, Code2, FolderOpen, GitPullRequest, Globe, Keyboard, Moon, PanelLeft, PanelRight, Plug, RefreshCw, Save, SaveAll, Search, Settings, Sparkles, Sun, X } from 'lucide-react';
import { cn } from './lib/utils';
import { readJson, writeJson } from './lib/storage';
import { useEvent } from './lib/useEvent';
import { useTheme } from './lib/theme';
import { MenuCommand, ThemeMode } from './lib/platform';
import { useProjectScan } from './lib/useProjectScan';
import { FileNode, RecentProject, saveProjectHandle, getProjectHandle, getProjectId, getRecentProjects, rememberProject, verifyPermission, buildFileTree, flattenPages } from './lib/fileSystem';
import { EMPTY_KEYS, loadApiKeys, saveApiKeys } from './lib/keyStore';
import { AIProviderId, AltTextPrefs, buildPrompt, DEFAULT_ALT_PREFS, generateAltText, prepareImage, PROVIDER_ORDER, QuotaError } from './lib/ai';
import { hasConnections } from './lib/connections';
import { isComponentFile } from './lib/formats';
import { ImageContext } from './lib/images';
import { PROVIDERS } from './lib/providers';
import { Button, IconButton, Kbd, TipProvider } from './ui/controls';
import { FeedbackProvider, useFeedback } from './ui/overlays';
import { SidePanel, useSidePanel } from './ui/SidePanel';
import { CommandPalette, Command } from './components/CommandPalette';
import { Editor, EditorRef, FileStatus } from './components/Editor';
import { GithubCheck } from './components/GithubCheck';
import { Onboarding } from './components/Onboarding';
import { PagesPanel } from './components/PagesPanel';
import { ReportView } from './components/ReportView';
import { SettingsPanel, SettingsTab } from './components/SettingsPanel';
import { ServicesView } from './components/ServicesView';
import { ShortcutSheet } from './components/ShortcutSheet';
import { WebsiteView } from './components/WebsiteView';

/** State that is saved to localStorage whenever it changes. */
function useStored<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readJson(key, fallback));
  useEffect(() => writeJson(key, value), [key, value]);
  return [value, setValue] as const;
}

/** Status entries saved before v1.3 had no project id; give them to the first project opened. */
const adoptLegacyStatuses = (statuses: Record<string, FileStatus>, projectId: string) => {
  if (localStorage.getItem('legacyStatusesAdopted')) return statuses;
  localStorage.setItem('legacyStatusesAdopted', '1');
  const next: Record<string, FileStatus> = {};
  for (const [k, v] of Object.entries(statuses)) next[k.includes('::') ? k : `${projectId}::${k}`] = v;
  return next;
};

/** Until v1.3.5 the theme was a yes/no setting. Keep an explicit choice of light; otherwise follow the system. */
const initialTheme = (): ThemeMode => readJson<ThemeMode | null>('theme', null) ?? (readJson('darkMode', true) ? 'system' : 'light');

interface Project {
  handle: any;
  id: string;
}
interface Tab {
  path: string;
  handle: any;
}
type View = 'report' | 'website' | 'services';
type Screen = 'loading' | 'onboarding' | 'app';

const EMPTY_TREE: FileNode[] = [];

/** Most component files have no images. Listing them would bury the ones that do. */
const withoutEmptyComponents = (nodes: FileNode[], keep: (n: FileNode) => boolean): FileNode[] =>
  nodes.flatMap((n) => {
    if (n.kind === 'file') return !isComponentFile(n.name) || keep(n) ? [n] : [];
    const children = withoutEmptyComponents(n.children ?? [], keep);
    return children.length ? [{ ...n, children }] : [];
  });

function Studio() {
  const { toast, ask } = useFeedback();

  // ---- Settings --------------------------------------------------------------
  const [theme, setTheme] = useState<ThemeMode>(initialTheme);
  useEffect(() => writeJson('theme', theme), [theme]);
  const [systemAccent, setSystemAccent] = useStored('systemAccent', true);
  const { isDark, hasSystemAccent } = useTheme(theme, systemAccent);
  const [autoSave, setAutoSave] = useStored('autoSaveEnabled', true);
  const [autoSwitch, setAutoSwitch] = useStored('autoSwitchEnabled', false);
  const [altTextMemory, setAltTextMemory] = useStored<Record<string, string>>('altTextMemory', {});
  const [completedFiles, setCompletedFiles] = useStored<Record<string, FileStatus>>('completedFiles', {});
  const [providerModels, setProviderModels] = useStored<Partial<Record<AIProviderId, string>>>('providerModels', {});
  const [defaultProvider, setDefaultProvider] = useStored<AIProviderId>('defaultProvider', 'gemini');
  const [altPrefs, setAltPrefs] = useState<AltTextPrefs>(() => ({ ...DEFAULT_ALT_PREFS, ...readJson('altTextPrefs', {}) }));
  useEffect(() => writeJson('altTextPrefs', altPrefs), [altPrefs]);

  const [apiKeys, setApiKeys] = useState<Record<string, string>>(EMPTY_KEYS);
  const [keysLoaded, setKeysLoaded] = useState(false);
  useEffect(() => {
    loadApiKeys().then((keys) => {
      setApiKeys(keys);
      setKeysLoaded(true);
    });
  }, []);
  useEffect(() => {
    if (!keysLoaded) return;
    const t = setTimeout(() => saveApiKeys(apiKeys), 300);
    return () => clearTimeout(t);
  }, [apiKeys, keysLoaded]);
  const setKey = useCallback((p: AIProviderId, v: string) => setApiKeys((prev) => ({ ...prev, [p]: v })), []);
  const connected = PROVIDER_ORDER.filter((p) => apiKeys[p]?.trim());
  const activeProvider = connected.includes(defaultProvider) ? defaultProvider : connected[0] ?? null;
  // AI apps that use Alt-Tag Studio follow the same writing style.
  useEffect(() => { window.connections?.sharePrefs(altPrefs); }, [altPrefs]);

  // ---- Project ---------------------------------------------------------------
  const [screen, setScreen] = useState<Screen>('loading');
  const [onboarded, setOnboarded] = useStored('onboarded', false);
  const [project, setProject] = useState<Project | null>(null);
  const [tree, setTree] = useState<FileNode[]>(EMPTY_TREE);
  const [needsPermission, setNeedsPermission] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [recents, setRecents] = useState<RecentProject[]>([]);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState<Record<string, boolean>>({});
  const [jumps, setJumps] = useState<Record<string, { index: number; nonce: number }>>({});
  const editors = useRef<Record<string, EditorRef>>({});
  const scan = useProjectScan(tree);
  const unsavedCount = Object.keys(unsaved).length;
  const shownTree = useMemo(() => withoutEmptyComponents(tree, (n) => !!scan.audits[n.path]?.total || !!scan.audits[n.path]?.error || tabs.some((t) => t.path === n.path)), [tree, scan.audits, tabs]);
  const shownPages = useMemo(() => flattenPages(shownTree), [shownTree]);

  // ---- Interface -------------------------------------------------------------
  const pagesPanel = useSidePanel({ id: 'pages', initial: 264, min: 200, max: 400, collapseBelow: 900 });
  const codePanel = useSidePanel({ id: 'code', initial: 400, min: 280, max: 800, collapseBelow: 1120 });
  // In a small window there's room for one side panel next to the workspace.
  const togglePages = useEvent(() => {
    if (pagesPanel.collapsed && window.innerWidth < 900) codePanel.setCollapsed(true);
    pagesPanel.toggle();
  });
  const toggleCode = useEvent(() => {
    if (codePanel.collapsed && window.innerWidth < 900) pagesPanel.setCollapsed(true);
    codePanel.toggle();
  });
  const [codeSlot, setCodeSlot] = useState<HTMLElement | null>(null);
  // What covers the workspace, if anything.
  const [view, setView] = useState<View | null>(null);
  // Once opened, the services view stays alive so a running task isn't lost.
  const [servicesUsed, setServicesUsed] = useState(false);
  useEffect(() => { if (view === 'services') setServicesUsed(true); }, [view]);
  const [githubOpen, setGithubOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isDropping, setIsDropping] = useState(false);
  const overlayOpen = settingsOpen || paletteOpen || shortcutsOpen || githubOpen;

  const openSettings = useCallback((tab: SettingsTab = 'general') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);
  const connect = useCallback(() => openSettings('providers'), [openSettings]);

  const loadProject = async (handle: any, enter: boolean) => {
    const id = await getProjectId(handle);
    const nextTree = await buildFileTree(handle);
    scan.reset();
    setTabs([]);
    setActivePath(null);
    setUnsaved({});
    setJumps({});
    setView(null);
    setNeedsPermission(false);
    setCompletedFiles((prev) => adoptLegacyStatuses(prev, id));
    setProject({ handle, id });
    setTree(nextTree);
    if (enter) setScreen('app');
    await saveProjectHandle(handle);
    setRecents(await rememberProject(id, handle));
  };

  // Reopen the last project.
  useEffect(() => {
    (async () => {
      setRecents(await getRecentProjects());
      const handle = await getProjectHandle();
      if (!handle) {
        setScreen('onboarding');
        return;
      }
      setOnboarded(true);
      if (await verifyPermission(handle, true)) {
        await loadProject(handle, true);
      } else {
        setProject({ handle, id: await getProjectId(handle) });
        setNeedsPermission(true);
        setScreen('app');
      }
    })().catch(() => setScreen('onboarding'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Returns false if the user wants to stay on the current project. */
  const settleUnsaved = async (): Promise<boolean> => {
    if (unsavedCount === 0) return true;
    const choice = await ask({
      title: 'Save changes first?',
      body: `${unsavedCount} page${unsavedCount === 1 ? ' has' : 's have'} changes that aren't in your files yet.`,
      choices: [{ id: 'discard', label: "Don't save", danger: true }, { id: 'save', label: 'Save all' }],
    });
    if (choice === 'save') return saveAll();
    return choice === 'discard';
  };

  const openHandle = async (handle: any) => {
    if (!(await settleUnsaved())) return;
    try {
      if (!(await verifyPermission(handle, true))) {
        toast('Alt-Tag Studio needs permission to edit this folder.', 'error');
        return;
      }
      // First-time users see what was found before the workspace opens.
      await loadProject(handle, onboarded);
    } catch {
      toast(`Could not open ${handle.name}. It may have been moved or deleted.`, 'error');
    }
  };

  const openProject = useEvent(async () => {
    let handle: any;
    try {
      handle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
    } catch {
      return; // The folder picker was cancelled.
    }
    await openHandle(handle);
  });
  const openRecent = useEvent((r: RecentProject) => openHandle(r.handle));

  const refresh = useEvent(async () => {
    if (!project || isRefreshing) return;
    setIsRefreshing(true);
    try {
      setTree(await buildFileTree(project.handle));
      toast('File list refreshed.', 'success');
    } catch {
      toast('Could not read the project folder.', 'error');
    } finally {
      setIsRefreshing(false);
    }
  });

  // Drop a folder anywhere to open it.
  const dropRef = useRef(0);
  useEffect(() => {
    const isFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (isFiles(e)) { dropRef.current++; setIsDropping(true); } };
    const leave = (e: DragEvent) => { if (isFiles(e) && --dropRef.current <= 0) { dropRef.current = 0; setIsDropping(false); } };
    const over = (e: DragEvent) => { if (isFiles(e)) e.preventDefault(); };
    const drop = async (e: DragEvent) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      dropRef.current = 0;
      setIsDropping(false);
      const item = [...(e.dataTransfer?.items ?? [])].find((i) => i.kind === 'file');
      const handle = await (item as any)?.getAsFileSystemHandle?.();
      if (handle?.kind === 'directory') openDropped(handle);
      else toast('Drop a folder, not a file.', 'info');
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openDropped = useEvent((handle: any) => openHandle(handle));

  // ---- Pages -----------------------------------------------------------------
  const openPage = useEvent((node: { path: string; handle: any }, index?: number) => {
    setTabs((t) => (t.some((x) => x.path === node.path) ? t : [...t, { path: node.path, handle: node.handle }]));
    setActivePath(node.path);
    setView(null);
    if (index !== undefined) setJumps((j) => ({ ...j, [node.path]: { index, nonce: Date.now() } }));
  });

  // Open the first page that needs work, so the workspace is never empty.
  const autoOpened = useRef<string | null>(null);
  useEffect(() => {
    if (screen !== 'app' || !project || activePath || tabs.length || autoOpened.current === project.id) return;
    const first = scan.pages.find((p) => (scan.audits[p.path]?.issues ?? []).some((i) => i.kind === 'missing')) ?? (scan.isScanning ? undefined : scan.pages.find((p) => scan.audits[p.path]?.total));
    if (first) {
      autoOpened.current = project.id;
      openPage(first);
    }
  }, [screen, project, activePath, tabs.length, scan.pages, scan.audits, scan.isScanning, openPage]);

  const onUnsavedChange = useCallback((path: string, dirty: boolean) => {
    setUnsaved((prev) => {
      if (!!prev[path] === dirty) return prev;
      const next = { ...prev };
      if (dirty) next[path] = true;
      else delete next[path];
      return next;
    });
  }, []);

  const closeTab = useEvent(async (path: string) => {
    const tab = tabs.find((t) => t.path === path);
    if (!tab) return;
    if (unsaved[path]) {
      const choice = await ask({
        title: `Save ${tab.handle.name}?`,
        body: "Its changes aren't in the file yet.",
        choices: [{ id: 'discard', label: "Don't save", danger: true }, { id: 'save', label: 'Save' }],
      });
      if (!choice) return;
      if (choice === 'save' && !(await editors.current[path]?.saveFile())) return;
    }
    const rest = tabs.filter((t) => t.path !== path);
    setTabs(rest);
    onUnsavedChange(path, false);
    scan.release(tab);
    if (activePath === path) setActivePath(rest[rest.length - 1]?.path ?? null);
  });

  const save = useEvent(() => { if (activePath) editors.current[activePath]?.saveFile(); });
  const saveAll = async (): Promise<boolean> => {
    let saved = 0;
    let failed = 0;
    for (const path of Object.keys(unsaved)) {
      if (await editors.current[path]?.saveFile()) saved++;
      else failed++;
    }
    if (failed) toast(`${saved} saved, ${failed} not saved.`, 'error');
    else if (saved > 1) toast(`${saved} pages saved.`, 'success');
    return failed === 0;
  };

  const nextPage = useEvent(() => {
    const next = scan.pages.find((p) => p.path !== activePath && (scan.audits[p.path]?.issues ?? []).some((i) => i.kind === 'missing'));
    return next ? { name: next.name, open: () => openPage(next) } : null;
  });

  /** An editor for any page, loaded in the background if it isn't open. */
  const editorFor = async (page: FileNode): Promise<EditorRef | null> => {
    setTabs((t) => (t.some((x) => x.path === page.path) ? t : [...t, { path: page.path, handle: page.handle }]));
    for (let i = 0; i < 200; i++) {
      const ed = editors.current[page.path];
      if (ed?.getContent() !== undefined) return ed;
      await new Promise((r) => setTimeout(r, 25));
    }
    toast(`Could not open ${page.name}.`, 'error');
    return null;
  };
  const fixFromReport = useEvent(async (page: FileNode, index: number, alt: string) => {
    const ed = await editorFor(page);
    if (!ed) return;
    ed.applyAltAt(index, alt);
    toast('Alt text added. Save to update the file.', 'success', { label: 'Undo', run: () => editors.current[page.path]?.undo() });
  });
  const suggestFromReport = useEvent(async (page: FileNode, index: number) => (await editorFor(page))?.suggestAt(index) ?? null);

  /** Describe an image that isn't part of a page in the project. */
  const describe = useEvent(async (file: File, context: ImageContext): Promise<string | null> => {
    if (!activeProvider) {
      connect();
      return null;
    }
    try {
      const image = await prepareImage(file);
      const order = autoSwitch ? [activeProvider, ...connected.filter((p) => p !== activeProvider)] : [activeProvider];
      for (const [i, p] of order.entries()) {
        try {
          return await generateAltText(p, apiKeys[p], image, { model: providerModels[p], prompt: buildPrompt(altPrefs, context) });
        } catch (e) {
          if (!(e instanceof QuotaError) || i === order.length - 1) throw e;
          toast(`${PROVIDERS[p].name} is out of quota. Trying ${PROVIDERS[order[i + 1]].name}.`, 'info');
        }
      }
    } catch (e: any) {
      toast(e?.message || 'The AI could not describe this image.', 'error');
    }
    return null;
  });

  // An AI app wrote alt text into a file.
  const pickUpChanges = useEvent(async () => {
    if (!project || needsPermission) return;
    await Promise.all(Object.values(editors.current).map((ed) => ed.reload().catch(() => {})));
    setTree(await buildFileTree(project.handle).catch(() => tree));
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const stop = window.connections?.onFilesChanged(() => { clearTimeout(timer); timer = setTimeout(pickUpChanges, 400); });
    return () => { clearTimeout(timer); stop?.(); };
  }, [pickUpChanges]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (unsavedCount === 0) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [unsavedCount]);

  // ---- Commands ----------------------------------------------------------------
  const inApp = screen === 'app' && !!project;
  const run = useEvent((c: MenuCommand) => {
    const ed = activePath ? editors.current[activePath] : undefined;
    switch (c) {
      case 'open': openProject(); break;
      case 'settings': if (inApp) openSettings(); break;
      case 'shortcuts': setShortcutsOpen(true); break;
      case 'palette': if (inApp) setPaletteOpen(true); break;
      case 'report': if (inApp) setView((v) => (v === 'report' ? null : 'report')); break;
      case 'website': if (hasConnections() && screen !== 'loading') setView('website'); break;
      case 'services': if (hasConnections() && inApp) setView('services'); break;
      case 'toggle-pages': if (inApp) togglePages(); break;
      case 'toggle-code': if (inApp) { if (view) { setView(null); if (codePanel.collapsed) toggleCode(); } else toggleCode(); } break;
      case 'save': save(); break;
      case 'save-all': saveAll(); break;
      case 'save-copy': ed?.saveCopy(); break;
      case 'restore': ed?.restoreOriginal(); break;
      case 'undo': ed?.undo(); break;
      case 'redo': ed?.redo(); break;
    }
  });
  useEffect(() => window.desktop?.onCommand(run), [run]);

  const onKey = useEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape' && view && !overlayOpen) {
      // A menu or popup closes first.
      if (!document.querySelector('[role="menu"],[role="listbox"],[role="alertdialog"],[role="dialog"]')) setView(null);
      return;
    }
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const command: MenuCommand | undefined = e.shiftKey
      ? ({ s: 'save-all', c: 'website' } as Record<string, MenuCommand>)[key]
      : ({ k: 'palette', b: 'toggle-pages', j: 'toggle-code', i: 'report', o: 'open', ',': 'settings', '/': 'shortcuts', s: 'save' } as Record<string, MenuCommand>)[key];
    if (!command) return;
    e.preventDefault();
    if (command === 'palette' && paletteOpen) setPaletteOpen(false);
    else if (!overlayOpen) run(command);
  });
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  const icon = (Icon: typeof Save) => <Icon size={16} aria-hidden="true" />;
  const commands: Command[] = useMemo(() => [
    { id: 'save', label: 'Save page', icon: icon(Save), keys: 'mod+s', run: () => run('save') },
    { id: 'save-all', label: 'Save all pages', icon: icon(SaveAll), keys: 'mod+shift+s', run: () => run('save-all') },
    { id: 'report', label: 'Project report', icon: icon(ClipboardList), keys: 'mod+i', run: () => setView('report') },
    ...(hasConnections() ? [
      { id: 'website', label: 'Check a website', icon: icon(Globe), keys: 'mod+shift+c', run: () => setView('website') },
      { id: 'services', label: 'Connected services', icon: icon(Plug), run: () => setView('services') },
      { id: 'connections', label: 'Let AI apps use Alt-Tag Studio', icon: icon(Plug), run: () => openSettings('connections') },
    ] : []),
    { id: 'github', label: 'Add GitHub check', icon: icon(GitPullRequest), run: () => setGithubOpen(true) },
    { id: 'pages', label: 'Show or hide pages', icon: icon(PanelLeft), keys: 'mod+b', run: () => run('toggle-pages') },
    { id: 'code', label: 'Show or hide code', icon: icon(Code2), keys: 'mod+j', run: () => run('toggle-code') },
    { id: 'open', label: 'Open another folder', icon: icon(FolderOpen), keys: 'mod+o', run: () => run('open') },
    { id: 'refresh', label: 'Refresh file list', icon: icon(RefreshCw), run: refresh },
    { id: 'theme', label: isDark ? 'Switch to light mode' : 'Switch to dark mode', icon: icon(isDark ? Sun : Moon), run: () => setTheme(isDark ? 'light' : 'dark') },
    { id: 'ai', label: 'AI providers', icon: icon(Sparkles), run: connect },
    { id: 'settings', label: 'Settings', icon: icon(Settings), keys: 'mod+,', run: () => openSettings() },
    { id: 'keys', label: 'Keyboard shortcuts', icon: icon(Keyboard), keys: 'mod+/', run: () => run('shortcuts') },
  ], [isDark, run, refresh, connect, openSettings]);

  // ---- Screens -------------------------------------------------------------------
  const shortcutSheet = <ShortcutSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />;
  const settingsPanel = (
    <SettingsPanel
      open={settingsOpen} tab={settingsTab} onTab={setSettingsTab} onClose={() => setSettingsOpen(false)}
      theme={theme} setTheme={setTheme} hasSystemAccent={hasSystemAccent} systemAccent={systemAccent} setSystemAccent={setSystemAccent}
      autoSave={autoSave} setAutoSave={setAutoSave} autoSwitch={autoSwitch} setAutoSwitch={setAutoSwitch}
      memory={altTextMemory} setMemory={setAltTextMemory} apiKeys={apiKeys} setKey={setKey}
      defaultProvider={connected.includes(defaultProvider) || !connected.length ? defaultProvider : connected[0]} setDefaultProvider={setDefaultProvider}
      models={providerModels} setModel={(p, m) => setProviderModels((prev) => { const next = { ...prev }; if (m) next[p] = m; else delete next[p]; return next; })}
      prefs={altPrefs} setPrefs={setAltPrefs}
      onServices={() => { setSettingsOpen(false); setView('services'); }}
    />
  );
  const websiteView = view === 'website' && (
    <div className="report-in absolute inset-0 z-30">
      <WebsiteView canGenerate={connected.length > 0} describe={describe} onClose={() => setView(null)} />
    </div>
  );
  if (screen === 'loading') return <div className="h-full bg-canvas" />;
  if (screen === 'onboarding' || !project) {
    return (
      <>
        <div inert={view === 'website'} className="h-full">
          <Onboarding
            startOnly={onboarded}
            provider={defaultProvider}
            onProvider={setDefaultProvider}
            apiKeys={apiKeys}
            onKey={setKey}
            recents={recents}
            isDropping={isDropping}
            onOpen={openProject}
            onOpenRecent={openRecent}
            project={project && { ...project, pages: scan.pages, audits: scan.audits, isScanning: scan.isScanning }}
            onFinish={() => { setOnboarded(true); setScreen('app'); }}
            onWebsite={hasConnections() ? () => setView('website') : undefined}
          />
        </div>
        {view === 'website' && <div className="fixed inset-0 z-30 flex flex-col bg-surface"><div className="drag h-12 shrink-0" /><div className="relative min-h-0 flex-1">{websiteView}</div></div>}
        {settingsPanel}
        {shortcutSheet}
      </>
    );
  }

  const issueCount = scan.pages.reduce((n, p) => n + (scan.audits[p.path]?.issues.filter((i) => i.kind !== 'decorative').length ?? 0), 0);
  const missingCount = scan.pages.reduce((n, p) => n + (scan.audits[p.path]?.issues.filter((i) => i.kind === 'missing').length ?? 0), 0);
  const active = tabs.find((t) => t.path === activePath);

  return (
    <div className="flex h-full flex-col" style={{ background: 'var(--sidebar)' }}>
      <div className="drag flex h-12 shrink-0 items-center gap-2" style={{ paddingLeft: 'var(--titlebar-start)', paddingRight: 'var(--titlebar-end)' }}>
        <IconButton label={pagesPanel.collapsed ? 'Show pages' : 'Hide pages'} keys="mod+b" aria-expanded={!pagesPanel.collapsed} onClick={togglePages}><PanelLeft size={20} aria-hidden="true" /></IconButton>
        <button type="button" onClick={() => setPaletteOpen(true)} className="mx-auto flex h-8 w-full max-w-sm items-center gap-2 rounded-lg bg-hover px-3 text-sm text-muted transition-colors duration-150 hover:bg-pressed">
          <Search size={16} aria-hidden="true" /> <span className="truncate">Search pages and commands</span> <Kbd keys="mod+k" className="ml-auto" />
        </button>
        <Button
          variant={unsavedCount ? 'primary' : 'ghost'}
          keys={unsavedCount > 1 ? 'mod+shift+s' : 'mod+s'}
          disabled={!unsavedCount}
          onClick={() => saveAll()}
          className="min-w-24 disabled:opacity-100 disabled:text-muted"
        >
          {unsavedCount ? icon(Save) : icon(Check)} {unsavedCount > 1 ? `Save ${unsavedCount} pages` : unsavedCount ? 'Save' : 'Saved'}
        </Button>
        <IconButton label={codePanel.collapsed || view ? 'Show code' : 'Hide code'} keys="mod+j" aria-expanded={!codePanel.collapsed && !view} onClick={() => run('toggle-code')}><PanelRight size={20} aria-hidden="true" /></IconButton>
      </div>

      <div className="flex min-h-0 flex-1">
        <SidePanel panel={pagesPanel} side="left" label="pages panel" reserve={400} railWidth={56}>
          <PagesPanel
            projectName={project.handle.name}
            tree={shownTree}
            allPages={scan.pages}
            audits={scan.audits}
            collapsed={pagesPanel.collapsed}
            activePath={view ? null : activePath}
            statusOf={(path) => completedFiles[`${project.id}::${path}`]}
            unsaved={unsaved}
            recents={recents}
            isRefreshing={isRefreshing}
            view={view}
            issueCount={issueCount}
            onOpenPage={(n) => openPage(n)}
            onOpenProject={openProject}
            onOpenRecent={openRecent}
            onRefresh={refresh}
            onView={setView}
            onSettings={() => openSettings()}
          />
        </SidePanel>

        <main className="relative flex min-w-0 flex-1 overflow-hidden border-t border-line bg-canvas">
          <div inert={!!view} className="flex min-w-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              {tabs.length > 1 && (
                <nav aria-label="Open pages" className="shrink-0 border-b border-line">
                  <ul className="flex gap-1 overflow-x-auto p-1">
                    {tabs.map((t) => {
                      const on = t.path === activePath;
                      return (
                        <li key={t.path} className={cn('group flex h-8 shrink-0 items-center rounded-lg transition-colors duration-150', on ? 'bg-pressed' : 'hover:bg-hover')}>
                          <button type="button" aria-current={on ? 'page' : undefined} title={t.path} onClick={() => setActivePath(t.path)} className={cn('flex h-8 items-center gap-2 rounded-lg pl-3 pr-1 text-sm', on ? 'font-medium' : 'text-muted')}>
                            {t.handle.name}
                            {unsaved[t.path] && <span className="size-2 rounded-full bg-accent-ink"><span className="sr-only">unsaved changes</span></span>}
                          </button>
                          <button type="button" aria-label={`Close ${t.handle.name}`} onClick={() => closeTab(t.path)} className="mr-1 flex size-6 items-center justify-center rounded text-muted transition-colors duration-150 hover:bg-pressed hover:text-ink"><X size={12} aria-hidden="true" /></button>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
              )}
              {needsPermission ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
                  <FolderOpen size={40} className="text-muted" aria-hidden="true" />
                  <h1 className="text-lg font-semibold">Continue with {project.handle.name}?</h1>
                  <Button variant="primary" size="lg" onClick={() => openHandle(project.handle)}>Allow access</Button>
                </div>
              ) : !active && (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
                  <h1 className="text-lg font-semibold">{scan.isScanning ? 'Looking for images…' : shownPages.length ? 'Choose a page' : 'No pages with images in this folder'}</h1>
                  <p className="text-sm text-muted">{shownPages.length ? 'Pick one from the list, or search with the bar above.' : 'Open a folder with HTML, Markdown, React, Vue or Astro files.'}</p>
                  {!shownPages.length && !scan.isScanning && <Button className="mt-4" onClick={openProject}><FolderOpen size={16} aria-hidden="true" /> Open another folder</Button>}
                </div>
              )}
              {tabs.map((t) => (
                <div key={`${project.id}|${t.path}`} className={t.path === activePath ? 'min-h-0 flex-1' : 'hidden'}>
                  <Editor
                    ref={(el) => {
                      if (el) editors.current[t.path] = el;
                      else delete editors.current[t.path];
                    }}
                    filePath={t.path}
                    fileHandle={t.handle}
                    projectDirHandle={project.handle}
                    projectId={project.id}
                    apiKeys={apiKeys}
                    aiProvider={defaultProvider}
                    isAutoSaveEnabled={autoSave}
                    autoSwitchEnabled={autoSwitch}
                    altTextMemory={altTextMemory}
                    setAltTextMemory={setAltTextMemory}
                    completedFiles={completedFiles}
                    setCompletedFiles={setCompletedFiles}
                    onUnsavedChange={onUnsavedChange}
                    onAudit={scan.report}
                    onConnect={connect}
                    nextPage={nextPage}
                    providerModels={providerModels}
                    altPrefs={altPrefs}
                    jumpRequest={jumps[t.path]}
                    isVisible={t.path === activePath}
                    isActive={t.path === activePath && !overlayOpen && !view}
                    codeSlot={codeSlot}
                  />
                </div>
              ))}
            </div>
            <SidePanel panel={codePanel} side="right" label="code panel" reserve={(pagesPanel.collapsed ? 56 : pagesPanel.width) + 400} className="bg-surface">
              <div ref={setCodeSlot} className="h-full" />
            </SidePanel>
          </div>
          {websiteView}
          {servicesUsed && (
            <div hidden={view !== 'services'} className="report-in absolute inset-0 z-30">
              <ServicesView visible={view === 'services'} provider={activeProvider} apiKeys={apiKeys} models={providerModels} prefs={altPrefs} onConnectAi={connect} onShow={() => setView('services')} onClose={() => setView(null)} />
            </div>
          )}
          {view === 'report' && (
            <div className="report-in absolute inset-0 z-30">
              <ReportView
                total={scan.pages.length}
                onGithub={() => setGithubOpen(true)}
                pages={shownPages}
                audits={scan.audits}
                scanned={scan.scanned}
                isScanning={scan.isScanning}
                root={project.handle}
                projectId={project.id}
                canGenerate={connected.length > 0}
                onClose={() => setView(null)}
                onOpen={(p, i) => openPage(p, i)}
                onFix={fixFromReport}
                onSuggest={suggestFromReport}
              />
            </div>
          )}
          {isDropping && <div aria-hidden="true" className="absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent-ink bg-accent-soft text-lg font-semibold text-accent-ink">Drop to open this folder</div>}
        </main>
      </div>

      {settingsPanel}
      <GithubCheck open={githubOpen} onClose={() => setGithubOpen(false)} root={project.handle} missing={missingCount} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} pages={shownPages} onOpenPage={openPage} />
      {shortcutSheet}
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <TipProvider delay={400}>
        <FeedbackProvider>
          <Studio />
        </FeedbackProvider>
      </TipProvider>
    </MotionConfig>
  );
}
