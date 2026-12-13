export type ChassisId =
  | 'apex-gtr'
  | 'drift-s15'
  | 'vanguard-v8'
  | 'veloce-v12'
  | 'stratos-gt3'
  | 'hyperion-proto';
export type PaintFinish = 'gloss' | 'metallic' | 'matte';
export type WingStyle = 'stock' | 'gt-carbon' | 'swan-neck' | 'delete';
export type RimStyle = 'five-spoke' | 'turbine' | 'aero-disc';
export type LiveryStyle = 'clean' | 'center-stripe' | 'dual-stripe' | 'side-blade';
export type TireCompound = 'street' | 'semi-slick' | 'racing-slick';
export type SuspensionSetup = 'soft' | 'balanced' | 'stiff';
export type AeroSetup = 'low-drag' | 'balanced' | 'high-downforce';
export type TrackId =
  | 'offroad-track'
  | 'hill-track'
  | 'city-track';
export type TimeOfDay = 'morning' | 'evening' | 'night';
export type ClimateMode = 'dynamic' | 'clear' | 'rain' | 'snow' | 'mist';
export type ActiveWeather = 'clear' | 'rain' | 'snow' | 'mist';
export type GameMode = 'quick-race' | 'last-man-standing' | 'championship' | 'multiplayer' | 'time-trial';
export type PlatformType = 'Mobile iOS' | 'Mobile Android' | 'Tablet' | 'Desktop';
export type CameraMode = 'chase' | 'far-chase' | 'cockpit' | 'hood' | 'bumper';
export type TransmissionMode = 'auto' | 'manual';
export type SteeringMode = 'buttons' | 'joystick' | 'gyro' | 'wheel';
export type PerformanceMode = 'eco' | 'balanced' | 'high';

export interface ChampionshipStandingRow {
  id: string;
  name: string;
  points: number;
  wins: number;
  isPlayer: boolean;
}

export interface ChampionshipProgress {
  active: boolean;
  roundIndex: number; // 0, 1, 2 across TRACK_ORDER
  totalRounds: number;
  entryFeePaid: number;
  standings: ChampionshipStandingRow[];
  roundResults: Array<{
    trackId: TrackId;
    position: number;
    pointsEarned: number;
  }>;
  completed: boolean;
  finalRank: number;
  wonChampionship: boolean;
}

export interface VehicleConfig {
  chassisId: ChassisId;
  primaryColor: string;
  accentColor: string;
  caliperColor: string;
  rimColor: string;
  paintFinish: PaintFinish;
  wingStyle: WingStyle;
  rimStyle: RimStyle;
  liveryStyle: LiveryStyle;
  engineLevel: number; // 1..5
  nitroLevel: number; // 1..5
  tireCompound: TireCompound;
  suspension: SuspensionSetup;
  aero: AeroSetup;
}

export interface ChassisSpec {
  id: ChassisId;
  name: string;
  category: string;
  description: string;
  featureTag: string;
  basePowerKw: number;
  massKg: number;
  dragCoeff: number;
  baseGrip: number;
  steeringComfort: number; // 60..100 — scales smoothly with car price
  speedBoostMult: number; // 1.0..1.28 — scales nitro & fast-drive response with car price
  wheelbase: number;
  trackWidth: number;
  maxSteerRad: number;
  defaultColor: string;
  defaultAccent: string;
  unlockCost: number;
}

export interface TrackSpec {
  id: TrackId;
  name: string;
  location: string;
  lengthMeters: number;
  laps: number;
  difficulty: 'Club' | 'Pro' | 'GT Master';
  timeOfDay: 'Daylight' | 'Golden Hour' | 'Twilight' | 'Night';
  description: string;
}

export interface RemoteCarState {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number; // m/s
  steer: number;
  pitch: number;
  roll: number;
  drift: number; // 0..1
  nitro: boolean;
  braking: boolean;
  lap: number;
  progress: number; // 0..1 along spline
  totalProgress: number; // lap + progress
  finished: boolean;
  finishTimeMs: number;
  bestLapMs: number;
  topSpeedKmh: number;
}

