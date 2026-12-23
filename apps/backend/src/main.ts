import { createServer } from 'node:http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { initSocket, wireGameEvents } from './websocket/socket.js';
import { gameStore } from './models/dependencies.js';

const bootstrap = async (): Promise<void> => {
  await gameStore.check();
  const app = createApp();
  const server = createServer(app);

  // Initialize Socket.IO
  initSocket(server);

  wireGameEvents();

  server.listen(env.PORT, () => {
    console.log("[SERVER] Backend started with Socket.IO");
    console.log("[SERVER] Environment validated");
    process.stdout.write(`Backend listening on port ${env.PORT}\n`);
  });
};

bootstrap().catch(async () => {
  console.error('No s’ha pogut inicialitzar la persistència.');
  await gameStore.close().catch(() => undefined);
  process.exitCode = 1;
});
