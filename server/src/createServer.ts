import http from 'node:http';
import os from 'node:os';
import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import type { z } from 'zod';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@typearena/shared';
import { TypeArenaDatabase } from './db/database.js';
import { RoomManager } from './rooms/RoomManager.js';
import { TournamentManager } from './tournament/TournamentManager.js';
import { createApiRouter } from './routes/apiRoutes.js';
import { normalizeCertificateCode } from './certificates.js';
import { RateLimiter, clientKey } from './limits.js';
import { messages } from './validation.js';

const MAX_CONNECTIONS_PER_VISITOR = 100;

/** Accepts "typearena.example" as well as "https://typearena.example/". */
function cleanUrl(url: string | undefined): string | undefined {
  const trimmed = url?.trim().replace(/\/+$/, '');
  if (!trimmed) return undefined;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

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
  /** Header in which the host's proxy puts the visitor's address; leave unset without a proxy. */
  clientIpHeader?: string;
  /** How long a tournament opponent has to join before the other may start alone; 2 minutes if unset */
  opponentWaitMs?: number;
}): TypeArenaServerInstance {
  const dbPath = options?.dbPath ?? 'data/typearena.db';
  const configuredPort = options?.port ?? 4000;
  const publicUrl = cleanUrl(options?.publicUrl);
  const ipHeader = options?.clientIpHeader;
  const registrations = new RateLimiter(120, 60_000);
  // Racing sends about 10 messages a second
  const liveMessages = new RateLimiter(400, 10_000);
  const openConnections = new Map<string, number>();

  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
    next();
  });
  app.use(cors({ origin: '*' }));
  app.use(express.json({ limit: '2mb' }));

  const httpServer = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  const db = new TypeArenaDatabase(dbPath);
  const roomManager = new RoomManager(io, db, options?.opponentWaitMs);
  const tournamentManager = new TournamentManager(io, roomManager);

  app.use(
    '/api',
    createApiRouter({
      db,
      roomManager,
      getLanIps: getLanIpv4Addresses,
      port: configuredPort,
      publicUrl,
      clientKeyOf: (req) => clientKey(req.headers, req.socket.remoteAddress, ipHeader),
    }),
  );

  // Certificate QR codes point here
  app.get('/c/:code', (req, res) => {
    const code = normalizeCertificateCode(req.params.code) ?? 'unknown';
    const site = options?.webDir ? '' : (publicUrl ?? '');
    res.redirect(`${site}/#/check?code=${code}`);
  });

  if (options?.webDir) {
    app.use(express.static(options.webDir));
  } else if (publicUrl) {
    app.get('/', (_req, res) => res.redirect(publicUrl));
  }

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = Number(err?.status) || 500;
    if (status >= 500) console.error('Request failed:', err);
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong. Try again.' : 'That request was not valid.',
    });
  };
  app.use(onError);

  io.on('connection', (socket) => {
    const key = clientKey(socket.handshake.headers, socket.handshake.address, ipHeader);
    const open = (openConnections.get(key) ?? 0) + 1;
    openConnections.set(key, open);
    socket.on('disconnect', () => {
      const left = (openConnections.get(key) ?? 1) - 1;
      if (left > 0) openConnections.set(key, left);
      else openConnections.delete(key);
      roomManager.handleDisconnect(socket);
    });
    if (open > MAX_CONNECTIONS_PER_VISITOR) {
      socket.disconnect(true);
      return;
    }

    // Every message is checked first: one bad message must not stop the server for everyone
    const untyped = socket as unknown as {
      on(event: string, listener: (...args: unknown[]) => void): void;
    };
    const on = <S extends z.ZodTypeAny>(
      event: keyof ClientToServerEvents,
      schema: S,
      handle: (payload: z.infer<S>) => unknown,
    ) => {
      untyped.on(event, (...args) => {
        if (!liveMessages.allow(socket.id)) {
          socket.disconnect(true);
          return;
        }
        const last = args[args.length - 1];
        const reply = typeof last === 'function' ? (last as (res: unknown) => void) : undefined;
        const parsed = schema.safeParse(args[0] === last && reply ? undefined : args[0]);
        if (!parsed.success) {
          reply?.({ ok: false, error: 'That request was not valid.' });
          return;
        }
        try {
          const result = handle(parsed.data);
          reply?.(result);
        } catch (err) {
          console.error(`${event} failed:`, err);
          reply?.({ ok: false, error: 'Something went wrong. Try again.' });
        }
      });
    };

    on('player:register', messages.register, ({ token, nickname }) =>
      registrations.allow(key)
        ? roomManager.registerSocket(socket, token, nickname)
        : { ok: false, error: 'Too many attempts. Wait a minute and try again.' },
    );
    on('room:create', messages.createRoom, (p) => roomManager.createRoom(socket, p?.settings));
    on('room:join', messages.joinRoom, (p) => roomManager.joinRoom(socket, p.code, p.asSpectator));
    on('room:leave', messages.none, () => {
      roomManager.leaveCurrentRoom(socket);
      return { ok: true };
    });
    on('room:quickMatch', messages.quickMatch, (p) =>
      roomManager.quickMatch(socket, p?.difficulty ?? 'medium'),
    );
    on('room:cancelQuickMatch', messages.none, () => roomManager.cancelQuickMatch(socket));
    on('room:updateSettings', messages.updateSettings, (p) =>
      roomManager.updateSettings(socket, p.settings),
    );
    on('room:ready', messages.ready, (p) => roomManager.setReady(socket, p.ready));
    on('room:start', messages.none, () => roomManager.startRace(socket));
    on('room:rematch', messages.none, () => roomManager.rematch(socket));
    on('race:progress', messages.typing, (p) => roomManager.handleProgress(socket, p));
    on('race:finish', messages.typing, (p) => roomManager.handleFinish(socket, p));
    on('room:reaction', messages.reaction, (p) => roomManager.handleReaction(socket, p.emoji));

    on('tournament:list', messages.none, () => ({
      ok: true,
      tournaments: tournamentManager.listTournaments(),
    }));
    on('tournament:create', messages.createTournament, (p) =>
      tournamentManager.createTournament(socket, p),
    );
    on('tournament:join', messages.tournament, (p) =>
      tournamentManager.joinTournament(socket, p.tournamentId),
    );
    on('tournament:start', messages.tournament, (p) =>
      tournamentManager.startTournament(socket, p.tournamentId),
    );
    on('tournament:joinMatch', messages.tournamentMatch, (p) =>
      tournamentManager.joinMatch(socket, p.tournamentId, p.matchId),
    );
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
