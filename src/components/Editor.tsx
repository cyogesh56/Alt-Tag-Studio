import React, { useState, useEffect, useImperativeHandle, forwardRef, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCheck, CircleCheck, Copy, GalleryHorizontal, LayoutGrid, MoreHorizontal, Redo2, RotateCcw, Sparkles, Square, Undo2 } from 'lucide-react';
import { resolveImagePath } from '../lib/fileSystem';
import { formatOf } from '../lib/formats';
import { parseImages, writeAltText, ImageRef, getImageContext, ImageContext } from '../lib/images';
import { AIProviderId, AltTextPrefs, PROVIDER_ORDER, PreparedImage, QuotaError, buildPrompt, generateAltText, prepareImage } from '../lib/ai';
import { auditContent, ImageAudit } from '../lib/audit';
import { imageStatus } from '../lib/status';
import { PROVIDERS } from '../lib/providers';
import { isMac } from '../lib/platform';
import { useEvent } from '../lib/useEvent';
import { readJson, writeJson } from '../lib/storage';
import { Button, IconButton, Segmented } from '../ui/controls';
import { Menu, useFeedback } from '../ui/overlays';
import { ProgressRing } from '../ui/status';
import { CodePanel } from './CodePanel';
import { Composer } from './Composer';
import { Filmstrip } from './Filmstrip';
import { ImageGrid } from './ImageGrid';
import { Stage } from './Stage';

export type FileStatus = 'completed' | 'pending';

const MEMORY_SEP = '::';
const draftKey = (index: number, img: ImageRef) => `${index}|${img.originalSrc ?? ''}`;

interface EditorProps {
  filePath: string;
  fileHandle: any;
  projectDirHandle: any;
  projectId: string;
  apiKeys: Record<string, string>;
  aiProvider: string;
  isAutoSaveEnabled: boolean;
  autoSwitchEnabled: boolean;
  altTextMemory: Record<string, string>;
  setAltTextMemory: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  completedFiles: Record<string, FileStatus>;
  setCompletedFiles: React.Dispatch<React.SetStateAction<Record<string, FileStatus>>>;
  onUnsavedChange?: (path: string, isUnsaved: boolean) => void;
  /** Shown in the workspace (others stay loaded in the background). */
  isVisible: boolean;
  /** Only the visible editor responds to keyboard shortcuts, and only when nothing covers it. */
  isActive: boolean;
  /** Where the code view is drawn. */
  codeSlot: HTMLElement | null;
  /** Reports the page's images whenever they change. */
  onAudit: (path: string, audit: ImageAudit) => void;
  onConnect: () => void;
  /** Called when every image here is handled. Returns a way to continue, if there is one. */
  nextPage: () => { name: string; open: () => void } | null;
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
  undo: () => void;
  redo: () => void;
  /** Write alt text for one image without moving to it (used by the report). */
  applyAltAt: (index: number, alt: string) => void;
  /** Ask the AI about one image and return the text without writing it. */
  suggestAt: (index: number) => Promise<string | null>;
  /** Pick up a change another program made, unless there are unsaved edits here. */
  reload: () => Promise<void>;
}

interface ImageState {
  file: File | null;
  url: string;
  error: string;
  memoryKey: string | null;
}

const EMPTY_IMAGE: ImageState = { file: null, url: '', error: '', memoryKey: null };

