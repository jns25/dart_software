/* global process, console */
// Builds the portable Windows program: release/WillyPally-<version>-win-x64.zip
//
//   pnpm package
//
// The folder in the zip needs no installation: it carries its own node.exe, the bundled server,
// the built web app, the migrations and the native SQLite file. Data lives in %APPDATA%\WillyPally.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

if (process.platform !== 'win32') {
  console.error('Das Paket ist für Windows gedacht (win32-x64) und muss auch dort gebaut werden.');
  process.exit(1);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const server = join(root, 'apps/server');
const version = JSON.parse(readFileSync(join(server, 'package.json'), 'utf8')).version;
const name = `WillyPally-${version}-win-x64`;
const releaseDir = join(root, 'release');
const target = join(releaseDir, name, 'WillyPally');
const app = join(target, 'app');

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: true });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} ist fehlgeschlagen`);
}

console.log('1/5 Oberfläche bauen …');
run('pnpm', ['--filter', '@willy-pally/web', 'build']);

console.log('2/5 Server bündeln …');
rmSync(join(releaseDir, name), { recursive: true, force: true });
mkdirSync(app, { recursive: true });
await build({
  entryPoints: [join(server, 'src/main.ts')],
  outfile: join(app, 'server.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // The native database module stays a real file next to the bundle; ws's speed-ups are optional.
  external: ['better-sqlite3', 'bufferutil', 'utf-8-validate'],
  banner: {
    js: "import { createRequire as __wpRequire } from 'node:module'; const require = __wpRequire(import.meta.url);",
  },
  legalComments: 'none',
  logLevel: 'warning',
});

console.log('3/5 Dateien zusammenstellen …');
const sqlite = join(server, 'node_modules/better-sqlite3');
const sqliteTarget = join(app, 'node_modules/better-sqlite3');
const binary = join(sqlite, 'prebuilds/win32-x64.node');
if (!existsSync(binary)) throw new Error(`Native SQLite-Datei fehlt: ${binary}`);
cpSync(join(sqlite, 'lib'), join(sqliteTarget, 'lib'), { recursive: true });
cpSync(join(sqlite, 'package.json'), join(sqliteTarget, 'package.json'));
cpSync(join(sqlite, 'LICENSE'), join(sqliteTarget, 'LICENSE'));
mkdirSync(join(sqliteTarget, 'prebuilds'), { recursive: true });
cpSync(binary, join(sqliteTarget, 'prebuilds/win32-x64.node'));
cpSync(join(root, 'apps/web/dist'), join(app, 'web'), { recursive: true });
cpSync(join(server, 'migrations'), join(app, 'migrations'), { recursive: true });
mkdirSync(join(target, 'node'), { recursive: true });
cpSync(process.execPath, join(target, 'node/node.exe'));
writeFileSync(join(app, 'package.json'), JSON.stringify({ type: 'module', version }, null, 2));

const crlf = (text) => text.replace(/\r?\n/g, '\r\n');
writeFileSync(
  join(target, 'Willy Pally starten.bat'),
  crlf(`@echo off
chcp 65001 >nul
title Willy Pally
set "HERE=%~dp0"
set "WP_HOME=%HERE%"
set "WP_WEB_DIR=%HERE%app\\web"
set "WP_MIGRATIONS_DIR=%HERE%app\\migrations"
if "%WP_PORT%"=="" set "WP_PORT=4410"
set "WP_JUST_UPDATED="

echo Willy Pally
echo.
echo Das Fenster offen lassen, solange gespielt wird. Zum Beenden das Fenster schliessen.
echo Die Oberflaeche oeffnet sich gleich im Browser: http://localhost:%WP_PORT%
echo.
start "" /min cmd /c "timeout /t 3 /nobreak >nul & start "" http://localhost:%WP_PORT%"

:run
"%HERE%node\\node.exe" "%HERE%app\\server.mjs"
set "CODE=%ERRORLEVEL%"
rem Code 75: das Programm hat ein Update bereitgelegt und sich beendet (siehe apps/server/src/updater.ts).
if "%CODE%"=="75" goto update
rem Eine frisch eingespielte Version, die nicht hochgekommen ist: die alte zurueckholen.
if not defined WP_JUST_UPDATED goto ende
if exist "%HERE%update\\healthy" goto ende
goto rollback

