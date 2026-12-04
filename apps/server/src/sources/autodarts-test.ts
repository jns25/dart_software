import { AutodartsCloudSource } from './autodarts-cloud';
import type { AutodartsCredentials, AutodartsOptions } from './autodarts-cloud';

export interface ConnectionTestResult {
  ok: boolean;
  /** Plain-language result for the settings screen. */
  detail: string;
}

/**
 * Tries the login for a moment: logs in, opens the bus and subscribes to the board, then hangs up
 * again. The running game is not touched. Gives up after `timeoutMs`.
 */
export async function testAutodartsConnection(
  credentials: AutodartsCredentials,
  options: Partial<Omit<AutodartsOptions, 'credentials'>> & { timeoutMs?: number } = {},
): Promise<ConnectionTestResult> {
  const { timeoutMs = 15_000, ...rest } = options;
  const source = new AutodartsCloudSource({ ...rest, credentials });
  try {
    return await new Promise<ConnectionTestResult>((resolve) => {
      const timer = setTimeout(
        () =>
          resolve({
            ok: false,
            detail:
              'Keine Antwort von Autodarts. Internetverbindung prüfen und noch einmal testen.',
          }),
        timeoutMs,
      );
      const finish = (result: ConnectionTestResult) => {
        clearTimeout(timer);
        resolve(result);
      };
      source.on('status', () => {
        const status = source.status();
        if (status.connected) {
          finish({
            ok: true,
            detail:
              'Anmeldung erfolgreich, Verbindung zum Board-Kanal steht. Ob die Board-ID stimmt, zeigt sich beim ersten Wurf.',
          });
        } else if (status.detail.includes('Neuer Versuch')) {
          finish({ ok: false, detail: friendly(status.detail) });
        }
      });
      void source.start();
    });
  } finally {
    await source.stop();
  }
}

function friendly(detail: string): string {
  const reason = detail.split('. Neuer Versuch')[0] ?? detail;
  if (/HTTP 40[01]|HTTP 403/.test(reason)) {
    return 'Anmeldung abgelehnt. E-Mail oder Passwort stimmen nicht (Konten mit Zwei-Faktor-Anmeldung gehen nicht).';
  }
  return reason;
}
