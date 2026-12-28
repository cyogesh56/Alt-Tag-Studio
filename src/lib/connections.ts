// The desktop app's bridge to websites, AI apps and services. Missing when running in a plain browser.
import type { AltTextPrefs } from './prompt';

export interface AiAccess {
  enabled: boolean;
  canWrite: boolean;
  folders: string[];
  setup: { command: string; args: string[]; env: Record<string, string> };
}
export interface Service {
  id: string;
  name: string;
  detail: string;
  kind: 'online' | 'local';
  connected: boolean;
}
export interface ServiceTool {
  name: string;
  title: string;
  description: string;
  inputSchema: any;
  readOnly: boolean;
}
export interface NewService {
  name: string;
  url?: string;
  username?: string;
  token?: string;
  command?: string;
  env?: string;
}
export interface SiteVisit {
  pages: { url: string; html: string }[];
  more: number;
  failed: { url: string; reason: string }[];
}

interface ConnectionsBridge {
  checkSite: (address: string, maxPages: number) => Promise<SiteVisit>;
  stopSite: () => Promise<void>;
  siteImage: (url: string, allowPrivate?: boolean) => Promise<{ bytes: Uint8Array; type: string }>;
  onSiteProgress: (cb: (p: { done: number; found: number }) => void) => () => void;
  onFilesChanged: (cb: () => void) => () => void;
  getAccess: () => Promise<AiAccess>;
  setAccess: (change: { enabled?: boolean; canWrite?: boolean }) => Promise<AiAccess>;
  addFolder: () => Promise<AiAccess>;
  removeFolder: (folder: string) => Promise<AiAccess>;
  sharePrefs: (prefs: AltTextPrefs) => Promise<void>;
  listServices: () => Promise<Service[]>;
  /** Resolves to the new id, or null if the user decided not to run the program. */
  addService: (s: NewService) => Promise<string | null>;
  removeService: (id: string) => Promise<void>;
  connectService: (id: string) => Promise<ServiceTool[]>;
  disconnectService: (id: string) => Promise<void>;
  callService: (callId: string, id: string, tool: string, args: unknown) => Promise<any>;
  cancelCall: (callId: string) => Promise<void>;
}

declare global {
  interface Window {
    connections?: ConnectionsBridge;
  }
}

export const hasConnections = () => typeof window !== 'undefined' && !!window.connections;

export const siteImageFile = async (url: string, allowPrivate?: boolean): Promise<File> => {
  const { bytes, type } = await window.connections!.siteImage(url, allowPrivate);
  return new File([new Uint8Array(bytes)], url.split(/[?#]/)[0].split('/').pop() || 'image', { type });
};