export interface MultiplayerPlayer {
  id: string;
  name: string;
  platform: PlatformType;
  ready: boolean;
  isHost: boolean;
  vehicle: VehicleConfig;
  gridSlot: number;
  state?: RemoteCarState;
}

export interface RoomState {
  code: string;
  trackId: TrackId;
  laps: number;
  fillWithAi: boolean;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  countdown: number;
  raceStartTime: number;
  players: MultiplayerPlayer[];
}

export interface LeaderboardEntry {
  id: string;
  driverName: string;
  platform: PlatformType;
  trackId: TrackId;
  mode: GameMode;
  chassisId: ChassisId;
  bestLapMs: number;
  totalTimeMs: number;
  topSpeedKmh: number;
  createdAt: string;
}

export interface RaceTelemetry {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number; // -1 = R, 1..6
  transmission: TransmissionMode;
  shiftPrompt: 'up' | 'down' | null;
  nitroPct: number; // 0..100
  driftIntensity: number; // 0..1
  driftPoints: number;
  currentDriftChain: number;
  driftMultiplier: number;
  driftBoostActive?: boolean;
  airborne?: boolean;
  airTime?: number;
  lastJumpBonus?: number;
  surface: 'asphalt' | 'kerb' | 'offtrack';
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  currentLapMs: number;
  bestLapMs: number;
  totalRaceMs: number;
  wrongWay: boolean;
  countdown: number; // 3,2,1,0,-1 (racing)
  finished: boolean;
  leaderFinished?: boolean;
  aliveRacers?: number;
  eliminatedCount?: number;
  playerEliminated?: boolean;
  lastEliminated?: {
    name: string;
    lap: number;
    rank: number;
    isPlayer: boolean;
    timestamp: number;
  } | null;
  activeWeather?: ActiveWeather;
  climateMode?: ClimateMode;
  cameraMode: CameraMode;
  minimapCars: Array<{
    id: string;
    x: number;
    z: number;
    color: string;
    isPlayer: boolean;
    eliminated?: boolean;
  }>;
  standings: Array<{
    id: string;
    name: string;
    platform: PlatformType | 'AI';
    chassisId: ChassisId;
    position: number;
    lap: number;
    totalProgress: number;
    finished: boolean;
    finishTimeMs: number;
    bestLapMs: number;
    topSpeedKmh: number;
    isPlayer: boolean;
    color: string;
    eliminated?: boolean;
    eliminatedLap?: number;
  }>;
}

export const RACE_PRIZE_COINS: Record<1 | 2 | 3, number> = {
  1: 400,
  2: 200,
  3: 100,
};

export const LAST_MAN_STANDING_PRIZE_COINS = 1000;
export const CHAMPIONSHIP_ENTRY_FEE = 1500;
export const CHAMPIONSHIP_PRIZE_COINS = 3000;
export const CHAMPIONSHIP_POINTS_BY_POS = [10, 6, 4, 3, 2, 1] as const;

export function getChampionshipPointsForPosition(position: number): number {
  if (position < 1 || position > CHAMPIONSHIP_POINTS_BY_POS.length) return 0;
  return CHAMPIONSHIP_POINTS_BY_POS[position - 1];
}

export function getRacePrizeCoins(position: number, mode: GameMode): number {
  if (mode === 'time-trial' || mode === 'championship') return 0;
  if (mode === 'last-man-standing') {
    if (position === 1) return LAST_MAN_STANDING_PRIZE_COINS;
    if (position === 2) return 500;
    if (position === 3) return 250;
    return 0;
  }
  if (position === 1) return RACE_PRIZE_COINS[1];
  if (position === 2) return RACE_PRIZE_COINS[2];
  if (position === 3) return RACE_PRIZE_COINS[3];
  return 0;
}

