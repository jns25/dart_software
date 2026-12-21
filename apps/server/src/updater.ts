import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Self-update from GitHub releases (checked at start, installed only after a click).
 *
 * The only thing the program fetches besides the throw source: the latest release of one fixed
 * repository. An update is a zip that holds the same `WillyPally` folder `pnpm package` builds.
 * It is downloaded, checked against a SHA-256 file from the same release, unpacked next to the
 * program and then swapped in by `Willy Pally starten.bat` after this process exits with
 * {@link RESTART_EXIT_CODE}. A running node.exe cannot replace its own files on Windows.
 */

/** Exit code that tells the start script "unpack the staged update and start again". */
export const RESTART_EXIT_CODE = 75;

export type UpdatePhase = 'idle' | 'downloading' | 'unpacking' | 'restarting' | 'error';

export interface UpdateView {
  /** The program version that is running. */
  current: string;
  /** Newest published version; null while unknown or when nothing was published yet. */
  latest: string | null;
  available: boolean;
  /** Release notes of the newest version (Markdown text from GitHub). */
  notes: string;
  /** True when this install can replace itself (the packaged program, not a dev checkout). */
  canInstall: boolean;
  checkedAt: string | null;
  checkError: string | null;
  phase: UpdatePhase;
  /** Download progress 0..1 while `phase` is `downloading`. */
  progress: number;
  /** Why the last install failed. */
  installError: string | null;
}

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
  digest?: string | null;
}

interface ReleaseJson {
  tag_name?: string;
  body?: string | null;
  assets?: ReleaseAsset[];
}

interface Candidate {
  version: string;
  notes: string;
  zipName: string;
  zipUrl: string;
  size: number;
  shaUrl: string | null;
  digest: string | null;
}

export interface UpdaterOptions {
  current: string;
  /** `owner/name` of the GitHub repository that publishes the releases. */
  repo: string;
  /** Folder of the packaged program (holds `app/`, `node/`, the start script); undefined in development. */
  installDir?: string;
  fetchImpl?: typeof fetch;
  /** Unpacks a zip into a folder. */
  extract?: (zip: string, into: string) => Promise<void>;
  /** Called once everything is staged; the host stops the server with {@link RESTART_EXIT_CODE}. */
  requestRestart?: () => void;
  now?: () => Date;
  /** Checks closer together than this return the earlier result. */
  minCheckGapMs?: number;
}

/** `1.2.3` or `v1.2.3` → numbers, or null for anything else. */
export function parseVersion(text: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(text.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** Positive when `a` is newer than `b`; 0 when equal or not comparable. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (x[i]! !== y[i]!) return x[i]! - y[i]!;
  }
  return 0;
}

