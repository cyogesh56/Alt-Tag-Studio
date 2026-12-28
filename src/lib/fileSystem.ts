import { get, set } from 'idb-keyval';

export * from './pages';

export const saveProjectHandle = async (handle: any) => {
  await set('projectDirHandle', handle);
};

export const getProjectHandle = async (): Promise<any | null> => {
  return await get('projectDirHandle');
};

/**
 * A stable id for a project folder, so saved statuses and alt-text memory
 * from one project never show up in another project.
 */
export const getProjectId = async (handle: any): Promise<string> => {
  const known: { id: string; handle: any }[] = (await get('projectIds')) || [];
  for (const entry of known) {
    try {
      if (await entry.handle.isSameEntry(handle)) return entry.id;
    } catch {
      // Stale handle: skip it.
    }
  }
  const id = crypto.randomUUID();
  await set('projectIds', [...known, { id, handle }]);
  return id;
};

export interface RecentProject {
  id: string;
  name: string;
  handle: any;
  openedAt: number;
}

export const getRecentProjects = async (): Promise<RecentProject[]> => (await get('recentProjects')) || [];

export const rememberProject = async (id: string, handle: any): Promise<RecentProject[]> => {
  const others = (await getRecentProjects()).filter((r) => r.id !== id);
  const next = [{ id, name: handle.name, handle, openedAt: Date.now() }, ...others].slice(0, 6);
  await set('recentProjects', next);
  return next;
};

export const verifyPermission = async (fileHandle: any, readWrite: boolean = false) => {
  const options = { mode: readWrite ? 'readwrite' : 'read' };
  if ((await fileHandle.queryPermission(options)) === 'granted') {
    return true;
  }
  try {
    if ((await fileHandle.requestPermission(options)) === 'granted') {
      return true;
    }
  } catch (e) {
    return false;
  }
  return false;
};
