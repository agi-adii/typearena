import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTypeArenaServer } from './createServer.js';

const PORT = Number(process.env.PORT || 4000);
// Railway sets these itself when the server runs there
const onRailway = Boolean(process.env.RAILWAY_ENVIRONMENT_ID);
const volume = process.env.RAILWAY_VOLUME_MOUNT_PATH;
const DB_PATH =
  process.env.TYPEARENA_DB ||
  path.resolve(volume || path.join(process.cwd(), 'data'), 'typearena.db');

const WEB_DIR = fileURLToPath(new URL('../../client/dist', import.meta.url));
const hasWebsite = fs.existsSync(path.join(WEB_DIR, 'index.html'));

const server = createTypeArenaServer({
  dbPath: DB_PATH,
  port: PORT,
  webDir: hasWebsite ? WEB_DIR : undefined,
  // The address people use once the site is hosted, e.g. https://typearena.example
  publicUrl: process.env.PUBLIC_URL,
  clientIpHeader: process.env.CLIENT_IP_HEADER || (onRailway ? 'x-real-ip' : undefined),
});

if (onRailway && !volume) {
  console.warn('WARNING: no volume attached. Scores and certificates are lost at each update.');
}
if (onRailway && !process.env.PUBLIC_URL) {
  console.warn('WARNING: PUBLIC_URL is not set. Certificate QR codes will not open the website.');
}

server
  .start(PORT, '0.0.0.0')
  .then(({ port, lanIps }) => {
    console.log('');
    console.log('======================================================');
    console.log('  TypeArena Multiplayer Server is running!');
    console.log('======================================================');
    console.log(`  Local PC:   http://localhost:${port}`);
    if (lanIps.length > 0) {
      for (const ip of lanIps) {
        console.log(`  Wi-Fi/LAN:  http://${ip}:${port}`);
      }
    } else {
      console.log('  Wi-Fi/LAN:  (run "ipconfig" to check your IPv4 address)');
    }
    console.log(
      hasWebsite
        ? '  Website:    open either address above in a browser to play'
        : '  Website:    not built (run "npm run build:client")',
    );
    console.log(`  Database:   ${DB_PATH}`);
    console.log('======================================================');
    console.log('');
  })
  .catch((err) => {
    console.error('Failed to start TypeArena server:', err);
    process.exit(1);
  });

const shutdown = async () => {
  console.log('\nShutting down TypeArena server...');
  await server.stop();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
