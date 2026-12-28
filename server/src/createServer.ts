import http from 'node:http';
import os from 'node:os';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@typearena/shared';
import { TypeArenaDatabase } from './db/database.js';
import { RoomManager } from './rooms/RoomManager.js';
import { TournamentManager } from './tournament/TournamentManager.js';
import { createApiRouter } from './routes/apiRoutes.js';
import { normalizeCertificateCode } from './certificates.js';

export function getLanIpv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const ips: string[] = [];
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

export interface TypeArenaServerInstance {
  app: express.Express;
  httpServer: http.Server;
  io: Server<ClientToServerEvents, ServerToClientEvents>;
  db: TypeArenaDatabase;
  roomManager: RoomManager;
  tournamentManager: TournamentManager;
  start: (port?: number, host?: string) => Promise<{ port: number; lanIps: string[] }>;
  stop: () => Promise<void>;
}

export function createTypeArenaServer(options?: {
  dbPath?: string;
  port?: number;
  /** Folder with the built web client; when set, the game is playable in a browser. */
  webDir?: string;
  /** Address printed in certificate QR codes; defaults to the local network address. */
  publicUrl?: string;
}): TypeArenaServerInstance {
  const dbPath = options?.dbPath ?? 'data/typearena.db';
  const configuredPort = options?.port ?? 4000;

  const app = express();
  app.use(cors({ origin: '*' }));
  app.use(express.json({ limit: '2mb' }));

  const httpServer = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  const db = new TypeArenaDatabase(dbPath);
  const roomManager = new RoomManager(io, db);
  const tournamentManager = new TournamentManager(io, roomManager);

  app.use(
    '/api',
    createApiRouter({
      db,
      roomManager,
      getLanIps: getLanIpv4Addresses,
      port: configuredPort,
      publicUrl: options?.publicUrl?.trim().replace(/\/+$/, '') || undefined,
    }),
  );

  // Certificate QR codes point here
  app.get('/c/:code', (req, res) => {
    const code = normalizeCertificateCode(req.params.code) ?? 'unknown';
    res.redirect(`/#/check?code=${code}`);
  });

  if (options?.webDir) {
    app.use(express.static(options.webDir));
  }

  io.on('connection', (socket) => {
    socket.on('player:register', (payload, cb) => {
      const res = roomManager.registerSocket(
        socket,
        payload.token,
        payload.nickname,
      );
      cb(res);
    });

    socket.on('room:create', (payload, cb) => {
      cb(roomManager.createRoom(socket, payload?.settings));
    });

    socket.on('room:join', (payload, cb) => {
      cb(roomManager.joinRoom(socket, payload.code, payload.asSpectator));
    });

    socket.on('room:leave', (cb) => {
      roomManager.leaveCurrentRoom(socket);
      cb?.({ ok: true });
    });

    socket.on('room:quickMatch', (payload, cb) => {
      cb(roomManager.quickMatch(socket, payload?.difficulty ?? 'medium'));
    });

    socket.on('room:cancelQuickMatch', () => {
      roomManager.cancelQuickMatch(socket);
    });

    socket.on('room:updateSettings', (payload, cb) => {
      const res = roomManager.updateSettings(socket, payload.settings);
      cb?.(res);
    });

    socket.on('room:ready', (payload) => {
      roomManager.setReady(socket, Boolean(payload.ready));
    });

    socket.on('room:start', (cb) => {
      const res = roomManager.startRace(socket);
      cb?.(res);
    });

    socket.on('room:rematch', (cb) => {
      const res = roomManager.rematch(socket);
      cb?.(res);
    });

    socket.on('race:progress', (payload) => {
      roomManager.handleProgress(socket, payload);
    });

    socket.on('race:finish', (payload, cb) => {
      const res = roomManager.handleFinish(socket, payload);
      cb?.(res);
    });

    socket.on('room:reaction', (payload) => {
      roomManager.handleReaction(socket, payload.emoji);
    });

    socket.on('tournament:list', (cb) => {
      cb({ ok: true, tournaments: tournamentManager.listTournaments() });
    });

    socket.on('tournament:create', (payload, cb) => {
      cb(tournamentManager.createTournament(socket, payload));
    });

    socket.on('tournament:join', (payload, cb) => {
      cb(tournamentManager.joinTournament(socket, payload.tournamentId));
    });

    socket.on('tournament:start', (payload, cb) => {
      cb(tournamentManager.startTournament(socket, payload.tournamentId));
    });

    socket.on('tournament:joinMatch', (payload, cb) => {
      cb(
        tournamentManager.joinMatch(
          socket,
          payload.tournamentId,
          payload.matchId,
        ),
      );
    });

    socket.on('disconnect', () => {
      roomManager.handleDisconnect(socket);
    });
  });

  const start = (port = configuredPort, host = '0.0.0.0') =>
    new Promise<{ port: number; lanIps: string[] }>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, host, () => {
        const addr = httpServer.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({ port: actualPort, lanIps: getLanIpv4Addresses() });
      });
    });

  const stop = async () => {
    roomManager.cleanupAll();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    db.close();
  };

  return {
    app,
    httpServer,
    io,
    db,
    roomManager,
    tournamentManager,
    start,
    stop,
  };
}
