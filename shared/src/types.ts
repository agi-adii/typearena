export type SoloMode = 'time' | 'words' | 'quotes' | 'code' | 'custom' | 'daily' | 'practice';
export type MultiplayerMode = 'time' | 'words' | 'quotes' | 'code';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type CodeLanguage = 'python' | 'c' | 'cpp' | 'java' | 'javascript';
export type TimeDuration = 15 | 30 | 60 | 120;
export type WordCount = 10 | 25 | 50 | 100;

export interface KeystrokeEvent {
  /** Milliseconds since test start (first keystroke or race go signal). */
  t: number;
  /** Expected character at this index (or empty string if backspace). */
  expected: string;
  /** Typed character, or 'Backspace'. */
  typed: string;
  /** Index in the target text after processing or at keypress. */
  index: number;
  /** Whether the typed character matched the expected character. */
  correct: boolean;
}

export interface KeyStat {
  key: string;
  attempts: number;
  errors: number;
  totalTimeMs: number;
}

export interface WpmTimelinePoint {
  second: number;
  wpm: number;
  rawWpm: number;
  errors: number;
}

export interface TypingMetrics {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  consistency: number;
  correctChars: number;
  incorrectChars: number;
  extraChars: number;
  totalKeystrokes: number;
  correctKeystrokes: number;
  elapsedMs: number;
  timeline: WpmTimelinePoint[];
}

export interface GhostPoint {
  t: number;
  index: number;
  wpm: number;
}

export interface TestResultRecord {
  id: string;
  playerId: string;
  nickname: string;
  mode: SoloMode | 'multiplayer' | 'tournament';
  subMode: string; // e.g. "30s", "50w", "python", "2026-12-26"
  difficulty: Difficulty;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  consistency: number;
  correctChars: number;
  incorrectChars: number;
  durationMs: number;
  createdAt: string;
  xpEarned: number;
  roomId?: string;
  rank?: number;
  verified: boolean;
  flagReason?: string;
  timeline?: WpmTimelinePoint[];
  ghostData?: GhostPoint[];
  keyStats?: KeyStat[];
  certificateCode?: string;
}

/** Given only to the player who typed the run: the code is public, the claim is secret. */
export interface CertificateClaim {
  code: string;
  claim: string;
}

/** What anyone with the code can see. */
export interface CertificateRecord {
  code: string;
  name: string;
  mode: TestResultRecord['mode'];
  subMode: string;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  consistency: number;
  durationMs: number;
  testedAt: string;
}

export interface PlayerProfile {
  id: string;
  nickname: string;
  xp: number;
  level: number;
  streakDays: number;
  lastActiveDate: string | null;
  totalTests: number;
  bestWpm: number;
  avgWpm: number;
  avgAccuracy: number;
  achievements: string[];
  createdAt: string;
}

export interface RoomSettings {
  mode: MultiplayerMode;
  duration: TimeDuration; // used when mode === 'time'
  wordCount: WordCount; // used when mode === 'words'
  difficulty: Difficulty;
  codeLanguage: CodeLanguage;
  maxPlayers: number; // up to 10
  isPrivate: boolean;
}

export type RoomStatus = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface RoomPlayer {
  playerId: string;
  nickname: string;
  isHost: boolean;
  isReady: boolean;
  isSpectator: boolean;
  connected: boolean;
  progress: number; // 0..100
  charIndex: number;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  finished: boolean;
  finishTimeMs?: number;
  rank: number;
  flagged?: boolean;
  flagReason?: string;
  level: number;
}

export interface RoomState {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: RoomSettings;
  players: RoomPlayer[];
  spectators: { playerId: string; nickname: string }[];
  text: string;
  countdownEndsAt?: number;
  raceStartedAt?: number;
  raceDurationMs?: number;
  serverTime: number;
  results?: RaceResultEntry[];
  /** In a tournament match, the server time from which a player may start without their opponent */
  soloStartAt?: number;
  tournamentId?: string;
  matchId?: string;
}

export interface RaceResultEntry {
  playerId: string;
  nickname: string;
  rank: number;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  consistency: number;
  correctChars: number;
  incorrectChars: number;
  finishTimeMs: number;
  finished: boolean;
  verified: boolean;
  flagReason?: string;
  xpEarned: number;
  certificateCode: string;
}

export type ReactionEmoji = '👏' | '🔥' | '😂' | '😮' | '💪' | '🎉';

export interface ReactionEvent {
  id: string;
  roomCode: string;
  playerId: string;
  nickname: string;
  emoji: ReactionEmoji;
  timestamp: number;
}

export type LeaderboardPeriod = 'today' | 'week' | 'all';

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  nickname: string;
  level: number;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  mode: string;
  subMode: string;
  createdAt: string;
}

export interface DailyChallengeInfo {
  /** The public ID of the player who asked, to find their own row */
  myPlayerId?: string;
  date: string;
  text: string;
  difficulty: Difficulty;
  title: string;
  myBest?: {
    wpm: number;
    accuracy: number;
    rank: number;
    createdAt: string;
  } | null;
  leaderboard: LeaderboardEntry[];
}

export interface TournamentMatch {
  id: string;
  round: number;
  matchIndex: number;
  playerA?: { playerId: string; nickname: string; wpm?: number; accuracy?: number };
  playerB?: { playerId: string; nickname: string; wpm?: number; accuracy?: number };
  winnerId?: string;
  roomCode?: string;
  status: 'pending' | 'ready' | 'racing' | 'completed';
}

export interface TournamentState {
  id: string;
  name: string;
  hostId: string;
  maxPlayers: 4 | 8 | 16;
  difficulty: Difficulty;
  status: 'open' | 'active' | 'completed';
  participants: { playerId: string; nickname: string; eliminated: boolean }[];
  rounds: TournamentMatch[][];
  championId?: string;
  championNickname?: string;
  createdAt: string;
}

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: 'speed' | 'accuracy' | 'consistency' | 'multiplayer' | 'dedication';
}

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}