:update
echo.
echo Update wird eingespielt ...
timeout /t 2 /nobreak >nul
set "STAGE=%HERE%update\\staging\\WillyPally"
if not exist "%STAGE%\\app\\server.mjs" goto nostage
if not exist "%STAGE%\\node\\node.exe" goto nostage
if exist "%HERE%app.old" rmdir /s /q "%HERE%app.old"
if exist "%HERE%node.old" rmdir /s /q "%HERE%node.old"
move "%HERE%app" "%HERE%app.old" >nul
if errorlevel 1 goto swapfail
move "%HERE%node" "%HERE%node.old" >nul
if errorlevel 1 goto swapfail
move "%STAGE%\\app" "%HERE%app" >nul
if errorlevel 1 goto swapfail
move "%STAGE%\\node" "%HERE%node" >nul
if errorlevel 1 goto swapfail
rmdir /s /q "%HERE%update"
set "WP_JUST_UPDATED=1"
echo Fertig, die neue Version startet.
echo.
goto run

:nostage
echo Das Update war nicht vollstaendig und wird nicht eingespielt. Die bisherige Version startet wieder.
echo.
if exist "%HERE%update" rmdir /s /q "%HERE%update"
set "WP_JUST_UPDATED="
goto run

:swapfail
echo Das Einspielen ist fehlgeschlagen. Die bisherige Version wird wiederhergestellt.
echo.
call :restore
if exist "%HERE%update" rmdir /s /q "%HERE%update"
set "WP_JUST_UPDATED="
goto run

:rollback
echo.
echo Die neue Version ist nicht gestartet. Die bisherige Version wird wiederhergestellt ...
call :restore
if exist "%HERE%update" rmdir /s /q "%HERE%update"
set "WP_JUST_UPDATED="
echo.
goto run

:restore
if not exist "%HERE%app.old" goto restoreNode
if exist "%HERE%app" rmdir /s /q "%HERE%app"
move "%HERE%app.old" "%HERE%app" >nul
:restoreNode
if not exist "%HERE%node.old" goto restoreDone
if exist "%HERE%node" rmdir /s /q "%HERE%node"
move "%HERE%node.old" "%HERE%node" >nul
:restoreDone
exit /b 0

:ende
echo.
echo Willy Pally wurde beendet. Falls das unerwartet war, steht der Grund oben.
pause
`),
);
writeFileSync(
  join(target, 'LIES MICH.txt'),
  crlf(`Willy Pally ${version}

Starten:   Doppelklick auf "Willy Pally starten.bat". Der Browser oeffnet sich von selbst.
Beenden:   Das schwarze Fenster schliessen.

Autodarts einrichten (einmalig):
  Im Browser oben auf "Einstellungen" -> "Wurfquelle": E-Mail, Passwort und Board-ID von Autodarts
  eintragen, "Verbindung testen", dann "Speichern". Die Board-ID steht auf play.autodarts.io unter
  "Boards". Der Board-Manager muss am Board-Rechner laufen.

Deine Daten:
  Alles (Spieler, Spiele, Einstellungen, Sicherungen) liegt in %APPDATA%\\WillyPally
  und bleibt bei einem Update erhalten.

Aktualisieren:
  Beim Start prueft Willy Pally, ob auf GitHub eine neue Version liegt, und zeigt es oben an.
  Unter "Einstellungen" -> "Updates" genuegt ein Klick: laden, pruefen, neu starten.
  Die bisherige Version bleibt im Ordner "app.old" liegen, falls etwas schiefgeht.
  Das Start-Skript selbst (diese .bat) wird dabei nicht ausgetauscht.
  Sicherungen entstehen automatisch einmal am Tag; unter "Einstellungen" -> "Daten" geht es auch von Hand.

Windows fragt beim ersten Start evtl. nach der Firewall: "Abbrechen" reicht, es wird nur localhost genutzt.
`),
);

console.log('4/5 Zip packen …');
const zip = join(releaseDir, `${name}.zip`);
rmSync(zip, { force: true });
// Windows' own bsdtar: a tar from Git Bash would read "D:" as a host name.
const tar = join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe');
const packed = spawnSync(tar, ['-a', '-c', '-f', zip, '-C', join(releaseDir, name), 'WillyPally'], {
  stdio: 'inherit',
});
if (packed.status !== 0) throw new Error('Das Zip konnte nicht gepackt werden');

// The update check compares the download against this file, which is uploaded with the release.
const sum = createHash('sha256').update(readFileSync(zip)).digest('hex');
writeFileSync(`${zip}.sha256`, `${sum}  ${name}.zip\n`);

console.log(`5/5 Fertig: ${zip}`);
console.log(`Pruefsumme: ${sum}`);
