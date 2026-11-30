import React, { useState, useEffect, useImperativeHandle, forwardRef, useMemo, useRef, useCallback } from 'react';
import { Zap, RotateCcw, Save, SkipForward, SkipBack, Info, EyeOff, Undo2, Redo2, Sparkles, Square, CheckCheck } from 'lucide-react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { tomorrow } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { resolveImagePath, isMarkdownFile } from '../lib/fileSystem';
import { parseImages, writeAltText, ImageRef, getImageContext, ImageContext } from '../lib/images';
import { AIProviderId, AltTextPrefs, PROVIDER_ORDER, PreparedImage, QuotaError, buildPrompt, generateAltText, prepareImage } from '../lib/ai';
import { ProviderDropdown } from './ProviderDropdown';

export type FileStatus = 'completed' | 'pending';

const PROVIDERS: Record<AIProviderId, { id: AIProviderId; name: string; iconSrc: string }> = {
  gemini: { id: 'gemini', name: 'Google Gemini', iconSrc: './icons/gemini.svg?v=2' },
  openai: { id: 'openai', name: 'OpenAI ChatGPT', iconSrc: './icons/openai.svg?v=2' },
  anthropic: { id: 'anthropic', name: 'Anthropic Claude', iconSrc: './icons/anthropic.svg?v=2' },
};

const MEMORY_SEP = '::';
const draftKey = (index: number, img: ImageRef) => `${index}|${img.originalSrc ?? ''}`;

interface EditorProps {
  filePath: string;
  fileHandle: any;
  projectDirHandle: any;
  projectId: string;
  apiKeys: Record<string, string>;
  aiProvider: string;
  showToast: (msg: string, type: 'info' | 'success' | 'error') => void;
  isAutoSaveEnabled: boolean;
  autoSwitchEnabled: boolean;
  altTextMemory: Record<string, string>;
  setAltTextMemory: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  completedFiles: Record<string, FileStatus>;
  setCompletedFiles: React.Dispatch<React.SetStateAction<Record<string, FileStatus>>>;
  onUnsavedChange?: (path: string, isUnsaved: boolean) => void;
  /** Only the visible editor responds to keyboard shortcuts. */
  isActive: boolean;
  /** Optional model override per provider. */
  providerModels: Partial<Record<string, string>>;
  altPrefs: AltTextPrefs;
  /** Ask the editor to show a specific image (from the project report). */
  jumpRequest?: { index: number; nonce: number };
}

export interface EditorRef {
  /** Returns true if the file on disk now matches the editor. */
  saveFile: () => Promise<boolean>;
  saveCopy: () => Promise<void>;
  restoreOriginal: () => void;
  /** Current editor content, including unsaved changes. */
  getContent: () => string | undefined;
}

interface ImageState {
  file: File | null;
  url: string;
  error: string;
  memoryKey: string | null;
}

const EMPTY_IMAGE: ImageState = { file: null, url: '', error: '', memoryKey: null };

