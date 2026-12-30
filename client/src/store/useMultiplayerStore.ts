import { create } from 'zustand';
import { useCertificateStore } from './useCertificateStore';
import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  RoomState,
  RoomSettings,
  ReactionEmoji,
  ReactionEvent,
  KeystrokeEvent,
  TournamentState,
  Difficulty,
} from '@typearena/shared';
import { useSettingsStore } from './useSettingsStore';
import { api, isHostedServer } from '../lib/api';

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** Goes up with every connect or disconnect, so an older connect still waiting can tell it was replaced */
let connectAttempt = 0;

interface MultiplayerStore {
  socket: TypedSocket | null;
  connecting: boolean;
  connected: boolean;
  registered: boolean;
  /** The server and nickname in use, which Settings may have changed since */
  registeredAs: { serverUrl: string; nickname: string } | null;
  playerId: string | null;
  error: string | null;
  room: RoomState | null;
  quickMatchQueued: boolean;
  reactions: ReactionEvent[];
  tournaments: TournamentState[];
  countdownRemainingMs: number | null;
  serverTimeOffsetMs: number;

  connect: () => Promise<boolean>;
  disconnect: () => void;
  clearError: () => void;

  createRoom: (settings?: Partial<RoomSettings>) => Promise<boolean>;
  joinRoom: (code: string, asSpectator?: boolean) => Promise<boolean>;
  leaveRoom: () => void;
  quickMatch: (difficulty?: Difficulty) => Promise<void>;
  cancelQuickMatch: () => void;
  updateSettings: (settings: Partial<RoomSettings>) => void;
  setReady: (ready: boolean) => void;
  startRace: () => Promise<void>;
  rematch: () => Promise<void>;
  sendProgress: (payload: {
    typedText: string;
    keystrokes: KeystrokeEvent[];
    elapsedMs: number;
  }) => void;
  finishRace: (payload: {
    typedText: string;
    keystrokes: KeystrokeEvent[];
    elapsedMs: number;
  }) => void;
  sendReaction: (emoji: ReactionEmoji) => void;

  refreshTournaments: () => void;
  createTournament: (name: string, maxPlayers: 4 | 8 | 16, difficulty: Difficulty) => Promise<void>;
  joinTournament: (tournamentId: string) => Promise<void>;
  startTournament: (tournamentId: string) => Promise<void>;
  joinTournamentMatch: (tournamentId: string, matchId: string) => Promise<void>;
}