/** Windows ships `tar.exe` (bsdtar), which reads zip files. */
export function extractWithTar(zip: string, into: string): Promise<void> {
  mkdirSync(into, { recursive: true });
  const tar =
    process.platform === 'win32'
      ? join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe')
      : 'tar';
  return new Promise((resolve, reject) => {
    const child = spawn(tar, ['-xf', zip, '-C', into], { stdio: 'ignore', windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`Entpacken fehlgeschlagen (Code ${code})`)),
    );
  });
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class Updater {
  private latest: Candidate | null = null;
  private checkedAt: Date | null = null;
  private checkError: string | null = null;
  private phase: UpdatePhase = 'idle';
  private progress = 0;
  private installError: string | null = null;
  private running: Promise<UpdateView> | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly extract: (zip: string, into: string) => Promise<void>;
  private readonly now: () => Date;

  constructor(private readonly options: UpdaterOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.extract = options.extract ?? extractWithTar;
    this.now = options.now ?? (() => new Date());
  }

  view(): UpdateView {
    const latest = this.latest;
    return {
      current: this.options.current,
      latest: latest?.version ?? null,
      available: latest !== null && compareVersions(latest.version, this.options.current) > 0,
      notes: latest?.notes ?? '',
      canInstall: this.options.installDir !== undefined,
      checkedAt: this.checkedAt?.toISOString() ?? null,
      checkError: this.checkError,
      phase: this.phase,
      progress: this.progress,
      installError: this.installError,
    };
  }

  /** Asks GitHub for the newest release. Never throws: problems end up in `checkError`. */
  check(force = false): Promise<UpdateView> {
    if (this.running) return this.running;
    const gap = this.options.minCheckGapMs ?? 60_000;
    if (!force && this.checkedAt && this.now().getTime() - this.checkedAt.getTime() < gap) {
      return Promise.resolve(this.view());
    }
    this.running = this.doCheck().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async doCheck(): Promise<UpdateView> {
    try {
      const response = await this.fetchImpl(
        `https://api.github.com/repos/${this.options.repo}/releases/latest`,
        {
          headers: { accept: 'application/vnd.github+json', 'user-agent': 'WillyPally-Updater' },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (response.status === 404) {
        // No release published yet: nothing to update to, and nothing wrong either.
        this.latest = null;
        this.checkError = null;
      } else if (!response.ok) {
        this.checkError =
          response.status === 403 || response.status === 429
            ? 'GitHub hat zu viele Anfragen erhalten. Später noch einmal versuchen.'
            : `GitHub antwortet mit Status ${response.status}.`;
      } else {
        const found = this.pick((await response.json()) as ReleaseJson);
        this.latest = found.candidate;
        this.checkError = found.problem;
      }
    } catch (error) {
      this.checkError = `Keine Verbindung zu GitHub (${message(error)}).`;
    }
    this.checkedAt = this.now();
    return this.view();
  }

  private pick(release: ReleaseJson): { candidate: Candidate | null; problem: string | null } {
    const version = (release.tag_name ?? '').replace(/^v/, '');
    if (!parseVersion(version)) {
      return { candidate: null, problem: `Unbekannte Versionsnummer „${release.tag_name}“.` };
    }
    const assets = release.assets ?? [];
    const zip = assets.find((asset) => /^WillyPally-.+-win-x64\.zip$/.test(asset.name));
    if (!zip) {
      return { candidate: null, problem: `Version ${version} enthält kein Windows-Paket.` };
    }
    const sha = assets.find((asset) => asset.name === `${zip.name}.sha256`);
    const digest = /^sha256:([0-9a-f]{64})$/i.exec(zip.digest ?? '')?.[1] ?? null;
    if (!sha && !digest) {
      return { candidate: null, problem: `Version ${version} hat keine Prüfsumme.` };
    }
    return {
      problem: null,
      candidate: {
        version,
        notes: (release.body ?? '').slice(0, 8000),
        zipName: zip.name,
        zipUrl: zip.browser_download_url,
        size: zip.size ?? 0,
        shaUrl: sha?.browser_download_url ?? null,
        digest,
      },
    };
  }

  /** True while an install is in progress, so a second click does nothing. */
  get busy(): boolean {
    return (
      this.phase === 'downloading' || this.phase === 'unpacking' || this.phase === 'restarting'
    );
  }

  /**
   * Downloads, verifies and stages the newest version, then asks the host to restart. Resolves with
   * the view right after the start; progress is read from {@link view}.
   */
  start(): UpdateView {
    const reason = this.refuse();
    if (reason) throw new Error(reason);
    this.phase = 'downloading';
    this.progress = 0;
    this.installError = null;
    void this.install(this.latest!).catch((error) => {
      this.phase = 'error';
      this.installError = message(error);
    });
    return this.view();
  }

  /** Why an install cannot start now, or null. */
  refuse(): string | null {
    if (this.busy) return 'Das Update läuft schon.';
    if (!this.options.installDir) {
      return 'Aktualisieren geht nur im Programmpaket, nicht in der Entwicklungsumgebung.';
    }
    if (!this.view().available || !this.latest) return 'Es gibt kein neueres Update.';
    return null;
  }

  private async install(candidate: Candidate): Promise<void> {
    const dir = join(this.options.installDir!, 'update');
    const zip = join(dir, candidate.zipName);
    const staging = join(dir, 'staging');
    // The download URL comes out of the release JSON: only accept this repository's own files.
    const prefix = `https://github.com/${this.options.repo}/releases/download/`;
    if (!candidate.zipUrl.startsWith(prefix)) {
      throw new Error('Der Download-Link gehört nicht zum Projekt und wird nicht verwendet.');
    }
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });

    const expected = await this.expectedHash(candidate);
    const actual = await this.download(candidate, zip);
    if (actual !== expected) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error('Die Prüfsumme stimmt nicht. Das Update wurde verworfen.');
    }

    this.phase = 'unpacking';
    await this.extract(zip, staging);
    const root = join(staging, 'WillyPally');
    for (const file of ['app/server.mjs', 'app/package.json', 'node/node.exe']) {
      if (!existsSync(join(root, file))) {
        rmSync(dir, { recursive: true, force: true });
        throw new Error(`Das Paket ist unvollständig (${file} fehlt).`);
      }
    }
    const staged = (
      JSON.parse(readFileSync(join(root, 'app/package.json'), 'utf8')) as { version?: string }
    ).version;
    if (staged !== candidate.version) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error(
        `Das Paket trägt die Version ${staged ?? '?'}, erwartet ${candidate.version}.`,
      );
    }
    rmSync(zip, { force: true });

    this.phase = 'restarting';
    this.options.requestRestart?.();
  }

  private async expectedHash(candidate: Candidate): Promise<string> {
    if (candidate.shaUrl) {
      const response = await this.fetchImpl(candidate.shaUrl, {
        headers: { 'user-agent': 'WillyPally-Updater' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`Prüfsumme nicht ladbar (Status ${response.status}).`);
      const hash = /\b([0-9a-f]{64})\b/i.exec(await response.text())?.[1];
      if (!hash) throw new Error('Die Prüfsummen-Datei ist ungültig.');
      return hash.toLowerCase();
    }
    return candidate.digest!.toLowerCase();
  }

  private async download(candidate: Candidate, file: string): Promise<string> {
    const response = await this.fetchImpl(candidate.zipUrl, {
      headers: { 'user-agent': 'WillyPally-Updater' },
    });
    if (!response.ok || !response.body) {
      throw new Error(`Download fehlgeschlagen (Status ${response.status}).`);
    }
    const total = Number(response.headers.get('content-length')) || candidate.size;
    const hash = createHash('sha256');
    const out = createWriteStream(file);
    let received = 0;
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk);
        if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
        received += chunk.length;
        this.progress = total > 0 ? Math.min(1, received / total) : 0;
      }
      await new Promise<void>((resolve, reject) => {
        out.once('error', reject);
        out.end(resolve);
      });
    } catch (error) {
      out.destroy();
      throw error;
    }
    this.progress = 1;
    return hash.digest('hex');
  }
}
