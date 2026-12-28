import type {
  RoomSettings,
  RoomState,
  ReactionEmoji,
  ReactionEvent,
  KeystrokeEvent,
  TournamentState,
  Difficulty,
  CertificateClaim,
} from './types.js';

export interface ClientToServerEvents {
  'player:register': (
    payload: { token: string; nickname: string },
    cb: (res: { ok: boolean; playerId?: string; nickname?: string; error?: string }) => void,
  ) => void;

  'room:create': (
    payload: { settings?: Partial<RoomSettings> },
    cb: (res: { ok: boolean; room?: RoomState; error?: string }) => void,
  ) => void;

  'room:join': (
    payload: { code: string; asSpectator?: boolean },
    cb: (res: { ok: boolean; room?: RoomState; error?: string }) => void,
  ) => void;

  'room:leave': (cb?: (res: { ok: boolean }) => void) => void;

  'room:quickMatch': (
    payload: { difficulty?: Difficulty },
    cb: (res: { ok: boolean; room?: RoomState; queued?: boolean; error?: string }) => void,
  ) => void;

  'room:cancelQuickMatch': () => void;

  'room:updateSettings': (
    payload: { settings: Partial<RoomSettings> },
    cb?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'room:ready': (payload: { ready: boolean }) => void;

  'room:start': (cb?: (res: { ok: boolean; error?: string }) => void) => void;

  'room:rematch': (cb?: (res: { ok: boolean; error?: string }) => void) => void;

  'race:progress': (payload: {
    typedText: string;
    keystrokes: KeystrokeEvent[];
    elapsedMs: number;
  }) => void;

  'race:finish': (
    payload: {
      typedText: string;
      keystrokes: KeystrokeEvent[];
      elapsedMs: number;
    },
    cb?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'room:reaction': (payload: { emoji: ReactionEmoji }) => void;

  'tournament:list': (
    cb: (res: { ok: boolean; tournaments: TournamentState[] }) => void,
  ) => void;

  'tournament:create': (
    payload: { name: string; maxPlayers: 4 | 8 | 16; difficulty: Difficulty },
    cb: (res: { ok: boolean; tournament?: TournamentState; error?: string }) => void,
  ) => void;

  'tournament:join': (
    payload: { tournamentId: string },
    cb: (res: { ok: boolean; tournament?: TournamentState; error?: string }) => void,
  ) => void;

  'tournament:start': (
    payload: { tournamentId: string },
    cb: (res: { ok: boolean; tournament?: TournamentState; error?: string }) => void,
  ) => void;

  'tournament:joinMatch': (
    payload: { tournamentId: string; matchId: string },
    cb: (res: { ok: boolean; room?: RoomState; error?: string }) => void,
  ) => void;
}

export interface ServerToClientEvents {
  'room:state': (room: RoomState) => void;
  'room:countdown': (payload: { endsAt: number; serverTime: number }) => void;
  'room:raceStart': (payload: { startedAt: number; durationMs?: number; text: string }) => void;
  'room:progressTick': (payload: {
    players: RoomState['players'];
    serverTime: number;
  }) => void;
  'room:raceFinished': (room: RoomState) => void;
  /** Sent to one player only; key is the certificateCode on their entry in the race results */
  'race:certificate': (payload: { key: string } & CertificateClaim) => void;
  'room:reaction': (reaction: ReactionEvent) => void;
  'room:error': (payload: { message: string }) => void;
  'quickMatch:matched': (room: RoomState) => void;
  'tournament:update': (tournament: TournamentState) => void;
}
