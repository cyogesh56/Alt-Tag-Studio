import React, { useState, useEffect, useImperativeHandle, forwardRef, useMemo, useRef, useCallback } from 'react';
import { Zap, RotateCcw, Save, SkipForward, SkipBack, Info, EyeOff } from 'lucide-react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { tomorrow } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { resolveImagePath, isMarkdownFile } from '../lib/fileSystem';
import { parseImages, writeAltText, ImageRef } from '../lib/images';
import { AIProviderId, PROVIDER_ORDER, QuotaError, generateAltText, prepareImage } from '../lib/ai';
import { ProviderDropdown } from './ProviderDropdown';

export type FileStatus = 'completed' | 'pending';

const PROVIDERS: Record<AIProviderId, { id: AIProviderId; name: string; iconSrc: string }> = {
  gemini: { id: 'gemini', name: 'Google Gemini', iconSrc: './icons/gemini.svg?v=2' },
  openai: { id: 'openai', name: 'OpenAI ChatGPT', iconSrc: './icons/openai.svg?v=2' },
  anthropic: { id: 'anthropic', name: 'Anthropic Claude', iconSrc: './icons/anthropic.svg?v=2' },
};

const MEMORY_SEP = '::';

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
}

export interface EditorRef {
  /** Returns true if the file on disk now matches the editor. */
  saveFile: () => Promise<boolean>;
  saveCopy: () => Promise<void>;
  restoreOriginal: () => void;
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
  isAutoSaveEnabled, autoSwitchEnabled, altTextMemory, setAltTextMemory, completedFiles, setCompletedFiles, onUnsavedChange,
}, ref) => {
  const isMarkdown = isMarkdownFile(fileHandle.name);
  const statusKey = `${projectId}${MEMORY_SEP}${filePath}`;

  const [content, setContent] = useState('');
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

  // Bumped whenever the shown image changes, so late results for an old image are dropped.
  const imageTokenRef = useRef(0);
  const activeTagRef = useRef<HTMLDivElement>(null);

  const images = useMemo(() => (isLoaded ? parseImages(content, isMarkdown) : []), [content, isMarkdown, isLoaded]);
  const currentImg: ImageRef | undefined = images[currentIndex];
  const isDirty = isLoaded && content !== savedContent;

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
      if (currentImg.alt === null) {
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

  const generateAlt = async () => {
    if (!image.file) return;
    const token = imageTokenRef.current;
    const isCurrent = () => token === imageTokenRef.current;

    const start = localProvider as AIProviderId;
    const order = autoSwitchEnabled
      ? [start, ...PROVIDER_ORDER.filter((p) => p !== start && apiKeys[p]?.trim())]
      : [start];

    if (!apiKeys[start]?.trim() && order.length === 1) {
      showToast(`Please provide a ${PROVIDERS[start].name} API key in Settings.`, 'error');
      return;
    }

    setIsGenerating(true);
    try {
      const prepared = await prepareImage(image.file);
      for (let i = 0; i < order.length; i++) {
        const provider = order[i];
        if (!apiKeys[provider]?.trim()) continue;
        if (!isCurrent()) return;
        try {
          const text = await generateAltText(provider, apiKeys[provider], prepared);
          if (!isCurrent()) return; // The user moved to another image; drop this result.
          if (provider !== start) setLocalProvider(provider);
          setAltDraft(text);
          setIsLoadedFromMemory(false);
          return;
        } catch (e) {
          if (!(e instanceof QuotaError)) throw e;
          const next = order.slice(i + 1).find((p) => apiKeys[p]?.trim());
          if (next) {
            showToast(`${PROVIDERS[provider].name} quota exceeded. Switching to ${PROVIDERS[next].name}.`, 'info');
          } else if (autoSwitchEnabled) {
            showToast('All configured AI providers are out of quota.', 'error');
          } else {
            showToast(`${PROVIDERS[provider].name} quota exceeded. Enable Auto-Switch in Settings or change provider.`, 'error');
          }
        }
      }
    } catch (e: any) {
      if (isCurrent()) showToast(e?.message || 'Failed to connect to the AI provider.', 'error');
    } finally {
      if (isCurrent()) setIsGenerating(false);
    }
  };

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
      setContent(openedContent);
      showToast('Restored to the version you opened. Save to write it to disk.', 'info');
    },
  }));

  // ---- Alt text actions ----------------------------------------------------
  const goNext = () => {
    if (currentIndex < images.length - 1) setCurrentIndex(currentIndex + 1);
    else showToast('You have reached the last image.', 'info');
  };

  const applyAlt = (alt: string) => {
    if (!currentImg) return;
    setContent(writeAltText(content, currentImg, alt));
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
    applyAlt(alt);
  };

  const markDecorative = () => applyAlt('');

  const backImage = () => {
    if (currentIndex > 0) setCurrentIndex(currentIndex - 1);
  };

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

              <hr className="border-slate-200 dark:border-slate-800 mb-5" />

              <div className="flex justify-between items-end mb-4">
                <label htmlFor={`alt-${filePath}`} className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  Alt Text <span className="font-normal text-slate-500">(Edit manually or Generate with AI)</span>
                </label>
                <span className={altDraft.length > 125 ? 'text-xs text-amber-500' : 'text-xs text-slate-400'}>{altDraft.length} characters</span>
              </div>

              <div className="flex flex-col gap-3 mb-4">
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
                    }}
                    placeholder="Describe the image or generate with AI..."
                    className="flex-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800 text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all resize-none h-24"
                  />
                  <div className="flex flex-col gap-2">
                    <button onClick={generateAlt} disabled={isGenerating || !image.file} className="btn-premium flex-1 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-500/20 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 px-4">
                      {isGenerating ? <RotateCcw className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Zap className="w-4 h-4" aria-hidden="true" />}
                      Generate with AI
                    </button>
                    <button onClick={saveAlt} disabled={!altDraft.trim() || isGenerating} className="btn-premium flex-1 bg-indigo-600 dark:bg-indigo-500 text-white hover:bg-indigo-700 dark:hover:bg-indigo-400 px-4">
                      <Save className="w-4 h-4" aria-hidden="true" /> Update & Next
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <button onClick={backImage} disabled={currentIndex === 0} className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                  <SkipBack className="w-4 h-4" aria-hidden="true" /> Back
                </button>
                <button onClick={markDecorative} disabled={isGenerating} aria-label="Mark Decorative" title="Set an empty alt so screen readers skip this image" className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                  <EyeOff className="w-4 h-4" aria-hidden="true" /> Mark Decorative
                </button>
                <button onClick={goNext} disabled={currentIndex === images.length - 1} className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                  Skip Image <SkipForward className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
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
