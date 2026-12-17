import 'dotenv/config';
import { appConfigFromEnv, createApp } from './app.js';
import { chatStreamHandler } from './chat/stream.js';
import { logger } from './lib/log.js';
import { dataRouter } from './routes/data.js';

const config = appConfigFromEnv();
const app = createApp(config, { chat: chatStreamHandler, data: dataRouter });

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  logger.info('backend listening', {
    port,
    corsOrigins: config.corsOrigins,
    trustProxy: config.trustProxy,
  });
});