export const Editor = forwardRef<EditorRef, EditorProps>(({
  filePath, fileHandle, projectDirHandle, projectId, apiKeys, aiProvider: defaultAiProvider, showToast,
  isAutoSaveEnabled, autoSwitchEnabled, altTextMemory, setAltTextMemory, completedFiles, setCompletedFiles, onUnsavedChange, isActive, providerModels, altPrefs, jumpRequest,
}, ref) => {
  const isMarkdown = isMarkdownFile(fileHandle.name);
  const statusKey = `${projectId}${MEMORY_SEP}${filePath}`;

  const [content, setContent] = useState('');
  // Undo/redo of alt-text edits: each entry is the file content plus the image that was selected.
  const historyRef = useRef<{ undo: { content: string; index: number }[]; redo: { content: string; index: number }[] }>({ undo: [], redo: [] });
  const [historyVersion, setHistoryVersion] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  /** The file as it was when it was opened (for "Restore Original"). */
  const [openedContent, setOpenedContent] = useState('');
  /** The content last read from or written to disk (for unsaved tracking). */
  const [savedContent, setSavedContent] = useState('');
  const diskModifiedRef = useRef<number>(0);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [image, setImage] = useState<ImageState>(EMPTY_IMAGE);
  const [altDraft, setAltDraft] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [localProvider, setLocalProvider] = useState(defaultAiProvider);
  const [isLoadedFromMemory, setIsLoadedFromMemory] = useState(false);
  const [isAiDraft, setIsAiDraft] = useState(false);
  // AI drafts made by "Generate drafts for all missing", keyed by image position + src
  // (writing alt text never changes either, so keys stay valid while you edit).
  const [drafts, setDrafts] = useState<Record<string, { text: string; memoryKey: string | null }>>({});
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);
  const batchStopRef = useRef(false);

  // Bumped whenever the shown image changes, so late results for an old image are dropped.
  const imageTokenRef = useRef(0);
  const activeTagRef = useRef<HTMLDivElement>(null);

  const images = useMemo(() => (isLoaded ? parseImages(content, isMarkdown) : []), [content, isMarkdown, isLoaded]);
  const currentImg: ImageRef | undefined = images[currentIndex];
  const isDirty = isLoaded && content !== savedContent;
  const imageContext = useMemo(
    () => (currentImg ? getImageContext(content, currentImg, isMarkdown) : undefined),
    [content, currentImg, isMarkdown],
  );

  // ---- Loading -------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const file = await fileHandle.getFile();
      const text = await file.text();
      if (cancelled) return;
      diskModifiedRef.current = file.lastModified;
      setContent(text);
      setOpenedContent(text);
      setSavedContent(text);
      historyRef.current = { undo: [], redo: [] };
      setHistoryVersion((v) => v + 1);
      setCurrentIndex(0);
      setIsLoaded(true);
    })().catch(() => showToast(`Could not read ${fileHandle.name}.`, 'error'));
    return () => {
      cancelled = true;
    };
  }, [fileHandle]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onUnsavedChange?.(filePath, isDirty);
  }, [isDirty, filePath, onUnsavedChange]);

  // Keep the index valid if images disappear (e.g. after Restore Original).
  useEffect(() => {
    if (images.length > 0 && currentIndex > images.length - 1) setCurrentIndex(images.length - 1);
  }, [images.length, currentIndex]);

  // ---- Current image -------------------------------------------------------
  const imageIdentity = currentImg ? `${currentIndex}|${currentImg.originalSrc}|${currentImg.alt}` : '';

  useEffect(() => {
    if (!currentImg) return;
    const token = ++imageTokenRef.current;
    setIsGenerating(false);
    let objectUrl = '';

    (async () => {
      const existingAlt = currentImg.alt ?? '';
      if (!currentImg.originalSrc) {
        setImage({ ...EMPTY_IMAGE, error: 'This image tag has no src.' });
        setAltDraft(existingAlt);
        setIsLoadedFromMemory(false);
        return;
      }

      const resolved = await resolveImagePath(projectDirHandle, filePath, currentImg.originalSrc);
      if (token !== imageTokenRef.current) return;

      const memoryKey = resolved.key ? `${projectId}${MEMORY_SEP}${resolved.key}` : null;
      // Memory only fills images that have no alt yet; it never overrides the file.
      let draft = existingAlt;
      let fromMemory = false;
      let fromAi = false;
      const queued = currentImg.alt === null ? drafts[draftKey(currentIndex, currentImg)] : undefined;
      if (queued) {
        draft = queued.text;
        fromAi = true;
      } else if (currentImg.alt === null) {
        // Entries saved before v1.3 were keyed by bare file name (raw or URL-decoded).
        const legacyKey = currentImg.originalSrc.split(/[?#]/)[0].split('/').pop() || '';
        let decodedLegacyKey = legacyKey;
        try { decodedLegacyKey = decodeURIComponent(legacyKey); } catch { /* keep raw */ }
        const remembered =
          (memoryKey && altTextMemory[memoryKey]) ||
          (legacyKey && !legacyKey.includes(MEMORY_SEP) && (altTextMemory[legacyKey] || altTextMemory[decodedLegacyKey]));
        if (remembered) {
          draft = remembered;
          fromMemory = true;
        }
      }
      setAltDraft(draft);
      setIsLoadedFromMemory(fromMemory);
      setIsAiDraft(fromAi);

      if (resolved.status === 'found') {
        objectUrl = URL.createObjectURL(resolved.file);
        setImage({ file: resolved.file, url: objectUrl, error: '', memoryKey });
      } else if (resolved.status === 'remote') {
        setImage({ ...EMPTY_IMAGE, memoryKey, error: 'This image is hosted online, not in the project folder. Write its alt text by hand.' });
      } else {
        setImage({ ...EMPTY_IMAGE, memoryKey, error: 'Image file not found in the project folder.' });
      }
    })();

    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageIdentity, projectDirHandle, filePath, projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    activeTagRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [currentIndex, isLoaded]);

  // ---- AI generation -------------------------------------------------------
  const configuredProviders = useMemo(
    () =>
      PROVIDER_ORDER.reduce((acc, id) => {
        if (apiKeys[id]?.trim()) acc[id] = PROVIDERS[id];
        return acc;
      }, {} as Record<string, (typeof PROVIDERS)[AIProviderId]>),
    [apiKeys],
  );

  useEffect(() => {
    const ids = Object.keys(configuredProviders);
    if (ids.length > 0 && !configuredProviders[localProvider]) setLocalProvider(ids[0]);
  }, [configuredProviders, localProvider]);

  const hasKey = (p: AIProviderId) => !!apiKeys[p]?.trim();

  /**
   * Generate with the selected provider; with Auto-Switch, move to the next provider on quota errors.
   * Returns null if stopped or every provider was out of quota (a toast explains which).
   */
  const runGeneration = async (prepared: PreparedImage, ctx: ImageContext | undefined, shouldContinue: () => boolean) => {
    const start = localProvider as AIProviderId;
    const order = autoSwitchEnabled ? [start, ...PROVIDER_ORDER.filter((p) => p !== start && hasKey(p))] : [start];
    for (let i = 0; i < order.length; i++) {
      const provider = order[i];
      if (!hasKey(provider)) continue;
      if (!shouldContinue()) return null;
      try {
        const text = await generateAltText(provider, apiKeys[provider], prepared, { model: providerModels[provider], prompt: buildPrompt(altPrefs, ctx) });
        if (provider !== start) setLocalProvider(provider);
        return text;
      } catch (e) {
        if (!(e instanceof QuotaError)) throw e;
        const next = order.slice(i + 1).find(hasKey);
        if (next) {
          showToast(`${PROVIDERS[provider].name} quota exceeded. Switching to ${PROVIDERS[next].name}.`, 'info');
        } else if (autoSwitchEnabled) {
          showToast('All configured AI providers are out of quota.', 'error');
        } else {
          showToast(`${PROVIDERS[provider].name} quota exceeded. Enable Auto-Switch in Settings or change provider.`, 'error');
        }
      }
    }
    return null;
  };

  const ensureProviderKey = () => {
    const start = localProvider as AIProviderId;
    if (hasKey(start) || (autoSwitchEnabled && PROVIDER_ORDER.some(hasKey))) return true;
    showToast(`Please provide a ${PROVIDERS[start]?.name ?? 'provider'} API key in Settings.`, 'error');
    return false;
  };

  const generateAlt = async () => {
    if (!image.file || !ensureProviderKey()) return;
    const token = imageTokenRef.current;
    const isCurrent = () => token === imageTokenRef.current;
    setIsGenerating(true);
    try {
      const prepared = await prepareImage(image.file);
      const text = await runGeneration(prepared, imageContext, isCurrent);
      if (text !== null && isCurrent()) {
        // Otherwise the user moved to another image and this result is dropped.
        setAltDraft(text);
        setIsLoadedFromMemory(false);
        setIsAiDraft(false);
      }
    } catch (e: any) {
      if (isCurrent()) showToast(e?.message || 'Failed to connect to the AI provider.', 'error');
    } finally {
      if (isCurrent()) setIsGenerating(false);
    }
  };

  // ---- Batch drafts --------------------------------------------------------
  const missing = images.map((img, i) => ({ img, i })).filter(({ img }) => img.alt === null);
  const missingWithoutDraft = missing.filter(({ img, i }) => !drafts[draftKey(i, img)]);
  const readyDrafts = missing.filter(({ img, i }) => drafts[draftKey(i, img)]);

  const draftAllMissing = async () => {
    if (batch || missingWithoutDraft.length === 0 || !ensureProviderKey()) return;
    const targets = missingWithoutDraft;
    const snapshot = content;
    batchStopRef.current = false;
    let done = 0;
    let made = 0;
    let fromMemory = 0;
    let skipped = 0;
    setBatch({ done: 0, total: targets.length });
    try {
      for (const { img, i } of targets) {
        if (batchStopRef.current) break;
        const resolved = img.originalSrc ? await resolveImagePath(projectDirHandle, filePath, img.originalSrc) : null;
        const memoryKey = resolved?.key ? `${projectId}${MEMORY_SEP}${resolved.key}` : null;
        const remembered = memoryKey ? altTextMemory[memoryKey] : undefined;
        if (remembered) {
          // Reuse saved alt text instead of paying for another API call.
          setDrafts((d) => ({ ...d, [draftKey(i, img)]: { text: remembered, memoryKey } }));
          fromMemory++;
        } else if (resolved?.status === 'found') {
          const prepared = await prepareImage(resolved.file);
          const text = await runGeneration(prepared, getImageContext(snapshot, img, isMarkdown), () => !batchStopRef.current);
          if (text === null) break; // stopped, or every provider is out of quota
          setDrafts((d) => ({ ...d, [draftKey(i, img)]: { text, memoryKey } }));
          made++;
        } else {
          skipped++;
        }
        done++;
        setBatch({ done, total: targets.length });
      }
    } catch (e: any) {
      showToast(e?.message || 'Failed to connect to the AI provider.', 'error');
    } finally {
      setBatch(null);
    }
    const parts = [`${made + fromMemory} draft${made + fromMemory === 1 ? '' : 's'} ready`];
    if (fromMemory) parts.push(`${fromMemory} from memory`);
    if (skipped) parts.push(`${skipped} skipped (image online or not found)`);
    if (done < targets.length) parts.push(`${targets.length - done} not started`);
    showToast(`${parts.join(' · ')}. Review each, or apply them all.`, made + fromMemory > 0 ? 'success' : 'info');
  };

  const applyAllDrafts = () => {
    if (readyDrafts.length === 0) return;
    let next = content;
    // Write from the end so earlier image positions stay valid.
    for (const { img, i } of [...readyDrafts].reverse()) next = writeAltText(next, img, drafts[draftKey(i, img)].text);
    const remembered: Record<string, string> = {};
    for (const { img, i } of readyDrafts) {
      const d = drafts[draftKey(i, img)];
      if (d.memoryKey) remembered[d.memoryKey] = d.text;
    }
    setAltTextMemory((prev) => ({ ...prev, ...remembered }));
    setDrafts((prev) => {
      const copy = { ...prev };
      for (const { img, i } of readyDrafts) delete copy[draftKey(i, img)];
      return copy;
    });
    commitContent(next);
    showToast(`Applied ${readyDrafts.length} draft${readyDrafts.length === 1 ? '' : 's'}. Undo with ${modKey}Z if needed.`, 'success');
  };

  // A draft finishing for the image you're looking at fills the empty box.
  useEffect(() => {
    if (!currentImg || currentImg.alt !== null || altDraft) return;
    const d = drafts[draftKey(currentIndex, currentImg)];
    if (d) {
      setAltDraft(d.text);
      setIsAiDraft(true);
    }
  }, [drafts]); // eslint-disable-line react-hooks/exhaustive-deps

  // Jump requests from the project report.
  useEffect(() => {
    if (!isLoaded || !jumpRequest) return;
    setCurrentIndex(Math.max(0, Math.min(jumpRequest.index, images.length - 1)));
  }, [jumpRequest?.nonce, isLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Saving --------------------------------------------------------------
  const saveFile = useCallback(
    async (isAutoSave: boolean): Promise<boolean> => {
      if (!isLoaded) return false;
      const toWrite = content;
      try {
        const onDisk = await fileHandle.getFile();
        if (onDisk.lastModified !== diskModifiedRef.current) {
          const diskText = await onDisk.text();
          if (diskText !== savedContent) {
            if (isAutoSave) {
              showToast(`${fileHandle.name} was changed outside Alt-Tag Studio. Auto-save skipped it.`, 'error');
              return false;
            }
            const overwrite = window.confirm(
              `${fileHandle.name} was changed by another program since it was opened here.\n\nOverwrite those changes with the version in Alt-Tag Studio?`,
            );
            if (!overwrite) return false;
          }
        }
        if (toWrite === savedContent && onDisk.lastModified === diskModifiedRef.current) {
          if (!isAutoSave) showToast('No changes to save.', 'info');
          return true;
        }
        const writable = await fileHandle.createWritable();
        await writable.write(toWrite);
        await writable.close();
        diskModifiedRef.current = (await fileHandle.getFile()).lastModified;
        setSavedContent(toWrite);
        if (!isAutoSave) showToast(`${fileHandle.name} saved.`, 'success');
        return true;
      } catch {
        showToast(`Could not save ${fileHandle.name}. You may need to grant file permissions.`, 'error');
        return false;
      }
    },
    [isLoaded, content, savedContent, fileHandle, showToast],
  );

  // Auto-save reads the latest state through a ref, so typing doesn't restart the timer.
  const autoSaveRef = useRef<() => void>(() => {});
  autoSaveRef.current = () => {
    if (isDirty) saveFile(true);
  };
  useEffect(() => {
    if (!isAutoSaveEnabled) return;
    const interval = setInterval(() => autoSaveRef.current(), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [isAutoSaveEnabled]);

  useImperativeHandle(ref, () => ({
    saveFile: () => saveFile(false),
    getContent: () => (isLoaded ? content : undefined),
    saveCopy: async () => {
      try {
        const dot = fileHandle.name.lastIndexOf('.');
        const base = dot > 0 ? fileHandle.name.slice(0, dot) : fileHandle.name;
        const ext = dot > 0 ? fileHandle.name.slice(dot) : '';
        const blob = new Blob([content], { type: isMarkdown ? 'text/markdown' : 'text/html' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${base}-copy${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch {
        showToast('Failed to save copy.', 'error');
      }
    },
    restoreOriginal: () => {
      if (content === openedContent) {
        showToast('No changes since this file was opened.', 'info');
        return;
      }
      if (!window.confirm(`Discard every change made to ${fileHandle.name} since it was opened here?\n\nThe file on disk is not changed until you save.`)) return;
      commitContent(openedContent);
      showToast('Restored to the version you opened. Save to write it to disk.', 'info');
    },
  }));

  // ---- Edit history --------------------------------------------------------
  const commitContent = (next: string) => {
    if (next === content) return;
    const h = historyRef.current;
    h.undo.push({ content, index: currentIndex });
    if (h.undo.length > 200) h.undo.shift();
    h.redo = [];
    setHistoryVersion((v) => v + 1);
    setContent(next);
  };

  const undo = () => {
    const h = historyRef.current;
    const prev = h.undo.pop();
    if (!prev) return;
    h.redo.push({ content, index: currentIndex });
    setHistoryVersion((v) => v + 1);
    setContent(prev.content);
    setCurrentIndex(prev.index);
  };

  const redo = () => {
    const h = historyRef.current;
    const next = h.redo.pop();
    if (!next) return;
    h.undo.push({ content, index: currentIndex });
    setHistoryVersion((v) => v + 1);
    setContent(next.content);
    setCurrentIndex(next.index);
  };

  const canUndo = historyVersion >= 0 && historyRef.current.undo.length > 0;
  const canRedo = historyVersion >= 0 && historyRef.current.redo.length > 0;

  // ---- Alt text actions ----------------------------------------------------
  const goNext = () => {
    if (currentIndex < images.length - 1) setCurrentIndex(currentIndex + 1);
    else showToast('You have reached the last image.', 'info');
  };

  const applyAlt = (alt: string) => {
    if (!currentImg) return;
    commitContent(writeAltText(content, currentImg, alt));
    goNext();
  };

  const saveAlt = () => {
    const alt = altDraft.trim();
    if (!alt) {
      showToast('Write the alt text first, or mark the image as decorative.', 'error');
      return;
    }
    if (image.memoryKey) {
      const key = image.memoryKey;
      setAltTextMemory((prev) => ({ ...prev, [key]: alt }));
    }
    if (currentImg) {
      const key = draftKey(currentIndex, currentImg);
      setDrafts((prev) => {
        if (!prev[key]) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
    applyAlt(alt);
  };

  const markDecorative = () => applyAlt('');

  const backImage = () => {
    if (currentIndex > 0) setCurrentIndex(currentIndex - 1);
  };

  // ---- Keyboard shortcuts ---------------------------------------------------
  // Read through a ref so the listener always sees the latest state.
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcutRef.current = (e: KeyboardEvent) => {
    // Alt+Up / Alt+Down move between images (no browser or OS uses these).
    if (e.altKey && !e.metaKey && !e.ctrlKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      if (e.key === 'ArrowDown') goNext();
      else backImage();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (!mod || e.altKey) return;
    const target = e.target as HTMLElement | null;
    const inTextField = !!target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable);
    const key = e.key.toLowerCase();
    if (key === 's' && !e.shiftKey) {
      e.preventDefault();
      saveFile(false);
    } else if (key === 'enter') {
      e.preventDefault();
      if (!isGenerating) saveAlt();
    } else if (key === 'g') {
      e.preventDefault();
      if (image.file && !isGenerating) generateAlt();
    } else if (key === 'z' && !inTextField) {
      // Inside the alt-text box, Cmd/Ctrl+Z keeps undoing typing as usual.
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (key === 'y' && !inTextField && e.ctrlKey) {
      e.preventDefault();
      redo();
    }
  };
  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => shortcutRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive]);

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const modKey = isMac ? '⌘' : 'Ctrl+';
  const altKey = isMac ? '⌥' : 'Alt+';

  // ---- Rendering -----------------------------------------------------------
  const language = isMarkdown ? 'markdown' : 'html';
  const highlighterProps = {
    language,
    style: tomorrow,
    customStyle: { margin: 0, padding: 0, background: 'transparent', whiteSpace: 'pre-wrap', wordBreak: 'break-all' } as React.CSSProperties,
    lineProps: { style: { wordBreak: 'break-all', whiteSpace: 'pre-wrap' } as React.CSSProperties },
    wrapLines: true,
    wrapLongLines: true,
  };

  const renderCodeView = () => {
    if (!currentImg) return null;
    return (
      <div tabIndex={0} aria-label="File source" className="text-sm font-mono leading-relaxed p-4 h-full overflow-y-auto overflow-x-hidden">
        <SyntaxHighlighter {...highlighterProps}>{content.substring(0, currentImg.startIndex)}</SyntaxHighlighter>
        <div ref={activeTagRef} className="bg-indigo-500/20 border-l-4 border-indigo-500 my-1 -mx-4 px-4 py-2 rounded-r animate-fade-in shadow-[inset_0_0_20px_rgba(99,102,241,0.1)]">
          <SyntaxHighlighter {...highlighterProps}>{content.substring(currentImg.startIndex, currentImg.endIndex)}</SyntaxHighlighter>
        </div>
        <SyntaxHighlighter {...highlighterProps}>{content.substring(currentImg.endIndex)}</SyntaxHighlighter>
      </div>
    );
  };

  const status = completedFiles[statusKey];
  const withAlt = images.filter((i) => i.alt !== null).length;

  return (
    <div className="flex-1 overflow-hidden bg-white dark:bg-slate-900 grid grid-cols-12 h-full">
      <section className="col-span-5 border-r border-slate-200 dark:border-slate-800 bg-[#1d1f21] overflow-hidden flex flex-col relative h-full">
        <div className="py-2 min-h-[3.5rem] bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center px-4 shrink-0 justify-between">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200 font-mono">{fileHandle.name}</span>
            {status === 'pending' && <span className="text-[10px] text-orange-500 dark:text-orange-400 font-bold uppercase tracking-wider">Pending Update</span>}
            {status === 'completed' && <span className="text-[10px] text-emerald-500 dark:text-emerald-400 font-bold uppercase tracking-wider">Completed</span>}
            {!status && <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider">In Progress</span>}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={undo} disabled={!canUndo} aria-label="Undo alt-text change" title={`Undo (${modKey}Z)`} aria-keyshortcuts={isMac ? 'Meta+Z' : 'Control+Z'} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent focus:ring-2 focus:ring-indigo-500 outline-none">
              <Undo2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={redo} disabled={!canRedo} aria-label="Redo alt-text change" title={`Redo (${modKey}Shift+Z)`} aria-keyshortcuts={isMac ? 'Meta+Shift+Z' : 'Control+Shift+Z'} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent focus:ring-2 focus:ring-indigo-500 outline-none">
              <Redo2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <select
              aria-label="File status"
              className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-sm font-bold text-slate-700 dark:text-slate-300 rounded-lg px-3 py-1.5 cursor-pointer focus:ring-2 focus:ring-indigo-500 outline-none"
              value={status || 'in-progress'}
              onChange={(e) => {
                const val = e.target.value;
                setCompletedFiles((prev) => {
                  const next = { ...prev };
                  if (val === 'completed' || val === 'pending') next[statusKey] = val;
                  else delete next[statusKey];
                  return next;
                });
                if (val === 'completed') showToast('File marked as completed', 'success');
                else if (val === 'pending') showToast('File marked as pending', 'info');
                else showToast('File marked as in progress', 'info');
              }}
            >
              <option value="in-progress">In Progress</option>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
            </select>
          </div>
        </div>
        <div className="flex-1 overflow-hidden relative">
          {images.length > 0 ? renderCodeView() : (
            <div className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm">{isLoaded ? 'No images found.' : 'Loading…'}</div>
          )}
        </div>
      </section>

      <aside className="col-span-7 flex flex-col min-h-0 bg-slate-50 dark:bg-slate-900/50 p-6 relative h-full overflow-y-auto">
        {images.length > 0 ? (
          <>
            <div className="flex-1 min-h-[250px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm mb-6 flex items-center justify-center p-4 relative overflow-hidden group">
              {image.url ? (
                <img src={image.url} alt={currentImg?.alt || `Preview of ${currentImg?.originalSrc ?? 'image'}`} className="w-full h-full object-contain relative z-10" />
              ) : (
                <div className="text-center">
                  <p className="text-slate-500 text-sm mb-2">{image.error || 'Loading image…'}</p>
                  <p className="text-xs text-slate-400 font-mono break-all">{currentImg?.originalSrc}</p>
                </div>
              )}
            </div>

            <div className="shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
              <div className="grid grid-cols-3 gap-4 mb-5">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Current Image</span>
                  <span className="text-sm font-bold text-slate-700 dark:text-slate-300">Image {currentIndex + 1} of {images.length}</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Images With Alt</span>
                  <span className="text-sm font-bold text-slate-700 dark:text-slate-300">{withAlt} of {images.length}</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">AI Selection</span>
                  {Object.keys(configuredProviders).length > 0 ? (
                    <ProviderDropdown value={localProvider} onChange={(val) => setLocalProvider(val)} providers={configuredProviders} className="w-full text-sm -mt-1" />
                  ) : (
                    <span className="text-xs text-red-500 font-medium">No API Keys Configured</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 mb-5 pt-4 border-t border-slate-200 dark:border-slate-800">
                <span role="status" className="text-xs text-slate-600 dark:text-slate-300 mr-auto">
                  {batch
                    ? `Drafting ${batch.done + 1 > batch.total ? batch.total : batch.done + 1} of ${batch.total}…`
                    : missing.length === 0
                      ? 'Every image in this file has alt text.'
                      : `${missing.length} image${missing.length === 1 ? '' : 's'} without alt${readyDrafts.length ? ` · ${readyDrafts.length} draft${readyDrafts.length === 1 ? '' : 's'} ready to review` : ''}`}
                </span>
                {batch ? (
                  <button type="button" onClick={() => { batchStopRef.current = true; }} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5">
                    <Square className="w-3 h-3" aria-hidden="true" /> Stop
                  </button>
                ) : (
                  missingWithoutDraft.length > 0 && (
                    <button type="button" onClick={draftAllMissing} disabled={isGenerating || Object.keys(configuredProviders).length === 0} title="Writes nothing to the file: each result is a draft for you to review" className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-500/20 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 disabled:opacity-50 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Draft all missing ({missingWithoutDraft.length})
                    </button>
                  )
                )}
                {readyDrafts.length > 0 && !batch && (
                  <button type="button" onClick={applyAllDrafts} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 dark:bg-indigo-500 text-white hover:bg-indigo-700 dark:hover:bg-indigo-400 flex items-center gap-1.5">
                    <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" /> Apply all {readyDrafts.length} drafts
                  </button>
                )}
              </div>

              <div className="flex justify-between items-end mb-4">
                <label htmlFor={`alt-${filePath}`} className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  Alt Text <span className="font-normal text-slate-500">(Edit manually or Generate with AI)</span>
                </label>
                <span className={altDraft.length > 125 ? 'text-xs text-amber-500' : 'text-xs text-slate-400'}>{altDraft.length} characters</span>
              </div>

              <div className="flex flex-col gap-3 mb-4">
                {isAiDraft && (
                  <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-300 text-xs px-3 py-2 rounded-lg font-medium flex items-center gap-2 -mb-1 shadow-sm">
                    <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" /> AI draft. Review it, then Update &amp; Next to write it to the file.
                  </div>
                )}
                {isLoadedFromMemory && (
                  <div className="bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs px-3 py-2 rounded-lg font-medium flex items-center gap-2 -mb-1 shadow-sm">
                    <Info className="w-4 h-4 shrink-0" /> Text retrieved from memory. Check it fits this page.
                  </div>
                )}
                {currentImg?.alt === '' && (
                  <div className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs px-3 py-2 rounded-lg font-medium flex items-center gap-2 -mb-1">
                    <EyeOff className="w-4 h-4 shrink-0" /> Marked as decorative (empty alt). Screen readers skip it.
                  </div>
                )}
                <div className="flex gap-3">
                  <textarea
                    id={`alt-${filePath}`}
                    value={altDraft}
                    onChange={(e) => {
                      setAltDraft(e.target.value);
                      setIsLoadedFromMemory(false);
                      setIsAiDraft(false);
                    }}
                    placeholder="Describe the image or generate with AI..."
                    className="flex-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800 text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all resize-none h-24"
                  />
                  <div className="flex flex-col gap-2">
                    <button onClick={generateAlt} disabled={isGenerating || !!batch || !image.file} title={`Generate with AI (${modKey}G)`} aria-keyshortcuts={isMac ? 'Meta+G' : 'Control+G'} className="btn-premium flex-1 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-500/20 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 px-4">
                      {isGenerating ? <RotateCcw className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Zap className="w-4 h-4" aria-hidden="true" />}
                      Generate with AI
                    </button>
                    <button onClick={saveAlt} disabled={!altDraft.trim() || isGenerating} title={`Write this alt text and go to the next image (${modKey}Enter)`} aria-keyshortcuts={isMac ? 'Meta+Enter' : 'Control+Enter'} className="btn-premium flex-1 bg-indigo-600 dark:bg-indigo-500 text-white hover:bg-indigo-700 dark:hover:bg-indigo-400 px-4">
                      <Save className="w-4 h-4" aria-hidden="true" /> Update & Next
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <button onClick={backImage} disabled={currentIndex === 0} title={`Previous image (${altKey}↑)`} aria-keyshortcuts="Alt+ArrowUp" className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                  <SkipBack className="w-4 h-4" aria-hidden="true" /> Back
                </button>
                <button onClick={markDecorative} disabled={isGenerating} aria-label="Mark Decorative" title="Set an empty alt so screen readers skip this image" className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                  <EyeOff className="w-4 h-4" aria-hidden="true" /> Mark Decorative
                </button>
                <button onClick={goNext} disabled={currentIndex === images.length - 1} title={`Next image (${altKey}↓)`} aria-keyshortcuts="Alt+ArrowDown" className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                  Skip Image <SkipForward className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <details className="mt-3 text-xs text-slate-600 dark:text-slate-300">
                <summary className="cursor-pointer select-none font-bold text-slate-500 dark:text-slate-400">What the AI sees besides the image</summary>
                {altPrefs.useContext && imageContext ? (
                  <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1">
                    {([
                      ['Page title', imageContext.pageTitle],
                      ['Heading', imageContext.heading],
                      ['Caption', imageContext.caption],
                      ['Link to', imageContext.linkHref],
                      ['Link text', imageContext.linkText],
                      ['Nearby text', imageContext.nearbyText],
                    ] as const).filter(([, v]) => v).map(([k, v]) => (
                      <React.Fragment key={k}>
                        <dt className="font-bold text-slate-500">{k}</dt>
                        <dd className="break-words line-clamp-3">{v}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-2">Only the image and your style settings. Page context is turned off in Settings.</p>
                )}
              </details>
              <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                <kbd className="font-sans">{modKey}Enter</kbd> Update &amp; Next · <kbd className="font-sans">{modKey}G</kbd> Generate · <kbd className="font-sans">{altKey}↑</kbd> <kbd className="font-sans">{altKey}↓</kbd> Previous/Next · <kbd className="font-sans">{modKey}S</kbd> Save · <kbd className="font-sans">{modKey}Z</kbd> Undo
              </p>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-slate-500">{isLoaded ? 'No images to process.' : 'Loading…'}</div>
        )}
      </aside>
    </div>
  );
});

export default Editor;