export const Editor = forwardRef<EditorRef, EditorProps>(({
  filePath, fileHandle, projectDirHandle, projectId, apiKeys, aiProvider: defaultAiProvider,
  isAutoSaveEnabled, autoSwitchEnabled, altTextMemory, setAltTextMemory, completedFiles, setCompletedFiles, onUnsavedChange, isVisible, isActive,
  codeSlot, onAudit, onConnect, nextPage, providerModels, altPrefs, jumpRequest,
}, ref) => {
  const { toast: showToast, ask } = useFeedback();
  const format = formatOf(fileHandle.name);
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

  const [view, setView] = useState<'focus' | 'grid'>(() => readJson('workspaceView', 'focus'));
  const [flash, setFlash] = useState<{ index: number; nonce: number } | null>(null);

  // Bumped whenever the shown image changes, so late results for an old image are dropped.
  const imageTokenRef = useRef(0);

  // The latest content, readable immediately after an edit (state updates arrive a moment later).
  const liveRef = useRef(content);
  const images = useMemo(() => (isLoaded ? parseImages(content, format) : []), [content, format, isLoaded]);
  const currentImg: ImageRef | undefined = images[currentIndex];
  const isDirty = isLoaded && content !== savedContent;
  const imageContext = useMemo(
    () => (currentImg ? getImageContext(content, currentImg, format) : undefined),
    [content, currentImg, format],
  );

  // ---- Loading -------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const file = await fileHandle.getFile();
      const text = await file.text();
      if (cancelled) return;
      diskModifiedRef.current = file.lastModified;
      liveRef.current = text;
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
        setImage({ ...EMPTY_IMAGE, error: currentImg.srcExpr ? `Your code chooses this image (${currentImg.srcExpr}), so there is no single file to show.` : 'This image tag has no src.' });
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

  // ---- AI generation -------------------------------------------------------
  const configuredProviders = useMemo(() => PROVIDER_ORDER.filter((id) => apiKeys[id]?.trim()), [apiKeys]);

  useEffect(() => {
    if (configuredProviders.length > 0 && !configuredProviders.includes(localProvider as AIProviderId)) setLocalProvider(configuredProviders[0]);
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
    showToast('Connect an AI provider to generate alt text.', 'info', { label: 'Connect', run: onConnect });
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
        setIsAiDraft(true);
      }
    } catch (e: any) {
      if (isCurrent()) showToast(e?.message || 'Failed to connect to the AI provider.', 'error');
    } finally {
      if (isCurrent()) setIsGenerating(false);
    }
  };

  /** AI text for any image on the page, with errors shown as a notification. */
  const suggestAt = async (index: number): Promise<{ text: string; memoryKey: string | null } | null> => {
    const img = parseImages(liveRef.current, format)[index];
    if (!img?.originalSrc || !ensureProviderKey()) return null;
    try {
      const resolved = await resolveImagePath(projectDirHandle, filePath, img.originalSrc);
      if (resolved.status !== 'found') {
        showToast('This image is online or missing, so the AI cannot see it.', 'info');
        return null;
      }
      const prepared = await prepareImage(resolved.file);
      const text = await runGeneration(prepared, getImageContext(liveRef.current, img, format), () => true);
      return text === null ? null : { text, memoryKey: resolved.key ? `${projectId}${MEMORY_SEP}${resolved.key}` : null };
    } catch (e: any) {
      showToast(e?.message || 'Failed to connect to the AI provider.', 'error');
      return null;
    }
  };

  const draftOne = async (index: number) => {
    const result = await suggestAt(index);
    const img = parseImages(liveRef.current, format)[index];
    if (!result || !img) return;
    setDrafts((d) => ({ ...d, [draftKey(index, img)]: result }));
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
          const text = await runGeneration(prepared, getImageContext(snapshot, img, format), () => !batchStopRef.current);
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
    const parts = [`${made + fromMemory} draft${made + fromMemory === 1 ? '' : 's'} ready to review`];
    if (fromMemory) parts.push(`${fromMemory} from memory`);
    if (skipped) parts.push(`${skipped} skipped (image online or not found)`);
    if (done < targets.length) parts.push(`${targets.length - done} not started`);
    const count = made + fromMemory;
    showToast(`${parts.join(' · ')}.`, count > 0 ? 'success' : 'info', count > 0 && view !== 'grid' ? { label: 'See all', run: () => changeView('grid') } : undefined);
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
    showToast(`Added ${readyDrafts.length} alt text${readyDrafts.length === 1 ? '' : 's'}.`, 'success', { label: 'Undo', run: undo });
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
            const choice = await ask({
              title: `Overwrite ${fileHandle.name}?`,
              body: 'Another program changed this file after you opened it here. Overwriting replaces those changes.',
              choices: [{ id: 'overwrite', label: 'Overwrite', danger: true }],
            });
            if (choice !== 'overwrite') return false;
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
    [isLoaded, content, savedContent, fileHandle, showToast, ask],
  );

  const reload = async () => {
    const file = await fileHandle.getFile();
    const text = await file.text();
    if (!isLoaded || text === savedContent || liveRef.current !== savedContent) return;
    diskModifiedRef.current = file.lastModified;
    historyRef.current.undo.push({ content: savedContent, index: currentIndex });
    historyRef.current.redo = [];
    setHistoryVersion((v) => v + 1);
    liveRef.current = text;
    setContent(text);
    setSavedContent(text);
  };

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

  const saveCopy = async () => {
    try {
      const dot = fileHandle.name.lastIndexOf('.');
      const base = dot > 0 ? fileHandle.name.slice(0, dot) : fileHandle.name;
      const ext = dot > 0 ? fileHandle.name.slice(dot) : '';
      const blob = new Blob([content], { type: format === 'html' ? 'text/html' : 'text/plain' });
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
  };
  const restoreOriginal = () => {
    if (content === openedContent) {
      showToast('No changes since this file was opened.', 'info');
      return;
    }
    commitContent(openedContent);
    showToast('Back to the version you opened. Save to update the file.', 'info', { label: 'Undo', run: undo });
  };

  // ---- Edit history --------------------------------------------------------
  const commitContent = (next: string) => {
    if (next === liveRef.current) return;
    const h = historyRef.current;
    h.undo.push({ content: liveRef.current, index: currentIndex });
    if (h.undo.length > 200) h.undo.shift();
    h.redo = [];
    setHistoryVersion((v) => v + 1);
    liveRef.current = next;
    setContent(next);
  };

  const undo = useEvent(() => {
    const h = historyRef.current;
    const prev = h.undo.pop();
    if (!prev) return;
    h.redo.push({ content: liveRef.current, index: currentIndex });
    setHistoryVersion((v) => v + 1);
    liveRef.current = prev.content;
    setContent(prev.content);
    setCurrentIndex(prev.index);
  });

  const redo = useEvent(() => {
    const h = historyRef.current;
    const next = h.redo.pop();
    if (!next) return;
    h.undo.push({ content: liveRef.current, index: currentIndex });
    setHistoryVersion((v) => v + 1);
    liveRef.current = next.content;
    setContent(next.content);
    setCurrentIndex(next.index);
  });

  const canUndo = historyVersion >= 0 && historyRef.current.undo.length > 0;
  const canRedo = historyVersion >= 0 && historyRef.current.redo.length > 0;

  // ---- Alt text actions ----------------------------------------------------
  const goNext = () => {
    if (currentIndex < images.length - 1) setCurrentIndex(currentIndex + 1);
  };
  const backImage = () => {
    if (currentIndex > 0) setCurrentIndex(currentIndex - 1);
  };

  const applyAltAt = (index: number, alt: string) => {
    const img = parseImages(liveRef.current, format)[index];
    if (!img) return;
    const key = draftKey(index, img);
    const src = img.originalSrc;
    commitContent(writeAltText(liveRef.current, img, alt));
    setFlash({ index, nonce: Date.now() });
    setDrafts((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
    if (alt && src) {
      resolveImagePath(projectDirHandle, filePath, src).then((r) => {
        if (r.key) setAltTextMemory((prev) => ({ ...prev, [`${projectId}${MEMORY_SEP}${r.key}`]: alt }));
      });
    }
  };

  /** After saving, move to the next image that still needs work, then to the next page. */
  const advance = () => {
    const now = parseImages(liveRef.current, format);
    const open = (i: number) => now[i].alt === null;
    for (let step = 1; step < now.length; step++) {
      const i = (currentIndex + step) % now.length;
      if (open(i)) {
        setCurrentIndex(i);
        return;
      }
    }
    if (currentIndex < now.length - 1) {
      setCurrentIndex(currentIndex + 1);
      return;
    }
    const next = nextPage();
    showToast('Every image on this page has alt text.', 'success', next ? { label: `Open ${next.name}`, run: next.open } : undefined);
  };

  const saveAlt = () => {
    const alt = altDraft.trim();
    if (!alt) {
      showToast('Write the alt text first, or mark the image as decorative.', 'info');
      return;
    }
    applyAltAt(currentIndex, alt);
    advance();
  };

  const markDecorative = () => {
    if (currentImg?.altExpr) {
      showToast('Your code provides this alt text. To replace it, write new text and save.', 'info');
      return;
    }
    applyAltAt(currentIndex, '');
    advance();
  };

  useImperativeHandle(ref, () => ({
    saveFile: () => saveFile(false),
    getContent: () => (isLoaded ? content : undefined),
    saveCopy,
    restoreOriginal,
    undo,
    redo,
    applyAltAt,
    suggestAt: async (index) => (await suggestAt(index))?.text ?? null,
    reload,
  }));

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
    } else if (key === 'enter' && view === 'focus') {
      e.preventDefault();
      if (!isGenerating) saveAlt();
    } else if (key === 'g' && view === 'focus') {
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

  // ---- Rendering -----------------------------------------------------------
  const statuses = useMemo(() => images.map((img, i) => imageStatus(img, !!drafts[draftKey(i, img)])), [images, drafts]);
  const audit = useMemo(() => (isLoaded ? auditContent(content, format, images) : null), [isLoaded, content, format, images]);
  useEffect(() => {
    if (audit) onAudit(filePath, audit);
  }, [audit, filePath, onAudit]);

  const changeView = (v: 'focus' | 'grid') => {
    setView(v);
    writeJson('workspaceView', v);
  };
  const select = useEvent((i: number) => setCurrentIndex(i));
  const openFromGrid = useEvent((i: number) => {
    setCurrentIndex(i);
    changeView('focus');
  });
  const saveFromGrid = useEvent((i: number, alt: string) => applyAltAt(i, alt));
  const draftFromGrid = useEvent((i: number) => draftOne(i));

  const status = completedFiles[statusKey];
  const setStatus = (val: string) =>
    setCompletedFiles((prev) => {
      const next = { ...prev };
      if (val === 'completed' || val === 'pending') next[statusKey] = val;
      else delete next[statusKey];
      return next;
    });
  const withAlt = images.length - missing.length;

  if (!isVisible) return null;

  return (
    <div className="@container flex h-full min-w-0 flex-col">
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <ProgressRing value={images.length ? withAlt / images.length : 0} size={20} />
          <h1 className="truncate text-base font-semibold" title={filePath}>{fileHandle.name}</h1>
          <p role="status" className="whitespace-nowrap text-xs text-muted">
            {batch
              ? `Drafting ${Math.min(batch.done + 1, batch.total)} of ${batch.total}`
              : images.length > 0 && `${withAlt} of ${images.length} have alt text`}
          </p>
          {status && <span className="whitespace-nowrap rounded-full bg-sunken px-2 py-1 text-xs">{status === 'completed' ? 'Completed' : 'Pending'}</span>}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {batch ? (
            <Button onClick={() => { batchStopRef.current = true; }}><Square size={16} aria-hidden="true" /> Stop</Button>
          ) : (
            <>
              {missingWithoutDraft.length > 0 && configuredProviders.length > 0 && (
                <Button variant="soft" onClick={draftAllMissing} disabled={isGenerating}><Sparkles size={16} aria-hidden="true" /> Draft all {missingWithoutDraft.length}</Button>
              )}
              {readyDrafts.length > 0 && (
                <Button variant="soft" onClick={applyAllDrafts}><CheckCheck size={16} aria-hidden="true" /> Accept {readyDrafts.length} draft{readyDrafts.length === 1 ? '' : 's'}</Button>
              )}
            </>
          )}
          <div className="flex">
            <IconButton label="Undo" keys="mod+z" onClick={undo} disabled={!canUndo}><Undo2 size={16} aria-hidden="true" /></IconButton>
            <IconButton label="Redo" keys="mod+shift+z" onClick={redo} disabled={!canRedo}><Redo2 size={16} aria-hidden="true" /></IconButton>
          </div>
          <Segmented
            label="View"
            value={view}
            onChange={changeView}
            options={[
              { value: 'focus', label: 'Single', icon: <GalleryHorizontal size={16} aria-hidden="true" /> },
              { value: 'grid', label: 'Grid', icon: <LayoutGrid size={16} aria-hidden="true" /> },
            ]}
          />
          <Menu
            trigger={<IconButton label="Page options"><MoreHorizontal size={16} aria-hidden="true" /></IconButton>}
            items={[
              { type: 'radio', label: 'Mark page as', value: status ?? 'in-progress', onChange: setStatus, options: [{ value: 'in-progress', label: 'In progress' }, { value: 'pending', label: 'Pending' }, { value: 'completed', label: 'Completed' }] },
              { type: 'separator' },
              { label: 'Save a copy', icon: <Copy size={16} aria-hidden="true" />, onSelect: saveCopy },
              { label: 'Restore opened version', icon: <RotateCcw size={16} aria-hidden="true" />, onSelect: restoreOriginal, disabled: content === openedContent },
            ]}
          />
        </div>
      </header>
      <div aria-hidden="true" className="h-0.5 shrink-0 overflow-hidden">
        {batch && <div className="h-full origin-left bg-accent transition-transform duration-300 ease-out" style={{ transform: `scaleX(${Math.max(0.04, batch.done / batch.total)})` }} />}
      </div>

      {images.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
          {isLoaded && <CircleCheck size={32} className="text-ok" aria-hidden="true" />}
          <p className="text-base font-medium">{isLoaded ? 'No images on this page' : 'Loading…'}</p>
          {isLoaded && <p className="text-sm text-muted">There is nothing to describe here.</p>}
        </div>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={view}
            initial={{ opacity: 0, scale: view === 'grid' ? 1.02 : 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
            className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-4 pt-2"
          >
            {view === 'grid' ? (
              <ImageGrid
                images={images} statuses={statuses} root={projectDirHandle} projectId={projectId} pagePath={filePath}
                textOf={(i) => images[i].alt ?? drafts[draftKey(i, images[i])]?.text ?? ''}
                canGenerate={configuredProviders.length > 0 && !batch}
                onOpen={openFromGrid} onSave={saveFromGrid} onGenerate={draftFromGrid}
              />
            ) : (
              <>
                <Stage
                  url={image.url} error={image.error} src={currentImg?.originalSrc ?? null} alt={currentImg?.alt ?? ''} index={currentIndex} total={images.length}
                  isGenerating={isGenerating} onPrev={backImage} onNext={goNext}
                />
                <Filmstrip images={images} statuses={statuses} currentIndex={currentIndex} onSelect={select} root={projectDirHandle} projectId={projectId} pagePath={filePath} />
                <Composer
                  id={`alt-${filePath}`}
                  draft={altDraft}
                  onDraft={(v) => { setAltDraft(v); setIsLoadedFromMemory(false); setIsAiDraft(false); }}
                  src={currentImg?.originalSrc ?? null}
                  origin={isAiDraft ? 'ai' : isLoadedFromMemory ? 'memory' : null}
                  isDecorative={currentImg?.alt === ''}
                  isGenerating={isGenerating}
                  canGenerate={!!image.file && configuredProviders.length > 0}
                  isBatchRunning={!!batch}
                  providers={configuredProviders}
                  provider={localProvider}
                  onProvider={setLocalProvider}
                  prefs={altPrefs}
                  context={imageContext}
                  onGenerate={generateAlt}
                  onSave={saveAlt}
                  onDecorative={markDecorative}
                  onConnect={onConnect}
                />
              </>
            )}
          </motion.div>
        </AnimatePresence>
      )}
      {codeSlot && createPortal(
        <CodePanel fileName={fileHandle.name} content={content} format={format} images={images} statuses={statuses} currentIndex={currentIndex} flash={flash} onSelect={select} />,
        codeSlot,
      )}
    </div>
  );
});
Editor.displayName = 'Editor';