export const useMultiplayerStore = create<MultiplayerStore>((set, get) => ({
  socket: null,
  connecting: false,
  connected: false,
  registered: false,
  registeredAs: null,
  playerId: null,
  error: null,
  room: null,
  quickMatchQueued: false,
  reactions: [],
  tournaments: [],
  countdownRemainingMs: null,
  serverTimeOffsetMs: 0,

  clearError: () => set({ error: null }),

  connect: async () => {
    const { serverUrl, playerToken, nickname } = useSettingsStore.getState();
    const cleanNick = nickname.trim();
    if (cleanNick.length < 2) {
      set({ error: 'Please set a nickname (at least 2 characters) first.' });
      return false;
    }

    const existing = get().socket;
    if (existing) {
      existing.disconnect();
    }

    const attempt = ++connectAttempt;
    set({ connecting: true, error: null });
    if (isHostedServer(serverUrl)) {
      try {
        // Wakes the server if it is asleep
        await api.health(serverUrl);
      } catch (err) {
        if (attempt === connectAttempt) {
          set({ connecting: false, error: `Cannot connect to ${serverUrl}: ${(err as Error).message}` });
        }
        return false;
      }
      if (attempt !== connectAttempt) return false;
    }

    return new Promise<boolean>((resolve) => {
      const sock: TypedSocket = io(serverUrl || 'http://localhost:4000', {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1000,
        timeout: 6000,
      });

      let settled = false;
      // Whether the server still has this player in a room; it says so before it answers register
      let inRoom = false;

      const register = () => {
        sock.emit(
          'player:register',
          { token: playerToken, nickname: cleanNick },
          (res) => {
            if (res.ok && res.playerId) {
              const lostRoom = Boolean(get().room) && !inRoom;
              set({
                connecting: false,
                connected: true,
                registered: true,
                registeredAs: { serverUrl, nickname: cleanNick },
                playerId: res.playerId,
                error: lostRoom ? 'The connection dropped and you are no longer in that room.' : null,
                ...(lostRoom ? { room: null, countdownRemainingMs: null, reactions: [] } : {}),
              });
              sock.emit('tournament:list', (tRes) => {
                if (tRes.ok) set({ tournaments: tRes.tournaments });
              });
              if (!settled) {
                settled = true;
                resolve(true);
              }
            } else {
              set({
                connecting: false,
                registered: false,
                error: res.error || 'Could not register nickname on server.',
              });
              if (!settled) {
                settled = true;
                resolve(false);
              }
            }
          },
        );
      };

      sock.on('connect', () => {
        inRoom = false;
        set({ connected: true, error: null });
        register();
      });

      sock.on('disconnect', () => {
        // The server stops looking for an opponent when the connection drops
        set({ connected: false, quickMatchQueued: false });
      });

      sock.on('connect_error', (err) => {
        set({
          connecting: false,
          connected: false,
          error: `Cannot connect to ${serverUrl}: ${err.message}`,
        });
        if (!settled) {
          settled = true;
          resolve(false);
        }
      });

      sock.on('room:state', (room) => {
        const offset = room.serverTime - Date.now();
        inRoom = true;
        set({
          room,
          quickMatchQueued: false,
          serverTimeOffsetMs: offset,
          error: null,
        });
      });

      sock.on('room:countdown', ({ endsAt, serverTime }) => {
        const offset = serverTime - Date.now();
        set((state) => ({
          serverTimeOffsetMs: offset,
          countdownRemainingMs: Math.max(0, endsAt - serverTime),
          room: state.room
            ? { ...state.room, status: 'countdown', countdownEndsAt: endsAt }
            : state.room,
        }));
      });

      sock.on('room:raceStart', ({ startedAt, durationMs, text }) => {
        set((state) => ({
          countdownRemainingMs: null,
          room: state.room
            ? {
                ...state.room,
                status: 'racing',
                raceStartedAt: startedAt,
                raceDurationMs: durationMs,
                text,
              }
            : state.room,
        }));
      });

      sock.on('room:progressTick', ({ players, serverTime }) => {
        set((state) => ({
          serverTimeOffsetMs: serverTime - Date.now(),
          room: state.room ? { ...state.room, players, serverTime } : state.room,
        }));
      });

      sock.on('room:raceFinished', (room) => {
        set({ room, countdownRemainingMs: null });
      });

      sock.on('race:certificate', ({ key, code, claim }) => {
        useCertificateStore.getState().setEntry(key, { code, claim });
      });

      sock.on('room:reaction', (reaction) => {
        set((state) => ({
          reactions: [...state.reactions.slice(-15), reaction],
        }));
        window.setTimeout(() => {
          set((state) => ({
            reactions: state.reactions.filter((r) => r.id !== reaction.id),
          }));
        }, 2800);
      });

      sock.on('room:error', ({ message }) => {
        set({ error: message });
      });

      sock.on('quickMatch:matched', (room) => {
        set({ room, quickMatchQueued: false, error: null });
      });

      sock.on('tournament:update', (tournament) => {
        set((state) => {
          const exists = state.tournaments.some((t) => t.id === tournament.id);
          return {
            tournaments: exists
              ? state.tournaments.map((t) =>
                  t.id === tournament.id ? tournament : t,
                )
              : [tournament, ...state.tournaments],
          };
        });
      });

      set({ socket: sock });
    });
  },

  disconnect: () => {
    const s = get().socket;
    if (s) s.disconnect();
    connectAttempt++;
    set({
      socket: null,
      connecting: false,
      connected: false,
      registered: false,
      room: null,
      quickMatchQueued: false,
    });
  },

  createRoom: async (settings) => {
    const sock = get().socket;
    if (!sock || !get().registered) return false;
    return new Promise((resolve) => {
      sock.emit('room:create', { settings }, (res) => {
        if (res.ok && res.room) {
          set({ room: res.room, error: null });
          resolve(true);
        } else {
          set({ error: res.error || 'Failed to create room.' });
          resolve(false);
        }
      });
    });
  },

  joinRoom: async (code, asSpectator = false) => {
    const sock = get().socket;
    if (!sock || !get().registered) return false;
    return new Promise((resolve) => {
      sock.emit(
        'room:join',
        { code: code.trim().toUpperCase(), asSpectator },
        (res) => {
          if (res.ok && res.room) {
            set({ room: res.room, error: null });
            resolve(true);
          } else {
            set({ error: res.error || 'Could not join room.' });
            resolve(false);
          }
        },
      );
    });
  },

  leaveRoom: () => {
    const sock = get().socket;
    if (sock) {
      sock.emit('room:leave');
    }
    set({ room: null, countdownRemainingMs: null, reactions: [] });
  },

  quickMatch: async (difficulty = 'medium') => {
    const sock = get().socket;
    if (!sock || !get().registered) return;
    sock.emit('room:quickMatch', { difficulty }, (res) => {
      if (!res.ok) {
        set({ error: res.error || 'Quick match failed.' });
      } else if (res.room) {
        set({ room: res.room, quickMatchQueued: false, error: null });
      } else if (res.queued) {
        set({ quickMatchQueued: true, error: null });
      }
    });
  },

  cancelQuickMatch: () => {
    const sock = get().socket;
    if (sock) sock.emit('room:cancelQuickMatch');
    set({ quickMatchQueued: false });
  },

  updateSettings: (settings) => {
    const sock = get().socket;
    if (sock) {
      sock.emit('room:updateSettings', { settings }, (res) => {
        if (res && !res.ok && res.error) set({ error: res.error });
      });
    }
  },

  setReady: (ready) => {
    const sock = get().socket;
    if (sock) sock.emit('room:ready', { ready });
  },

  startRace: async () => {
    const sock = get().socket;
    if (!sock) return;
    sock.emit('room:start', (res) => {
      if (res && !res.ok && res.error) set({ error: res.error });
    });
  },

  rematch: async () => {
    const sock = get().socket;
    if (!sock) return;
    sock.emit('room:rematch', (res) => {
      if (res && !res.ok && res.error) set({ error: res.error });
    });
  },

  sendProgress: (payload) => {
    const sock = get().socket;
    if (sock && get().connected) {
      sock.emit('race:progress', payload);
    }
  },

  finishRace: (payload) => {
    const sock = get().socket;
    if (sock && get().connected) {
      sock.emit('race:finish', payload);
    }
  },

  sendReaction: (emoji) => {
    const sock = get().socket;
    if (sock && get().connected) {
      sock.emit('room:reaction', { emoji });
    }
  },

  refreshTournaments: () => {
    const sock = get().socket;
    if (sock && get().registered) {
      sock.emit('tournament:list', (res) => {
        if (res.ok) set({ tournaments: res.tournaments });
      });
    }
  },

  createTournament: async (name, maxPlayers, difficulty) => {
    const sock = get().socket;
    if (!sock) return;
    sock.emit('tournament:create', { name, maxPlayers, difficulty }, (res) => {
      if (!res.ok && res.error) set({ error: res.error });
    });
  },

  joinTournament: async (tournamentId) => {
    const sock = get().socket;
    if (!sock) return;
    sock.emit('tournament:join', { tournamentId }, (res) => {
      if (!res.ok && res.error) set({ error: res.error });
    });
  },

  startTournament: async (tournamentId) => {
    const sock = get().socket;
    if (!sock) return;
    sock.emit('tournament:start', { tournamentId }, (res) => {
      if (!res.ok && res.error) set({ error: res.error });
    });
  },

  joinTournamentMatch: async (tournamentId, matchId) => {
    const sock = get().socket;
    if (!sock) return;
    sock.emit('tournament:joinMatch', { tournamentId, matchId }, (res) => {
      if (res.ok && res.room) {
        set({ room: res.room, error: null });
      } else if (res.error) {
        set({ error: res.error });
      }
    });
  },
}));