export const CHASSIS_ORDER: ChassisId[] = [
  'apex-gtr',
  'drift-s15',
  'vanguard-v8',
  'veloce-v12',
  'stratos-gt3',
  'hyperion-proto',
];

export const CHASSIS_SPECS: Record<ChassisId, ChassisSpec> = {
  'apex-gtr': {
    id: 'apex-gtr',
    name: 'Apex GT-R',
    category: 'AWD Grand Tourer',
    description: 'Free starter twin-turbo AWD coupe with solid all-track traction and clean handling.',
    featureTag: 'Starter AWD · Balanced Cruise',
    basePowerKw: 455,
    massKg: 1470,
    dragCoeff: 0.31,
    baseGrip: 1.04,
    steeringComfort: 64,
    speedBoostMult: 1.0,
    wheelbase: 2.78,
    trackWidth: 1.88,
    maxSteerRad: 0.48,
    defaultColor: '#DC2626',
    defaultAccent: '#F8FAFC',
    unlockCost: 0,
  },
  'drift-s15': {
    id: 'drift-s15',
    name: 'Kuro S15',
    category: 'Lightweight Track Coupe',
    description: 'Responsive drift coupe with smoother steering assist, quicker turn-in, and stronger pull.',
    featureTag: 'Drift Assist · Smooth Steering',
    basePowerKw: 495,
    massKg: 1330,
    dragCoeff: 0.295,
    baseGrip: 1.09,
    steeringComfort: 73,
    speedBoostMult: 1.06,
    wheelbase: 2.62,
    trackWidth: 1.84,
    maxSteerRad: 0.51,
    defaultColor: '#0EA5E9',
    defaultAccent: '#F8FAFC',
    unlockCost: 600,
  },
  'vanguard-v8': {
    id: 'vanguard-v8',
    name: 'Vanguard GT',
    category: 'Widebody Muscle GT',
    description: 'Supercharged V8 GT with active torque vectoring, confident steering poise, and rapid acceleration.',
    featureTag: 'Torque Vectoring · Fast V8 Launch',
    basePowerKw: 580,
    massKg: 1380,
    dragCoeff: 0.28,
    baseGrip: 1.13,
    steeringComfort: 80,
    speedBoostMult: 1.12,
    wheelbase: 2.80,
    trackWidth: 1.96,
    maxSteerRad: 0.48,
    defaultColor: '#15803D',
    defaultAccent: '#F8FAFC',
    unlockCost: 1200,
  },
  'veloce-v12': {
    id: 'veloce-v12',
    name: 'Veloce V12',
    category: 'Mid-Engine Supercar',
    description: 'High-revving V12 supercar with active comfort steering, high-speed stability, and blistering top speed.',
    featureTag: 'Comfort Steer · High-Speed V12',
    basePowerKw: 650,
    massKg: 1310,
    dragCoeff: 0.265,
    baseGrip: 1.18,
    steeringComfort: 88,
    speedBoostMult: 1.18,
    wheelbase: 2.72,
    trackWidth: 1.98,
    maxSteerRad: 0.47,
    defaultColor: '#F59E0B',
    defaultAccent: '#0F172A',
    unlockCost: 2400,
  },
  'stratos-gt3': {
    id: 'stratos-gt3',
    name: 'Stratos GT3',
    category: 'Endurance GT3 Racer',
    description: 'Pro-grade GT3 circuit machine with precision power steering, effortless drift control, and turbo nitro.',
    featureTag: 'Pro Race Steer · Turbo Aero Drive',
    basePowerKw: 705,
    massKg: 1260,
    dragCoeff: 0.255,
    baseGrip: 1.24,
    steeringComfort: 94,
    speedBoostMult: 1.23,
    wheelbase: 2.76,
    trackWidth: 2.00,
    maxSteerRad: 0.48,
    defaultColor: '#2563EB',
    defaultAccent: '#F59E0B',
    unlockCost: 3000,
  },
  'hyperion-proto': {
    id: 'hyperion-proto',
    name: 'Hyperion LM',
    category: 'Endurance Hypercar',
    description: 'Flagship ground-effect hypercar with supreme steering comfort, active aero, and ultimate drive-fast power.',
    featureTag: 'Max Comfort Steer · Hyper-Fast LM',
    basePowerKw: 765,
    massKg: 1200,
    dragCoeff: 0.24,
    baseGrip: 1.30,
    steeringComfort: 99,
    speedBoostMult: 1.28,
    wheelbase: 2.84,
    trackWidth: 2.04,
    maxSteerRad: 0.48,
    defaultColor: '#E2E8F0',
    defaultAccent: '#EF4444',
    unlockCost: 3600,
  },
};

