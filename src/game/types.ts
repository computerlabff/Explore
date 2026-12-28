export type GamePhase = 'MENU' | 'PLAYING' | 'PAUSED' | 'CRASHED' | 'FINISHED';

export type BiomeId = 'golden_canyon' | 'crimson_mesa' | 'high_noon' | 'dusk_ridge';

export interface BiomePalette {
  id: BiomeId;
  label: string;
  skyStops: [string, string, string, string];
  sunColor: string;
  sunGlow: string;
  farMesa: string;
  midMesa: string;
  midMesaShadow: string;
  nearMesa: string;
  nearMesaShadow: string;
  scrub: string;
  haze: string;
  railOuter: string;
  railCore: string;
  railHighlight: string;
  accent: string;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface TrackSegment {
  id: number;
  chainId: number;
  chainOrder: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  tx: number;
  ty: number;
  nx: number; // Points toward rideable (inward/upward) side
  ny: number;
  length: number;
  isLoop: boolean;
}

export interface TrackChain {
  id: number;
  points: Vec2[];
  isLoop: boolean;
  closed?: boolean;
}

export interface CollectibleCoin {
  id: number;
  x: number;
  y: number;
  collected: boolean;
}

export interface TrackData {
  id: string;
  index: number;
  name: string;
  difficulty: 'Easy' | 'Easy+' | 'Medium' | 'Hard' | 'Expert';
  biome: BiomeId;
  description: string;
  parTimes: [number, number, number]; // [1-star, 2-star, 3-star] in seconds
  spawn: { x: number; y: number; angle: number };
  finish: { x: number; y: number };
  killY: number;
  chains: TrackChain[];
  segments: TrackSegment[];
  coins: CollectibleCoin[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface BikeSkin {
  id: string;
  name: string;
  bikePrimary: string;
  bikeShade: string;
  riderSuit: string;
  riderShade: string;
  helmet: string;
  helmetStripe: string;
  trailColor: string;
}

export interface TrackProgress {
  bestTime: number;
  stars: number;
  bestFlips: number;
}

export type PlayerProgress = Record<string, TrackProgress>;

export interface LeaderboardEntry {
  id: string;
  trackId: string;
  uid: string;
  playerName: string;
  time: number;
  stars: number;
  flips: number;
  updatedAt: number;
  isGuest?: boolean;
}

export interface InputState {
  gas: boolean;
  brake: boolean;
  tiltLeft: boolean;
  tiltRight: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  time: number;
  speedKmh: number;
  flips: number;
  coinsCollected: number;
  totalCoins: number;
  progress: number; // 0 to 1
  earnedStars: number;
  isNewBest: boolean;
  bestTime: number | null;
  callout: string | null;
  calloutKey: number;
}
