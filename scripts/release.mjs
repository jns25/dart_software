/* global process, console */
// Publishes the packaged program as a GitHub release, which is what the update check looks for.
//
//   pnpm release                      checks, verifies, packages, publishes
//   pnpm release --dry-run            everything except the publishing; shows what would happen
//   pnpm release --notes "Text"       release notes (otherwise taken from the commit messages)
//   pnpm release --notes-file datei   release notes from a file
//   pnpm release --skip-tests         leaves out `pnpm verify` and the E2E tests (not recommended)
//
// Needs the GitHub CLI (`gh`), logged in. The version comes from apps/server/package.json: raise it
// before releasing, and never reuse one: running programs only update to a HIGHER number.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const dryRun = flag('--dry-run');

function fail(text) {
  console.error(`\nAbgebrochen: ${text}`);
  process.exit(1);
}

function capture(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { cwd: root, encoding: 'utf8' });
  return {
    ok: result.status === 0,
    out: (result.stdout ?? '').trim(),
    err: (result.stderr ?? '').trim(),
  };
}

function runStep(label, command, commandArgs) {
  console.log(`\n${label}`);
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: 'inherit', shell: true });
  if (result.status !== 0) fail(`${label} ist fehlgeschlagen.`);
}

const parse = (text) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text)?.slice(1).map(Number);
function newer(a, b) {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

const version = JSON.parse(readFileSync(join(root, 'apps/server/package.json'), 'utf8')).version;
if (!parse(version)) fail(`„${version}“ ist keine Versionsnummer wie 1.2.3.`);
const tag = `v${version}`;
console.log(`Willy Pally ${version} veröffentlichen${dryRun ? ' (Probelauf)' : ''}`);

// -- checks that cost nothing ---------------------------------------------------------------
if (!capture('gh', ['--version']).ok) fail('Die GitHub-CLI „gh“ fehlt oder ist nicht im Pfad.');
if (!capture('gh', ['auth', 'status']).ok) fail('„gh“ ist nicht angemeldet (gh auth login).');
if (capture('git', ['status', '--porcelain']).out) {
  fail(
    'Es gibt nicht committete Änderungen. Erst committen, damit das Paket dem Stand im Repository entspricht.',
  );
}
const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out;
if (branch !== 'main') fail(`Du bist auf „${branch}“. Veröffentlicht wird von „main“.`);
capture('git', ['fetch', 'origin', 'main']);
const head = capture('git', ['rev-parse', 'HEAD']).out;
const remote = capture('git', ['rev-parse', 'origin/main']).out;
if (head !== remote) {
  fail(
    'Der lokale Stand ist nicht auf GitHub (git push). Das Release zeigt sonst auf einen Stand, den es dort nicht gibt.',
  );
}
const existing = capture('gh', ['release', 'view', tag, '--json', 'tagName']);
if (existing.ok)
  fail(`Die Version ${version} ist schon veröffentlicht. Erst die Versionsnummer erhöhen.`);
const latest = capture('gh', ['release', 'view', '--json', 'tagName', '--jq', '.tagName']);
if (latest.ok && latest.out && !newer(tag, latest.out)) {
  fail(
    `Die neueste Version auf GitHub ist ${latest.out}. ${tag} ist nicht höher, also würde kein Programm aktualisieren.`,
  );
}

// -- notes ----------------------------------------------------------------------------------
let notes = option('--notes');
const notesFile = option('--notes-file');
if (notesFile) notes = readFileSync(resolve(notesFile), 'utf8');
if (!notes) {
  const range = latest.ok && latest.out ? [`${latest.out}..HEAD`] : ['-n', '30'];
  const log = capture('git', ['log', ...range, '--no-merges', '--pretty=format:- %s']).out;
  notes = `Änderungen seit ${latest.ok && latest.out ? latest.out : 'dem Anfang'}:\n\n${log}`;
}

// -- build ----------------------------------------------------------------------------------
if (!flag('--skip-tests')) {
  runStep('1/3 Alle Prüfungen (pnpm verify)', 'pnpm', ['verify']);
  runStep('2/3 Oberflächentests (pnpm test:e2e)', 'pnpm', ['test:e2e']);
}
runStep('3/3 Paket bauen (pnpm package)', 'pnpm', ['package']);

const zip = join(root, 'release', `WillyPally-${version}-win-x64.zip`);
const sum = `${zip}.sha256`;
for (const file of [zip, sum]) if (!existsSync(file)) fail(`${file} wurde nicht gebaut.`);

console.log(
  `\nRelease ${tag}\n  Paket:       ${zip}\n  Prüfsumme:   ${sum}\n  Commit:      ${head}`,
);
console.log(`\nRelease-Text:\n${notes}\n`);
if (dryRun) {
  console.log('Probelauf: es wurde nichts veröffentlicht.');
  process.exit(0);
}

const notesPath = join(tmpdir(), `willy-pally-release-${version}.md`);
writeFileSync(notesPath, notes);
const created = spawnSync(
  'gh',
  [
    'release',
    'create',
    tag,
    zip,
    sum,
    '--title',
    `Willy Pally ${version}`,
    '--notes-file',
    notesPath,
    '--target',
    head,
  ],
  { cwd: root, stdio: 'inherit' },
);
if (created.status !== 0) fail('Das Release konnte nicht angelegt werden.');
console.log(
  `\nFertig: ${tag} ist veröffentlicht. Laufende Programme finden es beim nächsten Start.`,
);
