import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/index.js';
import { migrate } from './db/migrate.js';

const config = loadConfig();
const db = await createDb(config);
const applied = await migrate(db);

const app = buildApp({ config, db });
if (applied.length > 0) app.log.info({ applied }, 'applied database migrations');

try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
