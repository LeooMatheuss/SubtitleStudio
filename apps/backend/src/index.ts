import fs from 'node:fs';
import { loadConfig } from './config/env.js';
import { createDatabase } from './database/index.js';
import { SettingsService } from './modules/settings/service.js';
import { QueueRunner } from './modules/queue/runner.js';
import { buildServer, type AppContext } from './server.js';
import { assertSafeBinding } from './modules/auth/session.js';

async function main() {
  const config = loadConfig();
  assertSafeBinding(config);
  fs.mkdirSync(config.paths.projects, { recursive: true });
  fs.mkdirSync(config.paths.temporary, { recursive: true });
  fs.mkdirSync(config.paths.models, { recursive: true });
  fs.mkdirSync(config.paths.output, { recursive: true });

  const db = createDatabase(config.paths.database);
  const settings = new SettingsService(db.settings);

  // As rotas só acessam ctx.queue quando uma requisição chega, então
  // podemos construir o servidor primeiro e anexar o runner em seguida.
  const ctx = { config, db, settings } as AppContext;
  const server = buildServer(ctx);
  ctx.log = server.log;
  ctx.queue = new QueueRunner(config, db, settings, server.log);

  const shutdown = async () => {
    server.log.info('encerrando');
    ctx.queue.stop();
    await server.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  ctx.queue.start();
  await server.listen({ host: config.host, port: config.port });
  server.log.info(`Subtitle Studio em http://${config.host}:${config.port}${config.auth.password ? ' (login ativo)' : ''}`);
}

main().catch((err) => {
  console.error('Falha ao iniciar:', err);
  process.exit(1);
});
