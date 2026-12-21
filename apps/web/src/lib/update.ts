import { create } from 'zustand';

/** What `GET /api/update` returns (see apps/server/src/updater.ts). */
export interface UpdateView {
  current: string;
  latest: string | null;
  available: boolean;
  notes: string;
  canInstall: boolean;
  checkedAt: string | null;
  checkError: string | null;
  phase: 'idle' | 'downloading' | 'unpacking' | 'restarting' | 'error';
  progress: number;
  installError: string | null;
  autoCheck: boolean;
}

interface UpdateStore {
  view: UpdateView | null;
  /** True while a check ran by hand is under way. */
  checking: boolean;
  /** Reads the stored state; with `check` the server asks GitHub first. */
  refresh(check?: boolean): Promise<void>;
  /** Starts the install; resolves with an error text, or null when it began. */
  install(): Promise<string | null>;
}

async function read(url: string, method: 'GET' | 'POST'): Promise<UpdateView | null> {
  try {
    const response = await fetch(url, { method });
    return response.ok ? ((await response.json()) as UpdateView) : null;
  } catch {
    return null;
  }
}

export const useUpdate = create<UpdateStore>((set) => ({
  view: null,
  checking: false,
  async refresh(check = false) {
    if (check) set({ checking: true });
    const view = await read(check ? '/api/update/check' : '/api/update', check ? 'POST' : 'GET');
    set(view ? { view, checking: false } : { checking: false });
  },
  async install() {
    try {
      const response = await fetch('/api/update/install', { method: 'POST' });
      const data = (await response.json()) as UpdateView & { error?: string };
      if (!response.ok) return data.error ?? 'Das Update konnte nicht gestartet werden.';
      set({ view: data });
      return null;
    } catch {
      return 'Keine Verbindung zum Programm.';
    }
  },
}));
