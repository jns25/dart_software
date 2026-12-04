import { buildApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
const app = await buildApp({ config });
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