export const TRACK_ORDER: TrackId[] = [
  'offroad-track',
  'city-track',
  'hill-track',
];

export const TRACK_SPECS: Record<TrackId, TrackSpec> = {
  'offroad-track': {
    id: 'offroad-track',
    name: 'Area 83 Off-Road',
    location: 'Area 83 Dirt Circuit',
    lengthMeters: 2860,
    laps: 3,
    difficulty: 'Pro',
    timeOfDay: 'Daylight',
    description: '18-turn woodland dirt circuit lined with red-and-white concrete barriers, straightaway jumps, pit canopies, and golden forest hills.',
  },
  'hill-track': {
    id: 'hill-track',
    name: 'Srisailam Hill Dam',
    location: 'Nallamala Ghat & Dam',
    lengthMeters: 2840,
    laps: 3,
    difficulty: 'GT Master',
    timeOfDay: 'Daylight',
    description: 'Two-hill Nallamala forest ghat circuit descending in front of the roaring Srisailam Dam spillway across the river gorge to the opposite hill, then returning directly on top of the dam crest.',
  },
  'city-track': {
    id: 'city-track',
    name: 'City Track',
    location: 'Old City Bazaar Street',
    lengthMeters: 2080,
    laps: 3,
    difficulty: 'Pro',
    timeOfDay: 'Daylight',
    description: 'Bustling old-city commercial bazaar street framed by multi-story shopfronts, vertical projecting signboards, crisscrossing overhead wires, zebra crossings, and parked auto-rickshaws.',
  },
};

export const DEFAULT_VEHICLE_CONFIG: VehicleConfig = {
  chassisId: 'apex-gtr',
  primaryColor: '#DC2626',
  accentColor: '#F8FAFC',
  caliperColor: '#F59E0B',
  rimColor: '#CBD5E1',
  paintFinish: 'metallic',
  wingStyle: 'gt-carbon',
  rimStyle: 'five-spoke',
  liveryStyle: 'dual-stripe',
  engineLevel: 3,
  nitroLevel: 3,
  tireCompound: 'semi-slick',
  suspension: 'balanced',
  aero: 'balanced',
};

export function detectPlatform(): PlatformType {
  if (typeof navigator === 'undefined') return 'Desktop';
  const ua = navigator.userAgent || '';
  const hasTouch = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  if (/iPad|Tablet|PlayBook/i.test(ua) || (hasTouch && Math.min(window.innerWidth, window.innerHeight) >= 640 && /Macintosh/i.test(ua))) {
    return 'Tablet';
  }
  if (/iPhone|iPod/i.test(ua)) return 'Mobile iOS';
  if (/Android/i.test(ua)) {
    return /Mobile/i.test(ua) ? 'Mobile Android' : 'Tablet';
  }
  return 'Desktop';
}

export function getDefaultPerformanceMode(platform: PlatformType): PerformanceMode {
  return platform === 'Desktop' ? 'high' : 'balanced';
}

export function formatLapTime(ms: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '--:--.---';
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const millis = Math.floor(ms % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}
