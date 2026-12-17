import express from 'express';
import { assertConfig, config } from './config.js';
import { closeDb, connectDb } from './db.js';
import { log } from './logger.js';
import { manager } from './sessions.js';
import { buildRouter, cors } from './routes.js';

assertConfig();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(cors);
app.use(express.json({ limit: '50kb' }));
app.use('/api', buildRouter());
app.get('/', (req, res) => res.json({ name: `${config.bot.name} backend`, ...manager.health() }));
app.use((req, res) => res.status(404).json({ ok: false, error: 'Not found' }));
app.use((err, req, res, _next) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'Invalid JSON' });
  log.error({ err: err?.message }, 'unhandled route error');
  res.status(500).json({ ok: false, error: 'Server error' });
});

process.on('unhandledRejection', (err) => log.error({ err: err?.message || String(err) }, 'unhandledRejection'));
process.on('uncaughtException', (err) => log.error({ err: err?.message, stack: err?.stack }, 'uncaughtException'));

await connectDb();
const server = app.listen(config.port, () => log.info(`${config.bot.name} backend [${config.serverId}] listening on :${config.port}`));
manager.start().catch((err) => log.error({ err: err.message }, 'session manager failed to start'));

// Heroku sends SIGTERM on restarts/deploys and allows ~30s: save every session first.
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(`${signal} received, saving sessions...`);
  server.close();
  const force = setTimeout(() => process.exit(0), 25_000);
  try { await manager.shutdown(); } catch {}
  await closeDb();
  clearTimeout(force);
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
