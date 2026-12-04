import { join, resolve } from 'node:path';
import { buildApp } from './app';
import { defaultDataDir, loadConfig } from './config';

const config = loadConfig();
// `pnpm build` puts the web app in apps/web/dist; the server delivers it so one port is enough.
const webDir = process.env.WP_WEB_DIR ?? resolve(import.meta.dirname, '../../web/dist');
const soundsDir = join(defaultDataDir(), 'sounds');
const app = await buildApp({ config, webDir, soundsDir });
const port = await app.listen();
app.fastify.log.info(
  `Willy Pally läuft auf http://${config.host}:${port} (Quelle: ${config.source})`,
);

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  app.fastify.log.info(`${signal} empfangen, fahre herunter`);
  await app.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
