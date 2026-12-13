import * as THREE from 'three';
import type { TimeOfDay, TrackId } from '../types/game.ts';

export interface SplineSample {
  t: number;
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

export interface TrackRamp {
  startIdx: number;
  endIdx: number;
  crestU: number; // normalized 0..1 crest location along [startIdx..endIdx]
  latMin: number; // left/inner lateral bound (m)
  latMax: number; // right/outer lateral bound (m)
  fullWidth: boolean; // true = entire road + kerbs + dirt banks rise seamlessly together
  height: number; // peak vertical rise above base track spline (m)
  lengthMeters: number; // physical arc length of the sculpted jump mound (m)
}

export interface RampEvalResult {
  onRamp: boolean;
  onLaunchFace: boolean;
  extraY: number;
  slopeY: number;
  progress: number;
  crestU: number;
  rampStartIdx: number;
}

/**
 * Shared C1-continuous sculpted rally jump height & slope evaluator.
 * Used by BOTH the 3D road/kerb/shoulder/apron vertex sculptor AND car physics
 * so the visual road-blended jump mound and car wheel contact match 100% identically.
 */
export function evaluateTrackRampAt(
  sampleFloatIdx: number,
  lateral: number,
  sampleCount: number,
  ramps: TrackRamp[],
  halfRoad: number,
  kerbWidth: number,
  barrierOffset: number
): RampEvalResult {
  let idx = sampleFloatIdx % sampleCount;
  if (idx < 0) idx += sampleCount;

  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const span = r.endIdx - r.startIdx;
    if (span <= 0) continue;
    if (idx < r.startIdx || idx > r.endIdx) continue;

    let latFactor = 0;
    if (r.fullWidth) {
      const absLat = Math.abs(lateral);
      const deckOuter = halfRoad + kerbWidth;
      const bankOuter = Math.max(deckOuter + 0.6, barrierOffset - 0.15);
      if (absLat <= deckOuter) {
        latFactor = 1.0;
      } else if (absLat < bankOuter) {
        const t = 1 - (absLat - deckOuter) / Math.max(0.5, bankOuter - deckOuter);
        latFactor = t * t * (3 - 2 * t);
      }
    } else {
      // Split-diversion single-lane sculpted jump: strictly 0 outside [latMin..latMax]
      // so the central divider island is NEVER penetrated!
      if (lateral <= r.latMin || lateral >= r.latMax) continue;
      const edgeMargin = Math.min(1.25, (r.latMax - r.latMin) * 0.22);
      if (lateral < r.latMin + edgeMargin) {
        const t = (lateral - r.latMin) / edgeMargin;
        latFactor = t * t * (3 - 2 * t);
      } else if (lateral > r.latMax - edgeMargin) {
        const t = (r.latMax - lateral) / edgeMargin;
        latFactor = t * t * (3 - 2 * t);
      } else {
        latFactor = 1.0;
      }
    }

    if (latFactor <= 0.0001) continue;

    const u = (idx - r.startIdx) / span;
    let hNorm = 0;
    let dhDu = 0;
    const onLaunchFace = u <= r.crestU;

    if (onLaunchFace) {
      // Smooth C1 tangent entry (dh/dt=0 at t=0) curving upward into a crisp rally launch lip at t=1!
      const t = u / r.crestU;
      hNorm = t * t * (2.1 - 1.1 * t);
      dhDu = (t * (4.2 - 3.3 * t)) / r.crestU;
    } else {
      // Smooth sculpted earthen back-slope descending flush back into the road surface at u=1
      const d = (u - r.crestU) / Math.max(0.01, 1 - r.crestU);
      const omd = 1 - d;
      hNorm = omd * omd * (1 + 2 * d);
      dhDu = (-6 * d * omd) / Math.max(0.01, 1 - r.crestU);
    }

    const extraY = r.height * hNorm * latFactor;
    const slopeY = (r.height / Math.max(4, r.lengthMeters)) * dhDu * latFactor;

    return {
      onRamp: extraY > 0.01,
      onLaunchFace: onLaunchFace && latFactor > 0.35,
      extraY,
      slopeY,
      progress: u,
      crestU: r.crestU,
      rampStartIdx: r.startIdx,
    };
  }

  return {
    onRamp: false,
    onLaunchFace: false,
    extraY: 0,
    slopeY: 0,
    progress: 0,
    crestU: 0.72,
    rampStartIdx: -1,
  };
}

/**
 * Smooth 0..1 tightness factor for City Track's two thrilling narrow small-street / old-town alley sections.
 * Shared identically by 3D variable-width road/sidewalk geometry and car/AI physics.
 */
export function getCityStreetTightness(sampleIdx: number, totalSamples: number): number {
  const idx = ((sampleIdx % totalSamples) + totalSamples) % totalSamples;
  const zones: Array<[number, number]> = [
    [152, 248], // Market Lane / Midtown Narrow Side-Street S-bend
    [354, 430], // Old Town Back-Alley / Cafe Street
  ];
  const blend = 14;
  let t = 0;
  for (let i = 0; i < zones.length; i++) {
    const start = zones[i][0];
    const end = zones[i][1];
    if (idx >= start - blend && idx <= end + blend) {
      let local = 1;
      if (idx < start) {
        const u = (idx - (start - blend)) / blend;
        local = u * u * (3 - 2 * u);
      } else if (idx > end) {
        const u = (end + blend - idx) / blend;
        local = u * u * (3 - 2 * u);
      }
      if (local > t) t = local;
    }
  }
  return t;
}

export interface TrackDiversion {
  startIdx: number;
  endIdx: number;
  centerOffset: number;
  islandHalfWidth: number;
  extraOuterWidth: number;
  rampSide?: -1 | 1;
  labelLeft: string;
  labelRight: string;
}

export interface TrackPoleCollider {
  x: number;
  z: number;
  radius: number;
  sampleIdx: number;
  breakableId?: number;
}

export interface TrackBoxCollider {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  cosYaw: number;
  sinYaw: number;
  sampleIdx: number;
  breakableId?: number;
}

export interface BreakablePart {
  mesh: THREE.InstancedMesh;
  instanceId: number;
  localMatrix: THREE.Matrix4;
}

export interface BreakableProp {
  id: number;
  kind: 'pole' | 'bollard' | 'fence' | 'sign' | 'umbrella' | 'tree' | 'bench' | 'pot' | 'tyre';
  x: number;
  y: number;
  z: number;
  groundY: number;
  parts: BreakablePart[];
  knocked: boolean;
  settled: boolean;
  posX: number;
  posY: number;
  posZ: number;
  vx: number;
  vy: number;
  vz: number;
  fallDirX: number;
  fallDirZ: number;
  tiltAngle: number;
  tiltVel: number;
  spinAngle: number;
  spinVel: number;
  bounceCount: number;
  // Optional metadata for reactive Go-Kart tyre-barrier stacks
  sampleIdx?: number;
  tier?: number;
  side?: number;
  baseGroundY?: number;
  hitCooldown?: number;
}

export interface TrackWaterPothole {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
  cosYaw: number;
  sinYaw: number;
  sampleIdx: number;
}

export interface BuiltTrack {
  id: TrackId;
  timeOfDay: TimeOfDay;
  group: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  samples: SplineSample[];
  ramps: TrackRamp[];
  diversions: TrackDiversion[];
  waterPotholes: TrackWaterPothole[];
  setRainPuddlesWeight: (rainWeight: number) => void;
  poleColliders: TrackPoleCollider[];
  boxColliders: TrackBoxCollider[];
  breakables: BreakableProp[];
  roadWidth: number;
  kerbWidth: number;
  barrierOffset: number;
  length: number;
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: THREE.Vector3;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  minimapPoints: Array<{ x: number; z: number }>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  getGroundY: (x: number, z: number) => number;
  roadMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

// Reusable scratch objects for zero-GC 60fps knock-down prop physics
const _kbAxis = new THREE.Vector3();
const _kbUp = new THREE.Vector3(0, 1, 0);
const _kbQFall = new THREE.Quaternion();
const _kbQSpin = new THREE.Quaternion();
const _kbQTotal = new THREE.Quaternion();
const _kbPivotMat = new THREE.Matrix4();
const _kbFinalMat = new THREE.Matrix4();
const _kbPos = new THREE.Vector3();
const _kbScale = new THREE.Vector3(1, 1, 1);
const _dirtyBreakableMeshes = new Set<THREE.InstancedMesh>();

/**
 * Triggers a speed-based knock-down on a roadside pole, bollard, fence, sign, or umbrella.
 * Low speed gently topples it onto the road; high speed launches & tumbles it down the street!
 */
export function knockBreakableProp(
  prop: BreakableProp,
  carVx: number,
  carVz: number,
  carX: number,
  carZ: number
): void {
  if (prop.knocked) return;
  prop.knocked = true;
  prop.settled = false;
  prop.bounceCount = 0;

  const hitSpeed = Math.hypot(carVx, carVz);
  const toPropX = prop.x - carX;
  const toPropZ = prop.z - carZ;
  const toPropLen = Math.hypot(toPropX, toPropZ) || 1;
  const pushX = toPropX / toPropLen;
  const pushZ = toPropZ / toPropLen;

  // Blend 76% car travel vector + 24% contact push vector so poles fall naturally ahead & onto the road
  let dirX = pushX;
  let dirZ = pushZ;
  if (hitSpeed > 1.2) {
    dirX = (carVx / hitSpeed) * 0.76 + pushX * 0.24;
    dirZ = (carVz / hitSpeed) * 0.76 + pushZ * 0.24;
    const dLen = Math.hypot(dirX, dirZ) || 1;
    dirX /= dLen;
    dirZ /= dLen;
  }

  prop.fallDirX = dirX;
  prop.fallDirZ = dirZ;

  const speedNorm = THREE.MathUtils.clamp((hitSpeed - 3) / 42, 0, 1);
  const isLight =
    prop.kind === 'bollard' ||
    prop.kind === 'umbrella' ||
    prop.kind === 'sign' ||
    prop.kind === 'pot';
  const isBench = prop.kind === 'bench';
  const isFence = prop.kind === 'fence';
  const isTree = prop.kind === 'tree';
  const massScale = isLight ? 1.2 : isBench ? 1.04 : isFence ? 0.92 : isTree ? 0.72 : 0.85;

  // Slow hit -> topples forward where it stands; Fast hit -> launches & tumbles across the road!
  const fwdLaunch =
    hitSpeed < 9
      ? hitSpeed * 0.24 * massScale
      : Math.min(27, hitSpeed * (0.36 + speedNorm * 0.24) * massScale);
  prop.vx = dirX * fwdLaunch;
  prop.vz = dirZ * fwdLaunch;
  prop.vy = (0.75 + speedNorm * (isLight ? 5.6 : isTree ? 3.2 : 4.2)) * massScale;

  // Angular fall velocity scales strongly with hit speed
  prop.tiltAngle = 0.08;
  prop.tiltVel = (2.6 + speedNorm * (isTree ? 6.2 : 7.8)) * massScale;

  // Side-swipe spin around vertical axis
  const cross = pushX * dirZ - pushZ * dirX;
  const spinSign = cross >= 0 ? 1 : -1;
  prop.spinVel = spinSign * (0.45 + speedNorm * (isLight ? 4.4 : isTree ? 1.9 : 2.6));
}

/**
 * Triggers realistic rubber-barrier movement on Go-Kart tyre stacks near a car impact point.
 * Light scrapes make stacks shift/wobble outward; medium-hard crashes pop upper tyres off
 * the stack to bounce, roll, and scatter realistically while lower tyres recoil outward!
 */
export function impactNearbyTyres(
  breakables: BreakableProp[],
  sampleIdx: number,
  sampleCount: number,
  hitX: number,
  hitZ: number,
  carVx: number,
  carVz: number,
  outwardX: number,
  outwardZ: number,
  hitStrength: number
): void {
  if (breakables.length === 0) return;

  const clampedStrength = THREE.MathUtils.clamp(hitStrength, 0.08, 1.0);
  const impactRadius = 3.1 + clampedStrength * 2.5;
  const impactRadiusSq = impactRadius * impactRadius;
  const carSpeed = Math.hypot(carVx, carVz);
  const carDirX = carSpeed > 0.8 ? carVx / carSpeed : outwardX;
  const carDirZ = carSpeed > 0.8 ? carVz / carSpeed : outwardZ;
  const halfSamples = sampleCount * 0.5;

  for (let i = 0; i < breakables.length; i++) {
    const p = breakables[i];
    if (p.kind !== 'tyre') continue;
    if ((p.hitCooldown ?? 0) > 0) continue;

    // O(1) spline-window filter so we only inspect tyres right beside the collision
    if (p.sampleIdx !== undefined) {
      let idxDiff = Math.abs(p.sampleIdx - sampleIdx);
      if (idxDiff > halfSamples) idxDiff = sampleCount - idxDiff;
      if (idxDiff > 22) continue;
    }

    const dx = p.posX - hitX;
    const dz = p.posZ - hitZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > impactRadiusSq) continue;

    const dist = Math.sqrt(distSq) || 0.01;
    const prox = Math.pow(1 - dist / impactRadius, 1.2);
    const localForce = clampedStrength * prox;
    if (localForce < 0.035) continue;

    const tier = p.tier ?? 0;
    const radX = dx / dist;
    const radZ = dz / dist;

    // Blend outward barrier normal (52%), radial push away from car (28%), and glancing car momentum (20%)
    let dirX = outwardX * 0.52 + radX * 0.28 + carDirX * 0.20;
    let dirZ = outwardZ * 0.52 + radZ * 0.28 + carDirZ * 0.20;
    const dLen = Math.hypot(dirX, dirZ) || 1;
    dirX /= dLen;
    dirZ /= dLen;

    // Deterministic per-tyre slight scatter jitter so neighboring tyres separate naturally
    const jitterHash = Math.sin(p.id * 19.37 + hitX * 0.7 + hitZ * 0.5) * 43758.5453;
    const jitter = (jitterHash - Math.floor(jitterHash) - 0.5) * 0.34;
    const cosJ = Math.cos(jitter);
    const sinJ = Math.sin(jitter);
    const pushX = dirX * cosJ - dirZ * sinJ;
    const pushZ = dirX * sinJ + dirZ * cosJ;

    p.knocked = true;
    p.settled = false;
    p.bounceCount = 0;
    p.hitCooldown = 0.16;
    p.fallDirX = pushX;
    p.fallDirZ = pushZ;

    // Tier-aware rubber impulse: upper tyres detach & fly/bounce easily; bottom tyres anchor & recoil outward
    const tierBoost = tier === 0 ? 0.58 : tier === 1 ? 1.15 : 1.48;
    const horizSpeed = (1.6 + localForce * 14.5 + Math.min(6.5, carSpeed * 0.14)) * tierBoost;

    p.vx = p.vx * 0.35 + pushX * horizSpeed;
    p.vz = p.vz * 0.35 + pushZ * horizSpeed;

    if (tier >= 1) {
      // Upper tyres hop off the stack and bounce rubberily on medium/hard impacts
      const popUp = (0.9 + localForce * 6.8 + tier * 0.85) * (localForce > 0.18 ? 1.0 : 0.45);
      p.vy = Math.max(p.vy, popUp);
      p.tiltVel += (2.4 + localForce * 10.5) * (jitter >= 0 ? 1 : -1);
      p.spinVel += (jitter >= 0 ? 1 : -1) * (1.8 + localForce * 6.5);
    } else {
      // Bottom tyres recoil outward and wobble; only hop & tumble on hard direct hits
      const popUp = localForce > 0.36 ? (localForce - 0.28) * 5.2 : 0.25 + localForce * 1.4;
      p.vy = Math.max(p.vy, popUp);
      p.tiltVel += (1.1 + localForce * 4.8) * (jitter >= 0 ? 1 : -1);
      p.spinVel += (jitter >= 0 ? 1 : -1) * (0.8 + localForce * 3.4);
    }
  }
}

/**
 * Steps active falling/tumbling poles, fences & reactive Go-Kart tyres each frame,
 * updating ONLY moved InstancedMesh entries with zero per-frame allocations.
 */
export function stepBreakables(breakables: BreakableProp[], dt: number): void {
  if (breakables.length === 0) return;
  _dirtyBreakableMeshes.clear();

  const GRAVITY = 18.8;
  const HALF_PI = Math.PI * 0.5;

  for (let i = 0; i < breakables.length; i++) {
    const p = breakables[i];
    if ((p.hitCooldown ?? 0) > 0) {
      p.hitCooldown = Math.max(0, (p.hitCooldown ?? 0) - dt);
    }
    if (!p.knocked || p.settled) continue;

    // Dedicated realistic rubber-tyre physics for Go-Kart track tyre barriers!
    if (p.kind === 'tyre') {
      p.posX += p.vx * dt;
      p.posZ += p.vz * dt;
      p.vy -= GRAVITY * dt;
      p.posY += p.vy * dt;

      // Upper tyres stay supported by the stack below until displaced >0.44m off their stack center!
      const horizDisp = Math.hypot(p.posX - p.x, p.posZ - p.z);
      const tier = p.tier ?? 0;
      const baseGround = p.baseGroundY ?? p.groundY;
      const onStackSupport = tier > 0 && horizDisp < 0.44;
      const effectiveGroundY = onStackSupport ? baseGround + tier * 0.415 : baseGround;

      // Exact torus clearance height: 0.21m when flat on sidewall, 0.63m when rolling upright on tread!
      const tyreSupportOffset = 0.21 + 0.42 * Math.abs(Math.sin(p.tiltAngle));
      const restY = effectiveGroundY + tyreSupportOffset;

      if (p.posY <= restY) {
        p.posY = restY;
        if (p.vy < -1.15 && p.bounceCount < 4) {
          // Lively vulcanized-rubber bounce restitution!
          p.vy = -p.vy * 0.52;
          p.vx *= 0.76;
          p.vz *= 0.76;
          p.tiltVel *= 0.78;
          p.spinVel *= 0.72;
          p.bounceCount++;
        } else {
          p.vy = 0;
          // Rolling tyres lose speed more gradually than flat-sliding tyres
          const isRolling = Math.abs(Math.sin(p.tiltAngle)) > 0.65;
          const drag = Math.exp((isRolling ? -2.2 : -4.2) * dt);
          p.vx *= drag;
          p.vz *= drag;
          p.spinVel *= Math.exp(-3.8 * dt);
        }
      }

      // Natural tyre wobble & flop-flat settling torque on ground contact
      const onGround = p.posY <= restY + 0.035;
      if (onGround) {
        const nearestFlat = Math.round(p.tiltAngle / Math.PI) * Math.PI;
        const flatError = nearestFlat - p.tiltAngle;
        // Gravity gently pulls tilted tyres back onto their flat rubber sidewall with damped wobble
        p.tiltVel += flatError * 14.5 * dt;
        p.tiltVel *= Math.exp(-3.6 * dt);
      } else {
        p.tiltVel *= Math.exp(-0.75 * dt);
      }
      p.tiltAngle += p.tiltVel * dt;
      p.spinAngle += p.spinVel * dt;

      // Compose world transform around tyre center
      _kbAxis.set(p.fallDirZ, 0, -p.fallDirX).normalize();
      _kbQFall.setFromAxisAngle(_kbAxis, p.tiltAngle);
      _kbQSpin.setFromAxisAngle(_kbUp, p.spinAngle);
      _kbQTotal.copy(_kbQFall).multiply(_kbQSpin);
      _kbPos.set(p.posX, p.posY, p.posZ);
      _kbPivotMat.compose(_kbPos, _kbQTotal, _kbScale);

      for (let j = 0; j < p.parts.length; j++) {
        const part = p.parts[j];
        _kbFinalMat.multiplyMatrices(_kbPivotMat, part.localMatrix);
        part.mesh.setMatrixAt(part.instanceId, _kbFinalMat);
        _dirtyBreakableMeshes.add(part.mesh);
      }

      const nearestFlat = Math.round(p.tiltAngle / Math.PI) * Math.PI;
      if (
        p.posY <= restY + 0.015 &&
        Math.abs(p.vy) < 0.05 &&
        Math.hypot(p.vx, p.vz) < 0.08 &&
        Math.abs(p.tiltAngle - nearestFlat) < 0.025 &&
        Math.abs(p.tiltVel) < 0.08 &&
        Math.abs(p.spinVel) < 0.08
      ) {
        p.tiltAngle = nearestFlat;
        p.tiltVel = 0;
        p.vx = 0;
        p.vz = 0;
        p.vy = 0;
        p.settled = true;
      }
      continue;
    }

    // 1. Parabolic translational flight + road surface bounce & skid friction
    p.posX += p.vx * dt;
    p.posZ += p.vz * dt;
    p.vy -= GRAVITY * dt;
    p.posY += p.vy * dt;

    const restY =
      p.groundY +
      (p.kind === 'tree'
        ? 0.42
        : p.kind === 'pot'
        ? 0.28
        : p.kind === 'bench'
        ? 0.24
        : p.kind === 'fence'
        ? 0.14
        : 0.18);
    if (p.posY <= restY) {
      p.posY = restY;
      if (p.vy < -1.45 && p.bounceCount < 2) {
        p.vy = -p.vy * 0.3;
        p.vx *= 0.68;
        p.vz *= 0.68;
        p.spinVel *= 0.62;
        p.bounceCount++;
      } else {
        p.vy = 0;
        const drag = Math.exp(-5.0 * dt);
        p.vx *= drag;
        p.vz *= drag;
        p.spinVel *= Math.exp(-5.6 * dt);
      }
    }

    // 2. Gravity-assisted topple onto the road (0 -> PI/2) with crisp road-slap bounce!
    if (p.tiltAngle < HALF_PI || Math.abs(p.tiltVel) > 0.05) {
      p.tiltVel += Math.sin(Math.min(HALF_PI, p.tiltAngle)) * 15.0 * dt;
      p.tiltAngle += p.tiltVel * dt;
      if (p.tiltAngle >= HALF_PI) {
        p.tiltAngle = HALF_PI;
        if (p.tiltVel > 1.35) {
          p.tiltVel = -p.tiltVel * 0.25;
        } else {
          p.tiltVel = 0;
        }
      } else if (p.tiltAngle < 0.05) {
        p.tiltAngle = 0.05;
        p.tiltVel = Math.abs(p.tiltVel) * 0.4;
      }
    }

    p.spinAngle += p.spinVel * dt;

    // 3. Compose pivot world transform: T(pos) * R_fall(axis = up x fallDir) * R_y(spin)
    _kbAxis.set(p.fallDirZ, 0, -p.fallDirX).normalize();
    _kbQFall.setFromAxisAngle(_kbAxis, p.tiltAngle);
    _kbQSpin.setFromAxisAngle(_kbUp, p.spinAngle);
    _kbQTotal.copy(_kbQFall).multiply(_kbQSpin);
    _kbPos.set(p.posX, p.posY, p.posZ);
    _kbPivotMat.compose(_kbPos, _kbQTotal, _kbScale);

    for (let j = 0; j < p.parts.length; j++) {
      const part = p.parts[j];
      _kbFinalMat.multiplyMatrices(_kbPivotMat, part.localMatrix);
      part.mesh.setMatrixAt(part.instanceId, _kbFinalMat);
      _dirtyBreakableMeshes.add(part.mesh);
    }

    // Mark settled once resting flat & stationary on the road (0 CPU/GPU cost thereafter!)
    if (
      p.posY <= restY + 0.01 &&
      Math.abs(p.vy) < 0.04 &&
      Math.hypot(p.vx, p.vz) < 0.1 &&
      Math.abs(p.tiltAngle - HALF_PI) < 0.015 &&
      Math.abs(p.tiltVel) < 0.05 &&
      Math.abs(p.spinVel) < 0.05
    ) {
      p.settled = true;
    }
  }

  _dirtyBreakableMeshes.forEach((mesh) => {
    mesh.instanceMatrix.needsUpdate = true;
  });
}

const TRACK_CONTROL_POINTS: Record<TrackId, Array<[number, number, number]>> = {
  // 1. Area 83 Raceway Off-Road Dirt Circuit: 18-turn clockwise woodland rally loop (~2.86 km, rolling forest hills)
  'offroad-track': [
    [-20, 0, 246],     // P0: Start/Finish Arch (flat bottom straight heading west)
    [-126, 0, 246],    // P1: Braking zone into bottom-left Turn 1
    [-214, 1.5, 212],  // P2: Sweeping north-west around bottom-left hairpin
    [-222, 4.0, 140],  // P3: Apex of bottom-left hairpin turning east
    [-142, 6.2, 118],  // P4: Sweeping straight heading east through woodland
    [-68, 8.5, 96],    // P5: Inner bay curving north
    [-60, 11.2, 14],   // P6: Climbing north along inner forest shelf
    [-122, 13.5, -34], // P7: Bending west toward mid-left nose
    [-228, 12.0, -14], // P8: Outer mid-left hairpin entry
    [-258, 14.5, -80], // P9: Westernmost outer sweeping bend
    [-212, 18.5, -150],// P10: Climbing north-west forest hillside
    [-220, 22.8, -228],// P11: Approaching north-west crest hairpin
    [-162, 26.0, -264],// P12: Top-left northern summit hairpin
    [-114, 24.5, -216],// P13: Dropping south-east out of top-left loop
    [-112, 20.5, -138],// P14: Sweeping into central forest diagonal
    [-34, 17.5, -94],  // P15: Fast central diagonal heading south-east
    [46, 13.8, -24],   // P16: Continuing south-east between woodland fingers
    [116, 10.5, 34],   // P17: Entering lower-right inner horseshoe U-turn
    [174, 12.0, -2],   // P18: Apex of inner horseshoe bend
    [114, 15.8, -62],  // P19: Climbing back north-west parallel to diagonal
    [12, 20.2, -120],  // P20: Upper-center ridge heading north-west
    [-68, 24.8, -190], // P21: Approaching top-center hairpin
    [-62, 28.0, -258], // P22: Highest peak: top-center hairpin crest
    [16, 27.2, -256],  // P23: Sweeping east across northern summit ridge
    [84, 22.8, -186],  // P24: Dropping through upper-east switchback
    [142, 19.2, -148], // P25: Passing beside wooden hillside viewing pavilion
    [212, 20.5, -206], // P26: Sweeping north-east around upper corner
    [256, 17.5, -148], // P27: Turning south onto fast eastern downhill
    [254, 12.5, -44],  // P28: Laser-straight fast eastern downhill straight
    [256, 7.5, 72],    // P29: Outer eastern sweeping bend
    [214, 3.8, 152],   // P30: Sweeping south-west into lower-right S-bend
    [172, 1.0, 232],   // P31: Final sweeping bend behind pit paddock
    [96, 0, 246],      // P32: Straightening onto flat Start/Finish straight
  ],
  // 2. Srisailam Dam & Ghat Hill Circuit: two forested Nallamala hills flanking the Krishna river gorge —
  // outbound descends the East Hill ghat switchbacks in front of the roaring dam & crosses to the West Hill,
  // climbs the West Hill ridge, and returns directly across the top of Srisailam Dam back to Start/Finish!
  'hill-track': [
    // Flat Start/Finish Straight on East Nallamala Hill (heading North -Z straight toward Srisailam Dam!)
    [150, 16.0, 210],
    [150, 16.0, 140],
    // Outbound East-Hill Ghat Switchbacks descending IN FRONT OF THE DAM (full frontal view of dam & waterfall!)
    [172, 14.6, 92],
    [124, 13.1, 56],
    [164, 11.7, 10],
    [108, 10.6, -28],
    [66, 10.2, -66],   // East approach to scenic downstream gorge bridge directly in front of Srisailam Dam!
    // Straight Low-Level River Gorge Bridge IN FRONT OF THE DAM (z = -66, y = 10.2, heading West to opposite hill)
    [22, 10.2, -66],
    [-22, 10.2, -66],
    [-66, 10.2, -66],  // West abutment stepping onto the opposite forested Nallamala hill!
    // West Hill Forested Ghat Climb ascending through lush Nallamala switchbacks to Dam Crest elevation (y = 36)
    [-106, 11.8, -46],
    [-142, 14.5, -10],
    [-168, 17.6, 44],
    [-136, 20.8, 98],  // Panoramic West-Hill bluff overlooking river canyon & East-Hill switchbacks
    [-178, 24.2, 142], // Southern West-Hill rainforest hairpin
    [-236, 27.6, 98],  // Outer West-Hill ridge climb
    [-246, 30.8, 32],
    [-228, 33.4, -38],
    [-212, 35.3, -108],
    [-172, 36.0, -162], // Curving cleanly onto the elevated West Abutment of Srisailam Dam!
    // Return Route DIRECTLY ON TOP OF SRISAILAM DAM (z = -175, y = 36.0, reservoir left / spillway plunge right!)
    [-132, 36.0, -175],
    [-84, 36.0, -175],
    [0, 36.0, -175],
    [84, 36.0, -175],
    [132, 36.0, -175],
    // East Dam Abutment Exit -> Upper East-Hill Nallamala Ghat Descent back to Start/Finish
    [172, 35.4, -158],
    [224, 32.8, -110],
    [262, 29.4, -44],
    [236, 25.8, 24],
    [268, 22.6, 92],
    [236, 19.6, 162],
    [214, 17.2, 226],
    [182, 16.0, 260],
    [150, 16.0, 256],  // Straight run-up lining onto the East-Hill Start/Finish straight!
  ],
  // 3. City Track: Fast metropolitan avenues weaving into tight Old-Town small streets, chicanes & 90° drift turns
  'city-track': [
    [0, 0, 0],
    [0, 0, -155],
    [32, 0, -238],
    [138, 0, -248],
    [222, 0, -202],
    [230, 0, -112],
    [138, 0, -78],
    [146, 0, 20],
    [234, 0, 62],
    [228, 0, 176],
    [150, 0, 214],
    [76, 0, 178],
    [10, 0, 146],
    [-4, 0, 72],
  ],
};

function createRoadSurfaceTexture(
  trackId: TrackId,
  maxAniso: number,
  timeOfDay: TimeOfDay
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const isNight = timeOfDay === 'night';
  const isEvening = timeOfDay === 'evening';

  if (trackId === 'offroad-track') {
    // Area 83 Raceway: Matte dry earthy terracotta/brown packed off-road dirt with deep tire ruts, gravel stones & raw dust
    ctx.fillStyle = isNight ? '#46301f' : isEvening ? '#986036' : '#a86e42';
    ctx.fillRect(0, 0, 512, 512);

    // Uneven matte dry-soil & compacted clay patches (breaks up uniform flatness!)
    for (let i = 0; i < 64; i++) {
      const x = Math.random() * 512;
      const w = 12 + Math.random() * 34;
      ctx.fillStyle =
        i % 3 === 0
          ? isNight
            ? 'rgba(84, 58, 38, 0.22)'
            : 'rgba(196, 146, 98, 0.26)'
          : i % 3 === 1
          ? isNight
            ? 'rgba(34, 22, 12, 0.28)'
            : 'rgba(110, 66, 36, 0.28)'
          : isNight
          ? 'rgba(58, 40, 24, 0.22)'
          : 'rgba(146, 94, 54, 0.24)';
      ctx.fillRect(x, 0, w, 512);
    }

    // Irregular muddy-earth blotches so surface reads like natural raw dirt instead of painted lane
    for (let i = 0; i < 180; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const rx = 8 + Math.random() * 24;
      const ry = 18 + Math.random() * 48;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle =
        i % 2 === 0
          ? isNight
            ? 'rgba(30, 18, 10, 0.22)'
            : 'rgba(98, 58, 30, 0.18)'
          : isNight
          ? 'rgba(88, 62, 40, 0.16)'
          : 'rgba(208, 162, 114, 0.18)';
      ctx.fill();
    }

    // Deep sculpted twin off-road tire-rut grooves carved down the packed dirt
    const drawRut = (cx: number, width: number, alpha: number) => {
      const g = ctx.createLinearGradient(cx - width, 0, cx + width, 0);
      g.addColorStop(0, 'rgba(72, 42, 22, 0)');
      g.addColorStop(0.5, isNight ? `rgba(24, 15, 8, ${alpha})` : `rgba(88, 50, 26, ${alpha})`);
      g.addColorStop(1, 'rgba(72, 42, 22, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - width, 0, width * 2, 512);
    };
    drawRut(118, 50, 0.62);
    drawRut(196, 32, 0.36);
    drawRut(316, 32, 0.36);
    drawRut(394, 50, 0.62);

    // Coarse matte gravel, dark earth clods & sandy pebbles across the entire dirt track
    for (let i = 0; i < 20000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = Math.random();
      const sz = r > 0.92 ? 4 : r > 0.6 ? 3 : 2;
      ctx.fillStyle =
        r < 0.46
          ? 'rgba(82, 48, 24, 0.34)'
          : r < 0.80
          ? 'rgba(216, 172, 126, 0.28)'
          : 'rgba(54, 32, 16, 0.38)';
      ctx.fillRect(x, y, sz, sz);
    }

    // Soft raw-earth dusty edges blending cleanly into the dirt shoulder under the concrete barriers
    const leftEdge = ctx.createLinearGradient(0, 0, 52, 0);
    leftEdge.addColorStop(0, isNight ? 'rgba(42, 28, 18, 0.82)' : 'rgba(114, 72, 42, 0.78)');
    leftEdge.addColorStop(1, 'rgba(114, 72, 42, 0)');
    ctx.fillStyle = leftEdge;
    ctx.fillRect(0, 0, 52, 512);

    const rightEdge = ctx.createLinearGradient(460, 0, 512, 0);
    rightEdge.addColorStop(0, 'rgba(114, 72, 42, 0)');
    rightEdge.addColorStop(1, isNight ? 'rgba(42, 28, 18, 0.82)' : 'rgba(114, 72, 42, 0.78)');
    ctx.fillStyle = rightEdge;
    ctx.fillRect(460, 0, 52, 512);
  } else if (trackId === 'city-track') {
    // Authentic Weathered Indian Old-City Bazaar Asphalt Street (matching reference photo!)
    ctx.fillStyle = isNight ? '#27292e' : isEvening ? '#5b554e' : '#736d65';
    ctx.fillRect(0, 0, 512, 512);

    // Fine grainy dusty urban asphalt aggregate & weathered mottled pavement patches
    for (let i = 0; i < 11000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = isNight ? 32 + Math.floor(Math.random() * 24) : 92 + Math.floor(Math.random() * 44);
      const warm = isEvening ? 10 : 6;
      ctx.fillStyle = `rgb(${v + warm},${v + Math.floor(warm * 0.6)},${v - 2})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Subtle repaired tar seams & worn urban patches
    for (let p = 0; p < 12; p++) {
      const px = 48 + ((p * 83) % 340);
      const py = (p * 47) % 480;
      ctx.fillStyle = isNight ? 'rgba(18,20,24,0.28)' : 'rgba(72,68,64,0.20)';
      ctx.fillRect(px, py, 36 + (p % 3) * 20, 22 + (p % 4) * 14);
    }

    // Dusty pale sand/concrete curb drainage margins hugging both road edges
    const leftDust = ctx.createLinearGradient(0, 0, 62, 0);
    leftDust.addColorStop(0, isNight ? 'rgba(66,62,56,0.9)' : 'rgba(164,152,134,0.88)');
    leftDust.addColorStop(0.55, isNight ? 'rgba(54,50,46,0.45)' : 'rgba(148,136,120,0.42)');
    leftDust.addColorStop(1, 'rgba(148,136,120,0)');
    ctx.fillStyle = leftDust;
    ctx.fillRect(0, 0, 62, 512);

    const rightDust = ctx.createLinearGradient(450, 0, 512, 0);
    rightDust.addColorStop(0, 'rgba(148,136,120,0)');
    rightDust.addColorStop(0.45, isNight ? 'rgba(54,50,46,0.45)' : 'rgba(148,136,120,0.42)');
    rightDust.addColorStop(1, isNight ? 'rgba(66,62,56,0.9)' : 'rgba(164,152,134,0.88)');
    ctx.fillStyle = rightDust;
    ctx.fillRect(450, 0, 62, 512);

    // Subtle weathered pale-sunlit sheen down the worn center asphalt track (just like photo!)
    const centerSheen = ctx.createLinearGradient(130, 0, 382, 0);
    centerSheen.addColorStop(0, 'rgba(235, 228, 214, 0)');
    centerSheen.addColorStop(
      0.5,
      isNight ? 'rgba(255, 210, 140, 0.08)' : isEvening ? 'rgba(255, 215, 165, 0.16)' : 'rgba(244, 240, 232, 0.22)'
    );
    centerSheen.addColorStop(1, 'rgba(235, 228, 214, 0)');
    ctx.fillStyle = centerSheen;
    ctx.fillRect(130, 0, 252, 512);

    // Subtle worn dusty tire-polished wheel tracks (natural Indian bazaar asphalt, no painted highway lanes!)
    ctx.fillStyle = isNight ? 'rgba(18, 19, 22, 0.22)' : 'rgba(84, 78, 70, 0.16)';
    ctx.fillRect(142, 0, 56, 512);
    ctx.fillRect(314, 0, 56, 512);
  } else {
    // Mountain ghat tarmac (Srisailam Hill Dam circuit)
    ctx.fillStyle = isNight ? '#1b202a' : '#2e3440';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 16000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = Math.floor(36 + Math.random() * 38);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Rubbered twin racing grooves
    const gradLeft = ctx.createLinearGradient(105, 0, 215, 0);
    gradLeft.addColorStop(0, 'rgba(12,14,18,0)');
    gradLeft.addColorStop(0.5, 'rgba(12,14,18,0.34)');
    gradLeft.addColorStop(1, 'rgba(12,14,18,0)');
    ctx.fillStyle = gradLeft;
    ctx.fillRect(105, 0, 110, 512);

    const gradRight = ctx.createLinearGradient(297, 0, 407, 0);
    gradRight.addColorStop(0, 'rgba(12,14,18,0)');
    gradRight.addColorStop(0.5, 'rgba(12,14,18,0.34)');
    gradRight.addColorStop(1, 'rgba(12,14,18,0)');
    ctx.fillStyle = gradRight;
    ctx.fillRect(297, 0, 110, 512);

    // Bright white outer track limit lines
    ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
    ctx.fillRect(14, 0, 12, 512);
    ctx.fillRect(486, 0, 12, 512);

    ctx.fillStyle = isNight ? 'rgba(245, 158, 11, 0.72)' : 'rgba(241, 245, 249, 0.48)';
    for (let y = 0; y < 512; y += 64) {
      ctx.fillRect(252, y + 6, 8, 32);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createSidewalkTexture(maxAniso: number, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  // Weathered Indian old-city dusty grey-beige concrete sidewalk & stone curb slabs
  ctx.fillStyle = isNight ? '#3c3935' : '#9c9488';
  ctx.fillRect(0, 0, 256, 256);

  // Uneven weathered concrete pavement blocks with dusty mortar seams
  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    const off = (row % 2) * 24;
    for (let col = -1; col < 6; col++) {
      const x = col * 52 + off;
      const shade = ((row * 9 + col * 11) & 3) * 6;
      ctx.fillStyle = isNight
        ? `rgb(${58 + shade},${55 + shade},${50 + shade})`
        : `rgb(${160 - shade},${152 - shade},${140 - shade})`;
      ctx.fillRect(x + 2, y + 2, 48, 28);
    }
  }
  for (let i = 0; i < 2800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,248,236,0.08)' : 'rgba(38,32,26,0.10)';
    ctx.fillRect(x, y, 2, 2);
  }
  // Worn concrete kerbstone lip along street gutter
  ctx.fillStyle = isNight ? '#57534e' : '#b8b0a2';
  ctx.fillRect(0, 0, 24, 256);
  ctx.fillStyle = isNight ? '#262320' : '#736b60';
  ctx.fillRect(24, 0, 4, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createTireBarrierTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Neutral bright base so per-instance colors (Red, White, Matte Black Rubber) tint cleanly
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle moulded rubber tread ribs & sidewall grooves around the torus circumference
  for (let y = 0; y < 256; y += 16) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
    ctx.fillRect(0, y, 256, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(0, y + 4, 256, 2);
  }

  // Diagonal kart-tire tread blocks along the central crown band
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  for (let x = -32; x < 288; x += 22) {
    for (let y = 76; y < 180; y += 20) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 12, y + 7);
      ctx.lineTo(x + 12, y + 14);
      ctx.lineTo(x, y + 7);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Fine rubber grain & subtle trackside tire-scuff weathering
  for (let i = 0; i < 2200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle = Math.random() > 0.55 ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

function createOffroadDirtBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  // Sculpted tire-rut troughs (darker = indented ruts, lighter = loose berm ridges)
  const ruts = [58, 98, 158, 198];
  for (const cx of ruts) {
    const g = ctx.createLinearGradient(cx - 22, 0, cx + 22, 0);
    g.addColorStop(0, 'rgba(180,180,180,0)');
    g.addColorStop(0.22, 'rgba(195,195,195,0.45)');
    g.addColorStop(0.5, 'rgba(42,42,42,0.65)');
    g.addColorStop(0.78, 'rgba(195,195,195,0.45)');
    g.addColorStop(1, 'rgba(180,180,180,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 22, 0, 44, 256);
  }

  // Coarse dirt gravel & pebble micro-relief
  for (let i = 0; i < 8500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = Math.floor(60 + Math.random() * 140);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCementBarrierTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Neutral bright raw-concrete base so per-instance Red & White colors tint authentically matte
  ctx.fillStyle = '#e2e0da';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal concrete pour/formwork bands & micro-pitting
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = 'rgba(30, 28, 26, 0.08)';
    ctx.fillRect(0, y, 256, 3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.fillRect(0, y + 3, 256, 2);
  }

  // Coarse raw cement aggregate speckles & weathered trowel marks
  for (let i = 0; i < 5200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = Math.random();
    ctx.fillStyle =
      r < 0.5
        ? 'rgba(44, 42, 40, 0.14)'
        : r < 0.85
        ? 'rgba(255, 255, 255, 0.12)'
        : 'rgba(112, 84, 58, 0.16)';
    ctx.fillRect(x, y, r > 0.85 ? 3 : 2, 2);
  }

  // Dusty ochre dirt kick-up weathering along the lower footing edge
  const dustGrad = ctx.createLinearGradient(0, 190, 0, 256);
  dustGrad.addColorStop(0, 'rgba(128, 88, 54, 0)');
  dustGrad.addColorStop(1, 'rgba(116, 78, 46, 0.38)');
  ctx.fillStyle = dustGrad;
  ctx.fillRect(0, 190, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createJumpRoadMarkingTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Transparent background so the sculpted sandy dirt / road surface & tire ruts show right through!
  ctx.clearRect(0, 0, 256, 512);

  // Subtle painted yellow/white directional launch chevrons sprayed onto the jump face
  for (let y = 88; y < 445; y += 98) {
    // Soft dark road-paint shadow outline for crisp sunlight contrast
    ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
    ctx.beginPath();
    ctx.moveTo(46, y + 40);
    ctx.lineTo(128, y - 16);
    ctx.lineTo(210, y + 40);
    ctx.lineTo(210, y + 66);
    ctx.lineTo(128, y + 10);
    ctx.lineTo(46, y + 66);
    ctx.closePath();
    ctx.fill();

    // Vivid weathered yellow motorsport chevron paint
    ctx.fillStyle = y % 196 === 88 ? 'rgba(255, 208, 20, 0.84)' : 'rgba(255, 245, 210, 0.76)';
    ctx.beginPath();
    ctx.moveTo(52, y + 36);
    ctx.lineTo(128, y - 10);
    ctx.lineTo(204, y + 36);
    ctx.lineTo(204, y + 58);
    ctx.lineTo(128, y + 12);
    ctx.lineTo(52, y + 58);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle dashed launch-crest warning stripe near the takeoff lip (top edge v=0)
  for (let x = 24; x < 232; x += 28) {
    ctx.fillStyle = (x / 28) % 2 === 0 ? 'rgba(255, 208, 20, 0.85)' : 'rgba(229, 37, 43, 0.82)';
    ctx.fillRect(x, 12, 20, 18);
  }

  // Light gravel/dust weathering speckle across the paint so it looks naturally driven-over!
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 512;
    ctx.fillStyle = `rgba(0,0,0,${0.18 + Math.random() * 0.35})`;
    ctx.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createJumpArchTexture(maxAniso: number, text = 'JUMP ZONE'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0B1424';
  ctx.fillRect(0, 0, 512, 128);

  // Diagonal yellow/black warning bands on left & right edges
  ctx.fillStyle = '#FFD014';
  for (let i = -2; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 22, 0);
    ctx.lineTo(i * 22 + 12, 0);
    ctx.lineTo(i * 22 - 14, 128);
    ctx.lineTo(i * 22 - 26, 128);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(410 + i * 22, 0);
    ctx.lineTo(422 + i * 22, 0);
    ctx.lineTo(396 + i * 22, 128);
    ctx.lineTo(384 + i * 22, 128);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#E5252B';
  ctx.fillRect(96, 8, 320, 12);
  ctx.fillStyle = '#FFD014';
  ctx.fillRect(96, 108, 320, 12);

  ctx.fillStyle = '#FFD014';
  ctx.font = 'italic 900 50px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`▲ ${text} ▲`, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createDiversionSignTexture(
  maxAniso: number,
  leftText: string,
  rightText: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0B1424';
  ctx.fillRect(0, 0, 512, 192);

  // Outer high-visibility yellow border
  ctx.strokeStyle = '#FFD014';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 182);

  // Top header ribbon
  ctx.fillStyle = '#E5252B';
  ctx.fillRect(10, 10, 492, 46);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'italic 900 28px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SPLIT DIVERSION — CHOOSE LANE', 256, 34);

  // Center vertical divider
  ctx.fillStyle = '#FFD014';
  ctx.fillRect(253, 56, 6, 126);

  // Left lane callout (◄)
  ctx.fillStyle = '#FFD014';
  ctx.font = 'italic 900 44px "Chakra Petch", sans-serif';
  ctx.fillText(`◄ ${leftText}`, 130, 124);

  // Right lane callout (►)
  ctx.fillStyle = '#38BDF8';
  ctx.fillText(`${rightText} ►`, 382, 124);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCornerChevronTexture(
  maxAniso: number,
  dir: -1 | 1,
  variant: 'default' | 'area83' = 'default'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  if (variant === 'area83') {
    // Area 83 Rally Board: Bright yellow backing with bold red corner arrows (>>)
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#991B1B';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 120);
    ctx.fillStyle = '#DC2626';
  } else {
    // Vivid motorsport black-and-yellow reflective corner arrow board
    ctx.fillStyle = '#0B1220';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#E5252B';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 120);
    ctx.fillStyle = '#FFD014';
  }

  const offsets = [42, 128, 214];
  for (const cx of offsets) {
    ctx.beginPath();
    if (dir > 0) {
      // Right-pointing chevron >
      ctx.moveTo(cx - 24, 20);
      ctx.lineTo(cx + 8, 20);
      ctx.lineTo(cx + 34, 64);
      ctx.lineTo(cx + 8, 108);
      ctx.lineTo(cx - 24, 108);
      ctx.lineTo(cx + 2, 64);
    } else {
      // Left-pointing chevron <
      ctx.moveTo(cx + 24, 20);
      ctx.lineTo(cx - 8, 20);
      ctx.lineTo(cx - 34, 64);
      ctx.lineTo(cx - 8, 108);
      ctx.lineTo(cx + 24, 108);
      ctx.lineTo(cx - 2, 64);
    }
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createHazardStripeTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFD014';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#0F172A';
  for (let i = -128; i < 256; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 16, 0);
    ctx.lineTo(i - 112, 128);
    ctx.lineTo(i - 128, 128);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCrosswalkTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  for (let x = 22; x < 490; x += 48) {
    ctx.fillRect(x, 12, 28, 104);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createKerbTexture(maxAniso: number): THREE.CanvasTexture {
  // Crisp motorsport Red & White border strips so speed-reduction border is unmistakable
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const stripes = 4;
  const h = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#E12D2D' : '#F8FAFC';
    ctx.fillRect(0, i * h, 64, h);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(0, 0, 5, 256);
  ctx.fillRect(59, 0, 5, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createBollardTexture(maxAniso: number): THREE.CanvasTexture {
  // Iconic white roadside marker post with bright red middle band & warm yellow-orange top cap
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, 64, 128);
  // Golden-amber top band
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(0, 0, 64, 16);
  // Crisp red center reflective band
  ctx.fillStyle = '#E12D2D';
  ctx.fillRect(0, 44, 64, 34);
  // Subtle base dirt shadow
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, 114, 64, 14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createMudBorderTexture(maxAniso: number, trackId: TrackId, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Distinct damp earth/mud shoulder bordering the red-and-white kerbs
  ctx.fillStyle = isNight
    ? '#332316'
    : trackId === 'offroad-track'
    ? '#6c4d32'
    : '#5b432e';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = Math.random();
    ctx.fillStyle =
      r < 0.42
        ? 'rgba(46, 30, 16, 0.45)'
        : r < 0.78
        ? 'rgba(128, 96, 62, 0.38)'
        : 'rgba(164, 132, 92, 0.28)';
    ctx.fillRect(x, y, 4, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCheckeredTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = 256 / cols;
  const rh = 64 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#F8FAFC' : '#0F172A';
      ctx.fillRect(c * cw, r * rh, cw, rh);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createGroundTexture(timeOfDay: TimeOfDay, trackId: TrackId, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const isNight = timeOfDay === 'night';
  const isEvening = timeOfDay === 'evening';

  if (trackId === 'city-track') {
    // Historic Italian stone piazza & warm travertine courtyard blocks
    ctx.fillStyle = isNight ? '#282524' : isEvening ? '#8c7a65' : '#a89984';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = isNight ? 'rgba(168,162,158,0.14)' : 'rgba(68,56,44,0.18)';
    ctx.lineWidth = 4;
    for (let g = 0; g < 512; g += 64) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(512, g);
      ctx.stroke();
    }
    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,248,232,0.07)' : 'rgba(28,20,14,0.08)';
      ctx.fillRect(x, y, 3, 3);
    }
  } else if (trackId === 'offroad-track') {
    // Area 83 Sunlit Woodland Floor: rich olive-moss forest turf mottled with warm ochre dirt & golden sun dappled undergrowth
    ctx.fillStyle = isNight ? '#1b2b18' : isEvening ? '#4b5a25' : '#4f6d29';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 520; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const rad = 12 + Math.random() * 34;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      const r = i % 3;
      ctx.fillStyle =
        r === 0
          ? isNight
            ? 'rgba(42, 64, 30, 0.24)'
            : 'rgba(118, 146, 48, 0.26)'
          : r === 1
          ? isNight
            ? 'rgba(18, 30, 14, 0.28)'
            : 'rgba(44, 72, 24, 0.28)'
          : isNight
          ? 'rgba(64, 48, 30, 0.22)'
          : 'rgba(154, 114, 64, 0.24)';
      ctx.fill();
    }

    for (let i = 0; i < 6200; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = Math.random();
      if (r > 0.72) {
        ctx.fillStyle = isNight ? 'rgba(62, 84, 38, 0.24)' : 'rgba(152, 174, 62, 0.28)';
      } else if (r > 0.32) {
        ctx.fillStyle = isNight ? 'rgba(14, 24, 12, 0.28)' : 'rgba(38, 62, 22, 0.26)';
      } else {
        ctx.fillStyle = isNight ? 'rgba(72, 52, 34, 0.24)' : 'rgba(176, 126, 74, 0.26)';
      }
      ctx.fillRect(x, y, 3, 4);
    }
  } else if (trackId === 'hill-track') {
    // Shiradi Hill Circuit Western Ghats Rainforest Floor: deep emerald moss, rich jungle undergrowth & damp dark basalt earth
    ctx.fillStyle = isNight ? '#112217' : isEvening ? '#224424' : '#265326';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 620; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const rad = 10 + Math.random() * 32;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      const r = i % 3;
      ctx.fillStyle =
        r === 0
          ? isNight
            ? 'rgba(24, 52, 28, 0.28)'
            : 'rgba(56, 114, 42, 0.28)'
          : r === 1
          ? isNight
            ? 'rgba(10, 24, 15, 0.34)'
            : 'rgba(20, 54, 24, 0.34)'
          : isNight
          ? 'rgba(34, 36, 30, 0.24)'
          : 'rgba(74, 88, 46, 0.24)';
      ctx.fill();
    }

    for (let i = 0; i < 6600; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = Math.random();
      if (r > 0.72) {
        ctx.fillStyle = isNight ? 'rgba(36, 74, 38, 0.25)' : 'rgba(92, 148, 52, 0.26)';
      } else if (r > 0.3) {
        ctx.fillStyle = isNight ? 'rgba(9, 20, 12, 0.3)' : 'rgba(18, 44, 20, 0.3)';
      } else {
        ctx.fillStyle = isNight ? 'rgba(40, 38, 34, 0.24)' : 'rgba(72, 68, 58, 0.22)';
      }
      ctx.fillRect(x, y, 3, 4);
    }
  } else {
    // Vibrant sunlit meadow grass fallback
    ctx.fillStyle = isNight ? '#1b3522' : isEvening ? '#4c8e2b' : '#58b431';
    ctx.fillRect(0, 0, 512, 512);

    // Soft dappled meadow grass swatches
    for (let i = 0; i < 480; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const rad = 10 + Math.random() * 28;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle =
        i % 2 === 0
          ? isNight
            ? 'rgba(42, 82, 46, 0.22)'
            : 'rgba(116, 206, 58, 0.24)'
          : isNight
          ? 'rgba(14, 34, 20, 0.25)'
          : 'rgba(56, 134, 34, 0.22)';
      ctx.fill();
    }

    // Stylized grass blades & subtle yellow wildflower accents
    for (let i = 0; i < 5500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = Math.random();
      if (r > 0.985 && !isNight) {
        ctx.fillStyle = 'rgba(250, 224, 72, 0.85)';
        ctx.fillRect(x, y, 3, 3);
      } else if (r > 0.5) {
        ctx.fillStyle = isNight ? 'rgba(60, 108, 62, 0.22)' : 'rgba(136, 218, 68, 0.28)';
        ctx.fillRect(x, y, 3, 5);
      } else {
        ctx.fillStyle = isNight ? 'rgba(10, 24, 14, 0.25)' : 'rgba(46, 120, 28, 0.24)';
        ctx.fillRect(x, y, 3, 5);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  tex.anisotropy = maxAniso;
  return tex;
}

function createApexGantryTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#141E30';
  ctx.fillRect(0, 0, 512, 128);

  // Left and right bold checkered wing squares (matching Level Complete gantry art!)
  const sq = 22;
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#F8FAFC' : '#0F172A';
      ctx.fillRect(c * sq, r * sq, sq, sq);
      ctx.fillRect(512 - (c + 1) * sq, r * sq, sq, sq);
    }
  }

  // Yellow bottom speed trim bar
  ctx.fillStyle = '#FFD014';
  ctx.fillRect(92, 110, 328, 10);

  // Crisp bold italic RUSH LINE lettering in center
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'italic 900 58px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RUSH LINE', 256, 60);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createArea83StartArchTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  // Matte-charcoal Area 83 rally gantry banner with vibrant red top/bottom stripes & checkered shoulder wings
  ctx.fillStyle = '#11161F';
  ctx.fillRect(0, 0, 512, 128);

  // Top & bottom bold motorsport crimson trim bars
  ctx.fillStyle = '#DC2626';
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 114, 512, 14);

  // Left and right high-contrast checkered wing blocks
  const sq = 20;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#F8FAFC' : '#0F172A';
      ctx.fillRect(c * sq, 14 + r * sq, sq, sq);
      ctx.fillRect(512 - (c + 1) * sq, 14 + r * sq, sq, sq);
    }
  }

  // Crisp bold white START / FINISH lettering
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 44px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('START / FINISH', 256, 65);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createShiradiStartArchTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  // Deep crimson & charcoal Srisailam Dam & Nallamala Ghat START / FINISH gantry banner with checkered wings
  ctx.fillStyle = '#7F1D1D';
  ctx.fillRect(0, 0, 512, 128);

  // Top & bottom crisp charcoal-and-gold trim bars
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, 512, 16);
  ctx.fillRect(0, 112, 512, 16);
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(0, 14, 512, 4);
  ctx.fillRect(0, 110, 512, 4);

  // Left and right black-and-white checkered wing blocks
  const sq = 22;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#F8FAFC' : '#0B1120';
      ctx.fillRect(c * sq, 20 + r * sq, sq, sq);
      ctx.fillRect(512 - (c + 1) * sq, 20 + r * sq, sq, sq);
    }
  }

  // Crisp bold white SRISAILAM DAM / START-FINISH lettering
  ctx.fillStyle = '#FACC15';
  ctx.font = '800 18px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SRISAILAM DAM GHAT', 256, 42);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 34px "Chakra Petch", sans-serif';
  ctx.fillText('START / FINISH', 256, 80);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

type CityFacadeVariant = 'bazaar-cream' | 'bazaar-terracotta' | 'bazaar-stone' | 'bazaar-ochre';

function createCityFacadeTexture(
  variant: CityFacadeVariant,
  isNight: boolean,
  maxAniso: number
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = 256;
  emCanvas.height = 512;
  const eCtx = emCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 512);

  // Authentic Old-City Indian Bazaar Commercial Building Palette (directly matching reference photo!)
  const wallColor =
    variant === 'bazaar-cream'
      ? isNight
        ? '#4f4a3c'
        : '#d9d0b4' // Warm sunlit cream/pale yellow plaster
      : variant === 'bazaar-terracotta'
      ? isNight
        ? '#582522'
        : '#bd4534' // Crimson-terracotta commercial pilasters like right/left foreground buildings!
      : variant === 'bazaar-stone'
      ? isNight
        ? '#393d3f'
        : '#9ea29e' // Weathered aged grey concrete heritage building!
      : isNight
      ? '#594524'
      : '#cfa258'; // Warm golden-ochre heritage commercial facade

  const frameAccent =
    variant === 'bazaar-cream'
      ? isNight
        ? '#6b3620'
        : '#c96838' // Burnt-orange projecting frame accent (photo left!)
      : variant === 'bazaar-terracotta'
      ? isNight
        ? '#4d463c'
        : '#dcd4c4'
      : variant === 'bazaar-stone'
      ? isNight
        ? '#2c3236'
        : '#737975'
      : isNight
      ? '#26384e'
      : '#3b648f';

  ctx.fillStyle = wallColor;
  ctx.fillRect(0, 0, 256, 512);

  // Authentic monsoon plaster weathering, vertical water streaks & aged concrete patina
  for (let i = 0; i < 64; i++) {
    ctx.fillStyle = i % 3 === 0 ? 'rgba(30,28,24,0.10)' : 'rgba(255,250,238,0.06)';
    ctx.fillRect((i * 41) % 240, (i * 59) % 380, 18 + (i % 4) * 9, 26 + (i % 3) * 18);
  }
  for (let s = 0; s < 14; s++) {
    ctx.fillStyle = 'rgba(28,30,26,0.11)';
    ctx.fillRect((s * 19) % 248, 10, 4, 58 + (s % 5) * 16);
  }

  // Stepped architectural concrete floor cornices, vertical pilasters & upper parapet molding
  ctx.fillStyle = frameAccent;
  ctx.fillRect(0, 0, 256, 20);
  ctx.fillRect(0, 0, 14, 362);
  ctx.fillRect(242, 0, 14, 362);
  ctx.fillRect(0, 174, 256, 14);
  ctx.fillRect(0, 344, 256, 16);
  // Subtle dark shadow lip beneath each concrete chajja floor band
  ctx.fillStyle = 'rgba(18,16,14,0.34)';
  ctx.fillRect(0, 20, 256, 6);
  ctx.fillRect(0, 188, 256, 6);
  ctx.fillRect(0, 360, 256, 8);

  // Upper 2 stories: Recessed Indian old-city metal-grille windows, wooden shutters & concrete chajja ledges
  for (const rowY of [44, 208]) {
    for (let c = 0; c < 3; c++) {
      const wx = 26 + c * 74;
      // Projecting concrete sunshade (chajja) over each window
      ctx.fillStyle = isNight ? '#3c3a36' : '#c6bfb0';
      ctx.fillRect(wx - 8, rowY - 10, 62, 9);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(wx - 6, rowY - 1, 58, 5);

      // Painted window surround
      ctx.fillStyle = frameAccent;
      ctx.fillRect(wx - 3, rowY + 2, 52, 82);

      // Recessed window interior (cool blue-grey daytime shadow or warm tube-lit office/flat)
      const lit = (c + rowY) % 3 !== 0;
      ctx.fillStyle = lit
        ? isNight
          ? '#fde68a'
          : '#d6e3ea'
        : isNight
        ? '#141923'
        : '#2d353c';
      ctx.fillRect(wx + 2, rowY + 6, 42, 72);
      if (lit && isNight) {
        eCtx.fillStyle = '#f59e0b';
        eCtx.fillRect(wx + 2, rowY + 6, 42, 72);
      }

      // Vertical & horizontal steel security grill bars
      ctx.fillStyle = '#1f252c';
      for (let gx = wx + 10; gx <= wx + 36; gx += 8) {
        ctx.fillRect(gx, rowY + 6, 2, 72);
      }
      ctx.fillRect(wx + 2, rowY + 40, 42, 3);
    }
  }

  // Ground floor: Authentic Indian Market Shopfront Fascia Board + Open Shop Alcove & Corrugated Metal Shutter!
  ctx.fillStyle = isNight ? '#2a2a2c' : '#807d78';
  ctx.fillRect(0, 368, 256, 144);

  const fasciaBg =
    variant === 'bazaar-cream'
      ? '#1d4ed8'
      : variant === 'bazaar-terracotta'
      ? '#fef9e7'
      : variant === 'bazaar-stone'
      ? '#b91c1c'
      : '#111827';
  const fasciaFg =
    variant === 'bazaar-cream'
      ? '#fde047'
      : variant === 'bazaar-terracotta'
      ? '#b91c1c'
      : variant === 'bazaar-stone'
      ? '#fef08a'
      : '#facc15';
  const fasciaText =
    variant === 'bazaar-cream'
      ? 'SHREE SILVER'
      : variant === 'bazaar-terracotta'
      ? 'PATEL JEWELLERS'
      : variant === 'bazaar-stone'
      ? 'JANTA TEXTILES'
      : 'RATHORE EMPORIUM';

  // Painted commercial shop fascia signboard across ground-floor storefront
  ctx.fillStyle = fasciaBg;
  ctx.fillRect(10, 372, 236, 36);
  ctx.strokeStyle = fasciaFg;
  ctx.lineWidth = 3;
  ctx.strokeRect(13, 375, 230, 30);
  ctx.fillStyle = fasciaFg;
  ctx.font = 'bold 17px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fasciaText, 128, 391);
  if (isNight) {
    eCtx.fillStyle = '#d97706';
    eCtx.fillRect(14, 376, 228, 28);
  }

  // Left Bay: Bright Fluorescent-Lit Open Market Shop Stall
  ctx.fillStyle = isNight ? '#fef3c7' : '#e5dec9';
  ctx.fillRect(18, 414, 102, 96);
  ctx.fillStyle = isNight ? '#1f2937' : '#4a463f';
  ctx.fillRect(24, 466, 90, 44); // shop counter & shelves
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(28, 444, 20, 18);
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(54, 444, 24, 18);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(84, 444, 22, 18);
  eCtx.fillStyle = isNight ? '#fcd34d' : '#574a28';
  eCtx.fillRect(22, 418, 94, 44);

  // Right Bay: Ribbed Grey Corrugated Metal Roll-Down Shop Shutter
  ctx.fillStyle = isNight ? '#333942' : '#7b828a';
  ctx.fillRect(134, 414, 104, 96);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let sy = 420; sy < 508; sy += 8) {
    ctx.fillRect(134, sy, 104, 2);
  }
  ctx.fillStyle = '#1e242c';
  ctx.fillRect(134, 414, 104, 12); // shutter roll box

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = maxAniso;

  return { map, emissiveMap };
}

/**
 * Tall Projecting Vertical Indian Bazaar Shop Signboard (KENVI / SHIVAM ART / HINGLAJ / MASTER style from photo!)
 */
function createBazaarVerticalSignTexture(
  letters: string[],
  bgHex: string,
  fgHex: string,
  borderHex: string,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 128, 384);

  // Subtle sun-weathered surface gradient
  const grad = ctx.createLinearGradient(0, 0, 128, 384);
  grad.addColorStop(0, 'rgba(255,255,255,0.10)');
  grad.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 384);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(5, 5, 118, 374);

  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const count = Math.max(1, letters.length);
  const padY = 34;
  const stepY = (384 - padY * 2) / count;
  const fontSize = Math.min(54, Math.floor(stepY * 0.78));
  ctx.font = `900 ${fontSize}px sans-serif`;
  for (let i = 0; i < count; i++) {
    ctx.fillText(letters[i], 64, padY + stepY * (i + 0.5));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Blue-and-White Municipal Curbside Street Board (like the iconic A.M.C. civic sign in the photo foreground!)
 */
function createMunicipalSignTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#dde5ee';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 18, 256);
  ctx.fillRect(238, 0, 18, 256);
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 236, 236);

  // Circular civic crest emblem at top
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(128, 84, 48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 84, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#475569';
  ctx.fillRect(114, 68, 28, 32);

  // Bold civic lettering
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OLD CITY', 128, 166);
  ctx.font = '900 44px sans-serif';
  ctx.fillText('A.M.C.', 128, 214);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createStadiumCrowdTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  // Concrete bleacher risers
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 128);

  const seatColors = ['#E5252B', '#FFD014', '#2563EB', '#F8FAFC', '#F97316', '#10B981', '#38BDF8'];
  for (let row = 0; row < 10; row++) {
    const ry = row * 12.8;
    // Concrete step shadow
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, ry, 256, 3);
    // Colored stadium seats & seated fans
    for (let col = 0; col < 32; col++) {
      // Leave crisp concrete aisle stairway gaps at col 0 and col 16
      if (col === 0 || col === 16) {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(col * 8, ry + 1, 8, 11);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(col * 8, ry + 1, 2, 11);
        continue;
      }
      ctx.fillStyle = seatColors[(row * 13 + col * 19) % seatColors.length];
      ctx.fillRect(col * 8 + 1, ry + 4, 6, 7);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createStadiumJumbotronTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 512, 256);
  bg.addColorStop(0, '#091124');
  bg.addColorStop(1, '#152547');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  // Top red/gold racing banner header
  ctx.fillStyle = '#E5252B';
  ctx.fillRect(0, 0, 512, 54);
  ctx.fillStyle = '#FFD014';
  ctx.fillRect(0, 54, 512, 6);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'italic 900 32px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RUSH LINE STADIUM GP', 256, 29);

  // Live Race Leaderboard Graphic
  const rows = [
    { pos: '1ST', name: 'LIVE ARENA', gap: 'LEADER', col: '#FFD014' },
    { pos: '2ND', name: 'FULL THROTTLE', gap: '+0.42s', col: '#38BDF8' },
    { pos: '3RD', name: 'CHAMPIONSHIP', gap: '+1.18s', col: '#FB923C' },
  ];
  rows.forEach((r, idx) => {
    const y = 84 + idx * 52;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(24, y, 464, 40);
    ctx.fillStyle = r.col;
    ctx.fillRect(24, y, 10, 40);
    ctx.font = '900 22px "Chakra Petch", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(r.pos, 48, y + 21);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(r.name, 128, y + 21);
    ctx.fillStyle = r.col;
    ctx.textAlign = 'right';
    ctx.fillText(r.gap, 470, y + 21);
  });

  // Outer LED frame
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 250);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function buildRibbonGeometry(
  samples: SplineSample[],
  leftOffset: number,
  rightOffset: number,
  yOffset: number,
  vRepeatPerMeter: number,
  totalLength: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const s = samples[i % count];
    const dist = (i / count) * totalLength;
    const vCoord = dist * vRepeatPerMeter;

    const lx = s.pos.x + s.right.x * leftOffset;
    const ly = s.pos.y + yOffset;
    const lz = s.pos.z + s.right.z * leftOffset;

    const rx = s.pos.x + s.right.x * rightOffset;
    const ry = s.pos.y + yOffset;
    const rz = s.pos.z + s.right.z * rightOffset;

    positions.push(lx, ly, lz, rx, ry, rz);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, vCoord, 1, vCoord);
  }

  // Winding order (a, b, c) and (b, d, c) faces +Y upward (CCW viewed from above)
  for (let i = 0; i < count; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c);
    indices.push(b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-column subdivided ribbon builder that sculpts seamless jump crests directly into
 * the road, kerb, and dirt shoulder geometry itself (zero separate floating boxes!).
 */
function buildSculptedRibbonGeometry(
  samples: SplineSample[],
  leftOffset: number,
  rightOffset: number,
  yOffset: number,
  vRepeatPerMeter: number,
  totalLength: number,
  latSegs: number,
  longSubSteps: number,
  extraHeightAt: (sampleFloatIdx: number, lateral: number) => number
): THREE.BufferGeometry {
  const count = samples.length;
  const totalRows = count * longSubSteps;
  const cols = latSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let row = 0; row <= totalRows; row++) {
    const fIdx = row / longSubSteps;
    const i0 = Math.floor(fIdx) % count;
    const i1 = (i0 + 1) % count;
    const frac = fIdx - Math.floor(fIdx);
    const s0 = samples[i0];
    const s1 = samples[i1];

    const px = s0.pos.x + (s1.pos.x - s0.pos.x) * frac;
    const py = s0.pos.y + (s1.pos.y - s0.pos.y) * frac;
    const pz = s0.pos.z + (s1.pos.z - s0.pos.z) * frac;
    let rx = s0.right.x + (s1.right.x - s0.right.x) * frac;
    let rz = s0.right.z + (s1.right.z - s0.right.z) * frac;
    const rLen = Math.hypot(rx, rz) || 1;
    rx /= rLen;
    rz /= rLen;

    const dist = (row / totalRows) * totalLength;
    const vCoord = dist * vRepeatPerMeter;

    for (let c = 0; c <= latSegs; c++) {
      const u = c / latSegs;
      const lat = leftOffset + (rightOffset - leftOffset) * u;
      const extraY = extraHeightAt(fIdx % count, lat);
      positions.push(px + rx * lat, py + yOffset + extraY, pz + rz * lat);
      uvs.push(u, vCoord);
    }
  }

  for (let row = 0; row < totalRows; row++) {
    for (let c = 0; c < latSegs; c++) {
      const a = row * cols + c;
      const b = a + 1;
      const cIdx = (row + 1) * cols + c;
      const d = cIdx + 1;
      indices.push(a, b, cIdx, b, d, cIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildGuardrailGeometry(
  samples: SplineSample[],
  lateralOffset: number,
  height: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const s = samples[i % count];
    const x = s.pos.x + s.right.x * lateralOffset;
    const y = s.pos.y;
    const z = s.pos.z + s.right.z * lateralOffset;
    const u = i / 4;

    positions.push(x, y, z, x, y + height, z);
    uvs.push(u, 0, u, 1);
  }

  for (let i = 0; i < count; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Variable-width ribbon builder used by City Track so boulevards seamlessly narrow
 * into thrilling tight small-street alleyways and widen back out into avenues.
 */
function buildVariableRibbonGeometry(
  samples: SplineSample[],
  leftOffsetAt: (idx: number) => number,
  rightOffsetAt: (idx: number) => number,
  yOffset: number,
  vRepeatPerMeter: number,
  totalLength: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const idx = i % count;
    const s = samples[idx];
    const dist = (i / count) * totalLength;
    const vCoord = dist * vRepeatPerMeter;
    const lOff = leftOffsetAt(idx);
    const rOff = rightOffsetAt(idx);

    positions.push(
      s.pos.x + s.right.x * lOff,
      s.pos.y + yOffset,
      s.pos.z + s.right.z * lOff,
      s.pos.x + s.right.x * rOff,
      s.pos.y + yOffset,
      s.pos.z + s.right.z * rOff
    );
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, vCoord, 1, vCoord);
  }

  for (let i = 0; i < count; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildVariableWallGeometry(
  samples: SplineSample[],
  lateralOffsetAt: (idx: number) => number,
  height: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const idx = i % count;
    const s = samples[idx];
    const lat = lateralOffsetAt(idx);
    const x = s.pos.x + s.right.x * lat;
    const y = s.pos.y;
    const z = s.pos.z + s.right.z * lat;
    const u = i / 4;

    positions.push(x, y, z, x, y + height, z);
    uvs.push(u, 0, u, 1);
  }

  for (let i = 0; i < count; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function getTrackSamples(trackId: TrackId): {
  curve: THREE.CatmullRomCurve3;
  samples: SplineSample[];
  length: number;
  minimapPoints: Array<{ x: number; z: number }>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  const pts = TRACK_CONTROL_POINTS[trackId].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
  const sampleCount = trackId === 'hill-track' ? 860 : trackId === 'offroad-track' ? 760 : 600;
  const up = new THREE.Vector3(0, 1, 0);
  const samples: SplineSample[] = [];
  const minimapPoints: Array<{ x: number; z: number }> = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    samples.push({ t, pos, tangent, right, curvature: 0 });

    if (i % 6 === 0) {
      minimapPoints.push({ x: pos.x, z: pos.z });
    }
    if (pos.x < minX) minX = pos.x;
    if (pos.x > maxX) maxX = pos.x;
    if (pos.z < minZ) minZ = pos.z;
    if (pos.z > maxZ) maxZ = pos.z;
  }

  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 4 + sampleCount) % sampleCount];
    const next = samples[(i + 4) % sampleCount];
    const dot = THREE.MathUtils.clamp(prev.tangent.dot(next.tangent), -1, 1);
    samples[i].curvature = Math.acos(dot);
  }

  return {
    curve,
    samples,
    length: curve.getLength(),
    minimapPoints,
    bounds: { minX, maxX, minZ, maxZ },
  };
}

export function buildTrackScene(
  trackId: TrackId,
  timeOfDay: TimeOfDay,
  maxAniso: number,
  lowPower = false
): BuiltTrack {
  const effectiveAniso = lowPower ? Math.min(maxAniso, 4) : maxAniso;
  const { curve, samples, length, minimapPoints, bounds } = getTrackSamples(trackId);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const isOffroad = trackId === 'offroad-track';
  const isHill = trackId === 'hill-track';
  const isCity = trackId === 'city-track';
  const isRiverside = false;
  const isStadium = false;
  const isGoKart = false;
  const isNight = timeOfDay === 'night';
  const isEvening = timeOfDay === 'evening';

  const poleColliders: TrackPoleCollider[] = [];
  const boxColliders: TrackBoxCollider[] = [];
  const breakables: BreakableProp[] = [];

  const registerBreakable = (
    kind: BreakableProp['kind'],
    x: number,
    y: number,
    z: number,
    groundY: number,
    rawParts: Array<{ mesh: THREE.InstancedMesh; instanceId: number; worldMatrix: THREE.Matrix4 }>
  ): number => {
    const invPivot = new THREE.Matrix4().makeTranslation(-x, -y, -z);
    const parts: BreakablePart[] = rawParts.map((rp) => {
      rp.mesh.frustumCulled = false;
      return {
        mesh: rp.mesh,
        instanceId: rp.instanceId,
        localMatrix: invPivot.clone().multiply(rp.worldMatrix),
      };
    });
    const id = breakables.length;
    breakables.push({
      id,
      kind,
      x,
      y,
      z,
      groundY,
      parts,
      knocked: false,
      settled: false,
      posX: x,
      posY: y,
      posZ: z,
      vx: 0,
      vy: 0,
      vz: 0,
      fallDirX: 0,
      fallDirZ: 1,
      tiltAngle: 0,
      tiltVel: 0,
      spinAngle: 0,
      spinVel: 0,
      bounceCount: 0,
    });
    return id;
  };

  const roadWidth = isCity ? 10.6 : isGoKart ? 12.6 : isStadium ? 18.2 : isOffroad ? 14.4 : isHill ? 14.8 : 16.5;
  const halfRoad = roadWidth * 0.5;
  const kerbWidth = isCity ? 0.45 : isOffroad ? 0.6 : isHill ? 1.65 : isGoKart ? 1.5 : 1.8;
  // Tight narrow Indian bazaar curb margin on City Track (buildings right next to road!); compact margins on Off-Road & Hill
  const runOffWidth = isCity ? 1.65 : isOffroad ? 1.8 : isHill ? 2.0 : isGoKart ? 3.0 : isStadium ? 3.4 : 3.8;
  const barrierOffset = halfRoad + kerbWidth + runOffWidth;

  // Dynamic narrow Indian bazaar street helpers (consistently narrow 10.6m -> 9.3m street, buildings hugging right next to road!)
  const cityHalfRoadAt = (idx: number): number => {
    if (!isCity) return halfRoad;
    const t = getCityStreetTightness(idx, samples.length);
    return halfRoad - t * 0.65; // 5.30m narrow bazaar street -> 4.65m extra-tight old-city lane
  };
  const cityBarrierOffsetAt = (idx: number): number => {
    if (!isCity) return barrierOffset;
    const t = getCityStreetTightness(idx, samples.length);
    return barrierOffset - t * 0.65; // 7.40m -> 6.75m building shopfront line right beside the narrow road!
  };

  // Dynamic Morning / Evening / Night lighting tuned to match the vivid sunlit alpine, Shiradi Western Ghats, golden Area 83 & Old-City Bazaar art style
  const skyColor = isNight
    ? 0x0a1328
    : isEvening
    ? 0xd97d4a
    : isCity
    ? 0xebe7dc
    : isOffroad
    ? 0x62b4eb
    : isHill
    ? 0x4ca4e6
    : 0x45aaf5;
  const fogColor = isNight
    ? 0x0e1a36
    : isEvening
    ? 0xe39460
    : isCity
    ? 0xe2ddd0
    : isOffroad
    ? 0xb7d4b4
    : isHill
    ? 0x9ec8cc
    : 0x7ec5f8;
  const fogDensity = isNight
    ? 0.0017
    : isEvening
    ? 0.0011
    : isCity
    ? 0.00125
    : isOffroad
    ? 0.00068
    : isHill
    ? 0.00072
    : 0.00078;
  const sunColor = isNight
    ? 0x9ab8f2
    : isEvening
    ? 0xffae5e
    : isCity
    ? 0xfff5e0
    : isOffroad
    ? 0xffe4b0
    : isHill
    ? 0xfff4d6
    : 0xfff8e6;
  const sunIntensity = isNight ? 1.25 : isEvening ? 2.55 : isCity ? 2.95 : isOffroad ? 3.2 : isHill ? 3.15 : 3.05;
  const sunPos = isNight
    ? new THREE.Vector3(-120, 120, -140)
    : isEvening
    ? new THREE.Vector3(210, 62, -165)
    : isCity
    ? new THREE.Vector3(110, 220, 95)
    : isOffroad
    ? new THREE.Vector3(135, 215, 145)
    : isHill
    ? new THREE.Vector3(165, 210, 125)
    : new THREE.Vector3(145, 200, 105);
  const hemiSky = isNight
    ? 0x334c80
    : isEvening
    ? 0xffd0a0
    : isCity
    ? 0xf4efe2
    : isOffroad
    ? 0xffe9c2
    : isHill
    ? 0xc4e8dc
    : 0x9cd8ff;
  const hemiGround = isCity
    ? isNight
      ? 0x26211e
      : 0x827768
    : isOffroad
    ? isNight
      ? 0x1e2618
      : isEvening
      ? 0x5c5328
      : 0x6d6934
    : isHill
    ? isNight
      ? 0x102116
      : isEvening
      ? 0x264824
      : 0x2b5c28
    : isNight
    ? 0x16261a
    : isEvening
    ? 0x4c682c
    : 0x4ea632;
  const hemiIntensity = isNight ? 0.72 : isEvening ? 0.92 : isHill ? 1.08 : 1.05;

  // Center of circuit for horizon mountains, clouds, and terrain framing
  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;

  // Deterministic rolling alpine meadow / Shiradi Western Ghats mountain & valley elevation function
  const coarseSamples: SplineSample[] = [];
  for (let i = 0; i < samples.length; i += 3) {
    coarseSamples.push(samples[i]);
  }

  // Srisailam Dam & Nallamala Two-Hill Gorge constants and analytic river centerline
  const SRISAILAM_DAM_Z = -175;
  const SRISAILAM_DAM_Y = 36.0;
  const SRISAILAM_BRIDGE_Z = -66;
  const SRISAILAM_BRIDGE_Y = 10.2;
  const SRISAILAM_RESERVOIR_Y = 30.8;
  const SRISAILAM_RIVER_Y = 1.8;

  const shiradiGorgeCenterX = (z: number): number =>
    z <= -160 ? 0 : Math.sin((z + 160) * 0.0082) * 18 - Math.max(0, z + 160) * 0.035;

  const isOnSrisailamDamSpan = (x: number, z: number): boolean =>
    Math.abs(z - SRISAILAM_DAM_Z) < 13 && Math.abs(x) < 115;

  const isOnSrisailamBridgeSpan = (x: number, z: number): boolean =>
    Math.abs(z - SRISAILAM_BRIDGE_Z) < 11 && Math.abs(x - shiradiGorgeCenterX(z)) < 57;

  const isOnSrisailamSpan = (x: number, z: number): boolean =>
    isOnSrisailamDamSpan(x, z) || isOnSrisailamBridgeSpan(x, z);

  const sampleTerrainHeight = (x: number, z: number): { y: number; distToTrack: number } => {
    let minSq = Infinity;
    let nearestY = 0;
    let weightSum = 0;
    let weightedYSum = 0;
    for (let i = 0; i < coarseSamples.length; i++) {
      const sp = coarseSamples[i].pos;
      // Do NOT pull terrain earth up beneath the elevated Srisailam Dam roadway or downstream river bridge!
      if (isHill && isOnSrisailamSpan(sp.x, sp.z)) continue;
      const dx = x - sp.x;
      const dz = z - sp.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minSq) {
        minSq = dSq;
        nearestY = sp.y;
      }
      // Smooth inverse-distance weight prevents sharp Voronoi cliff discontinuities between nearby elevated/low track legs
      const w = 1 / (dSq + 360);
      weightSum += w;
      weightedYSum += sp.y * w;
    }
    const dist = Math.sqrt(minSq);

    // City Track sits completely flat at urban street level (ZERO flyover embankment or rolling hills!)
    if (isCity) {
      return { y: -0.02, distToTrack: dist };
    }

    // Srisailam Dam & Two-Hill Nallamala Gorge Terrain:
    // Two steep lush forested hills (East +X & West -X) flanking a deep Krishna River gorge south of the dam,
    // and an elevated turquoise Srisailam Reservoir lake held behind/north of the concrete gravity dam!
    if (isHill) {
      const gorgeX = shiradiGorgeCenterX(z);
      const absGorge = Math.abs(x - gorgeX);
      const northOfDam = THREE.MathUtils.smoothstep(-z, 174, 188);
      const southOfDam = 1 - northOfDam;

      // Rolling organic Nallamala mountain folds
      const mountainNoise =
        Math.sin(x * 0.013 + 0.5) * Math.cos(z * 0.012 - 0.4) * 8.5 +
        Math.sin(x * 0.028 - z * 0.024) * 3.8 +
        Math.cos((x + z) * 0.017) * 2.9;

      // Base elevation on the two opposing Nallamala hills rising steeply away from the central canyon
      const smoothTrackY = weightSum > 0 ? weightedYSum / weightSum : 22;
      const hillSlopeRise =
        THREE.MathUtils.smoothstep(absGorge, 54, 160) * 36 +
        THREE.MathUtils.smoothstep(absGorge, 185, 420) * 38;
      const farRimRise = THREE.MathUtils.smoothstep(Math.hypot(x, z + 40), 420, 720) * 52;
      let naturalY = Math.max(8, smoothTrackY * 0.56) + hillSlopeRise * 0.65 + mountainNoise + farRimRise;

      // 1. Deep Downstream River Gorge (South of Srisailam Dam, z > -174): plunges down to -3.6m below RIVER_Y (1.8m)
      const inRiverChannelT = (1 - THREE.MathUtils.smoothstep(absGorge, 35, 68)) * southOfDam;
      // Stepped pebble/boulder shoal shelves along the lower canyon edges (matching reference photo!)
      const riverBankShelfT =
        (1 - THREE.MathUtils.smoothstep(absGorge, 50, 82)) * (1 - inRiverChannelT) * southOfDam;
      naturalY = THREE.MathUtils.lerp(naturalY, 5.2 + Math.sin(z * 0.03) * 1.1, riverBankShelfT * 0.68);
      naturalY = THREE.MathUtils.lerp(naturalY, -3.6, inRiverChannelT);

      // 2. High Srisailam Reservoir Basin (North of Dam, z < -182): submerged cleanly below RESERVOIR_Y (30.8m)
      // Broad scenic lake widening into forested Nallamala headlands in the north!
      const resHalfW = 122 + Math.max(0, -182 - z) * 0.28 + Math.sin(z * 0.009 + 0.4) * 36;
      const inReservoirT = (1 - THREE.MathUtils.smoothstep(absGorge, resHalfW - 44, resHalfW + 34)) * northOfDam;
      // Distant wooded headland peninsula jutting into the far northern reservoir (top-left of reference photo!)
      const farPeninsulaT =
        THREE.MathUtils.smoothstep(-z, 420, 560) * THREE.MathUtils.smoothstep(-x, 30, 180);
      const resFloorY = 18.5 + farPeninsulaT * 46;
      naturalY = THREE.MathUtils.lerp(naturalY, resFloorY, inReservoirT);

      // 3. Carve clean vertical clearance inside the central dam spillway footprint so no earth pokes out of the concrete face
      const inDamSpillwayZone =
        (1 - THREE.MathUtils.smoothstep(Math.abs(x), 94, 114)) *
        THREE.MathUtils.smoothstep(z, -182, -162) *
        (1 - THREE.MathUtils.smoothstep(z, -142, -118));
      naturalY = THREE.MathUtils.lerp(naturalY, -3.4, inDamSpillwayZone);

      // Flatten terrain smoothly right underneath grounded hillside road sections
      const roadClearance = 0.88;
      const flatZone = barrierOffset + 5.6;
      if (dist <= flatZone) {
        return { y: nearestY - roadClearance, distToTrack: dist };
      }

      const blend = THREE.MathUtils.clamp((dist - flatZone) / 36, 0, 1);
      const smoothBlend = blend * blend * (3 - 2 * blend);
      const finalY = THREE.MathUtils.lerp(nearestY - roadClearance, naturalY, smoothBlend);
      return { y: finalY, distToTrack: dist };
    }

    // Gentle stylized rolling meadow hills further away from the track (flatter for Stadium)
    const hillAmp = isStadium ? 0.45 : 3.8;
    const hills =
      Math.sin(x * 0.014 + 0.6) * Math.cos(z * 0.013 - 0.3) * hillAmp +
      Math.sin(x * 0.031 - z * 0.025) * (hillAmp * 0.35);

    // Extra vertical clearance under the road on Off-Road so coarse terrain quads NEVER poke through valleys!
    const roadClearance = isOffroad ? 0.85 : 0.32;
    const flatZone = barrierOffset + (isOffroad ? 6.5 : 3.5);
    if (dist <= flatZone) {
      return { y: nearestY - roadClearance, distToTrack: dist };
    }
    const blend = THREE.MathUtils.clamp((dist - flatZone) / 42, 0, 1);
    const smoothBlend = blend * blend * (3 - 2 * blend);
    const smoothTrackY = weightSum > 0 ? weightedYSum / weightSum : nearestY;
    const farBase = isStadium ? -0.35 : Math.max(-0.4, smoothTrackY * 0.46 + hills);
    const baseFade = THREE.MathUtils.lerp(nearestY - roadClearance, farBase, smoothBlend);
    return { y: baseFade, distToTrack: dist };
  };

  // Textures (capped anisotropy on mobile to reduce GPU memory bandwidth & heat)
  const roadTex = createRoadSurfaceTexture(trackId, effectiveAniso, timeOfDay);
  const kerbTex = createKerbTexture(effectiveAniso);
  const bollardTex = createBollardTexture(effectiveAniso);
  const mudTex = createMudBorderTexture(effectiveAniso, trackId, isNight);
  const checkerTex = createCheckeredTexture(effectiveAniso);
  const groundTex = createGroundTexture(timeOfDay, trackId, effectiveAniso);
  const gantryBannerTex = isOffroad
    ? createArea83StartArchTexture(effectiveAniso)
    : isHill
    ? createShiradiStartArchTexture(effectiveAniso)
    : createApexGantryTexture(effectiveAniso);
  disposables.push(roadTex, kerbTex, bollardTex, mudTex, checkerTex, groundTex, gantryBannerTex);

  // 1. Rolling Stylized Terrain (or flat concrete/asphalt metro block ground for City Track!)
  const groundSegs = isCity
    ? 12
    : lowPower
    ? isHill
      ? 110
      : isOffroad
      ? 96
      : 64
    : isHill
    ? 180
    : isOffroad
    ? 160
    : 96;
  const groundGeo = new THREE.PlaneGeometry(1800, 1800, groundSegs, groundSegs);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  const groundStride = groundSegs + 1;
  const groundHeights = new Float32Array(gPos.count);
  for (let i = 0; i < gPos.count; i++) {
    const wx = gPos.getX(i) + centerX;
    const wz = gPos.getZ(i) + centerZ;
    const { y } = sampleTerrainHeight(wx, wz);
    gPos.setY(i, y);
    groundHeights[i] = y;
  }
  gPos.needsUpdate = true;
  groundGeo.computeVertexNormals();

  // Exact O(1) barycentric triangle height query matching Three.js PlaneGeometry triangles 100% identically!
  // Eliminates any discrepancy between coarse terrain triangles and prop/car ground placement from any camera angle.
  const sampleMeshGroundY = (wx: number, wz: number): number => {
    if (isCity) return -0.02;
    const gx = THREE.MathUtils.clamp(((wx - centerX + 900) / 1800) * groundSegs, 0, groundSegs - 0.0001);
    const gz = THREE.MathUtils.clamp(((wz - centerZ + 900) / 1800) * groundSegs, 0, groundSegs - 0.0001);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const iA = iz * groundStride + ix;
    const iB = (iz + 1) * groundStride + ix;
    const iC = iB + 1;
    const iD = iA + 1;
    const yA = groundHeights[iA];
    const yB = groundHeights[iB];
    const yC = groundHeights[iC];
    const yD = groundHeights[iD];
    // PlaneGeometry splits each quad along diagonal (b -> d): tri1 = (a,b,d), tri2 = (b,c,d)
    if (fx + fz <= 1) {
      return yA + fx * (yD - yA) + fz * (yB - yA);
    }
    return yC + (1 - fx) * (yB - yC) + (1 - fz) * (yD - yC);
  };

  // Surface height helper for props near the road shoulder/embankment vs outer terrain
  const sampleRoadsideGroundY = (wx: number, wz: number, roadY: number, absLat: number): number => {
    if (isCity) return roadY + 0.22;
    const meshY = sampleMeshGroundY(wx, wz);
    const skirtEdge = barrierOffset + 0.72;
    if (absLat <= skirtEdge) {
      return Math.max(roadY - 0.02, meshY);
    }
    const embOuter = barrierOffset + 7.5;
    if (absLat < embOuter) {
      const t = (absLat - skirtEdge) / (embOuter - skirtEdge);
      const embY = THREE.MathUtils.lerp(roadY - 0.02, meshY - 0.15, t);
      return Math.max(embY, meshY);
    }
    return meshY;
  };

  const groundMat = new THREE.MeshStandardMaterial({
    map: isCity ? undefined : groundTex,
    color: isCity ? (isNight ? 0x262421 : 0x877e71) : 0xffffff,
    roughness: isOffroad ? 1.0 : isCity ? 0.95 : 0.94,
    metalness: isOffroad || isCity ? 0.0 : 0.02,
    envMapIntensity: isOffroad ? 0.0 : isCity ? 0.2 : 0.45,
    flatShading: !isCity,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(centerX, 0, centerZ);
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(groundGeo, groundMat);

  // Pre-define road-blended sculpted Jump Ramps BEFORE building the road, kerbs, mud shoulders & diversion aprons
  // Strictly placed ONLY on verified straightaway road sections (never inside curves or turnings!).
  const ramps: TrackRamp[] = [];
  if (isOffroad) {
    const rawRamps: Array<{
      startIdx: number;
      endIdx: number;
      crestU: number;
      latMin: number;
      latMax: number;
      fullWidth: boolean;
      height: number;
    }> = [
      // 3 Verified Straight-Road Sculpted Dirt Ramps on Area 83 straightaways (ZERO ramps in turnings!)
      { startIdx: 338, endIdx: 350, crestU: 0.62, latMin: -halfRoad, latMax: halfRoad, fullWidth: true, height: 1.9 },
      { startIdx: 432, endIdx: 444, crestU: 0.62, latMin: -halfRoad, latMax: halfRoad, fullWidth: true, height: 1.85 },
      { startIdx: 637, endIdx: 649, crestU: 0.62, latMin: -halfRoad, latMax: halfRoad, fullWidth: true, height: 2.0 },
    ];

    for (const rr of rawRamps) {
      // Safety guard for Off-Road: reject any ramp whose segment or immediate approach/landing curves sharply
      if (isOffroad) {
        let maxCurve = 0;
        for (let k = rr.startIdx - 3; k <= rr.endIdx + 3; k++) {
          const idx = ((k % samples.length) + samples.length) % samples.length;
          if (samples[idx].curvature > maxCurve) maxCurve = samples[idx].curvature;
        }
        if (maxCurve > 0.13) continue;
      }
      let arcLen = 0;
      for (let k = rr.startIdx; k < rr.endIdx; k++) {
        const a = samples[k % samples.length].pos;
        const b = samples[(k + 1) % samples.length].pos;
        arcLen += Math.hypot(b.x - a.x, b.z - a.z);
      }
      ramps.push({
        ...rr,
        lengthMeters: Math.max(12, arcLen),
      });
    }
  }

  const rampExtraYAt = (sampleFloatIdx: number, lateral: number): number =>
    ramps.length > 0
      ? evaluateTrackRampAt(sampleFloatIdx, lateral, samples.length, ramps, halfRoad, kerbWidth, barrierOffset).extraY
      : 0;

  // 2. Shoulder Apron: Raised Concrete City Sidewalks on City Track OR Sculpted Mud Run-Off on Circuit/Off-Road Tracks
  if (isCity) {
    const sidewalkTex = createSidewalkTexture(maxAniso, isNight);
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalkTex,
      roughness: 0.85,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x6b645c : 0xe8dfd0,
      roughness: 0.74,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    // Variable-width concrete sidewalks hugging BOTH wide boulevards AND tight small streets at curb height (+0.22m)
    const leftSidewalkGeo = buildVariableRibbonGeometry(
      samples,
      (i) => -(cityBarrierOffsetAt(i) + 18),
      (i) => -cityHalfRoadAt(i),
      0.22,
      0.14,
      length
    );
    const rightSidewalkGeo = buildVariableRibbonGeometry(
      samples,
      (i) => cityHalfRoadAt(i),
      (i) => cityBarrierOffsetAt(i) + 18,
      0.22,
      0.14,
      length
    );
    const leftSidewalk = new THREE.Mesh(leftSidewalkGeo, sidewalkMat);
    const rightSidewalk = new THREE.Mesh(rightSidewalkGeo, sidewalkMat);
    leftSidewalk.receiveShadow = true;
    rightSidewalk.receiveShadow = true;

    // Vertical granite curb face stepping smoothly down from sidewalk (+0.22m) to street asphalt (+0.08m)
    const leftCurbWallGeo = buildVariableWallGeometry(samples, (i) => -cityHalfRoadAt(i), 0.23);
    const rightCurbWallGeo = buildVariableWallGeometry(samples, (i) => cityHalfRoadAt(i), 0.23);
    const leftCurbWall = new THREE.Mesh(leftCurbWallGeo, curbMat);
    const rightCurbWall = new THREE.Mesh(rightCurbWallGeo, curbMat);

    group.add(leftSidewalk, rightSidewalk, leftCurbWall, rightCurbWall);
    disposables.push(
      sidewalkTex,
      sidewalkMat,
      curbMat,
      leftSidewalkGeo,
      rightSidewalkGeo,
      leftCurbWallGeo,
      rightCurbWallGeo
    );
  } else {
    const skirtGeo =
      ramps.length > 0
        ? buildSculptedRibbonGeometry(
            samples,
            -(barrierOffset + 0.8),
            barrierOffset + 0.8,
            -0.02,
            0.12,
            length,
            18,
            2,
            rampExtraYAt
          )
        : buildRibbonGeometry(
            samples,
            -(barrierOffset + 0.8),
            barrierOffset + 0.8,
            -0.02,
            0.12,
            length
          );
    const skirtMat = new THREE.MeshStandardMaterial({
      map: mudTex,
      roughness: isOffroad ? 1.0 : 0.96,
      metalness: isOffroad ? 0.0 : 0.02,
      envMapIntensity: isOffroad ? 0.0 : 0.35,
      side: THREE.DoubleSide,
    });
    const skirt = new THREE.Mesh(skirtGeo, skirtMat);
    skirt.receiveShadow = true;
    group.add(skirt);
    disposables.push(skirtGeo, skirtMat);

    // Solid 2-stage sloped earthen embankment sealing both outer edges of the road skirt deeply down into the terrain mesh
    // so elevated rally hills and roads never show gaps or floating undersides from any camera angle!
    const buildEmbankmentSide = (side: -1 | 1): THREE.BufferGeometry => {
      const innerLat = side * (barrierOffset + 0.72);
      const midLat = side * (barrierOffset + 3.4);
      const outerLat = side * (barrierOffset + 7.5);
      const n = samples.length;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= n; i++) {
        const s = samples[i % n];
        const onSpan = isHill && isOnSrisailamSpan(s.pos.x, s.pos.z);
        const effMidLat = onSpan ? innerLat : midLat;
        const effOuterLat = onSpan ? innerLat : outerLat;
        const ix = s.pos.x + s.right.x * innerLat;
        const iz = s.pos.z + s.right.z * innerLat;
        const mx = s.pos.x + s.right.x * effMidLat;
        const mz = s.pos.z + s.right.z * effMidLat;
        const ox = s.pos.x + s.right.x * effOuterLat;
        const oz = s.pos.z + s.right.z * effOuterLat;
        const iy = s.pos.y - 0.02;
        const midGround = sampleMeshGroundY(mx, mz);
        const my = onSpan ? iy - 0.65 : Math.min(iy - 0.25, Math.max(midGround - 0.2, iy - 1.45));
        const oy = onSpan ? iy - 1.35 : Math.min(sampleMeshGroundY(ox, oz) - 1.25, s.pos.y - 2.4);
        const vCoord = (i / n) * length * 0.08;
        if (side < 0) {
          positions.push(ox, oy, oz, mx, my, mz, ix, iy, iz);
        } else {
          positions.push(ix, iy, iz, mx, my, mz, ox, oy, oz);
        }
        uvs.push(0, vCoord, 0.5, vCoord, 1, vCoord);
      }
      for (let i = 0; i < n; i++) {
        const row0 = i * 3;
        const row1 = (i + 1) * 3;
        for (let seg = 0; seg < 2; seg++) {
          const a = row0 + seg;
          const b = a + 1;
          const c = row1 + seg;
          const d = c + 1;
          indices.push(a, b, c, b, d, c);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    };
    const leftEmbGeo = buildEmbankmentSide(-1);
    const rightEmbGeo = buildEmbankmentSide(1);
    const leftEmb = new THREE.Mesh(leftEmbGeo, skirtMat);
    const rightEmb = new THREE.Mesh(rightEmbGeo, skirtMat);
    leftEmb.receiveShadow = true;
    rightEmb.receiveShadow = true;
    group.add(leftEmb, rightEmb);
    disposables.push(leftEmbGeo, rightEmbGeo);
  }

  // 3. Main drivable circuit surface (Variable-width street on City Track, sculpted jumps on Off-Road/Hill)
  const roadGeo = isCity
    ? buildVariableRibbonGeometry(
        samples,
        (i) => -cityHalfRoadAt(i),
        (i) => cityHalfRoadAt(i),
        0.08,
        0.085,
        length
      )
    : ramps.length > 0
    ? buildSculptedRibbonGeometry(samples, -halfRoad, halfRoad, 0.08, 0.085, length, 14, 2, rampExtraYAt)
    : buildRibbonGeometry(samples, -halfRoad, halfRoad, 0.08, 0.085, length);
  const dirtBumpTex = isOffroad ? createOffroadDirtBumpTexture(effectiveAniso) : undefined;
  if (dirtBumpTex) {
    disposables.push(dirtBumpTex);
  }
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    bumpMap: dirtBumpTex,
    bumpScale: isOffroad ? 0.24 : 0,
    roughness: isOffroad ? 1.0 : isCity ? (isNight ? 0.65 : 0.91) : isNight ? 0.48 : 0.7,
    metalness: isOffroad ? 0.0 : isCity ? 0.02 : isNight ? 0.14 : 0.06,
    envMapIntensity: isOffroad ? 0.0 : isCity ? 0.22 : 0.85,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);
  disposables.push(roadGeo, roadMat);

  // 4. High-contrast RED & WHITE circuit border kerbs (skipped on Area 83 dirt — dirt meets 3D red/white tire barriers cleanly!)
  if (!isCity && !isOffroad) {
    const leftKerbGeo =
      ramps.length > 0
        ? buildSculptedRibbonGeometry(samples, -(halfRoad + kerbWidth), -halfRoad, 0.11, 0.22, length, 2, 2, rampExtraYAt)
        : buildRibbonGeometry(samples, -(halfRoad + kerbWidth), -halfRoad, 0.11, 0.22, length);
    const rightKerbGeo =
      ramps.length > 0
        ? buildSculptedRibbonGeometry(samples, halfRoad, halfRoad + kerbWidth, 0.11, 0.22, length, 2, 2, rampExtraYAt)
        : buildRibbonGeometry(samples, halfRoad, halfRoad + kerbWidth, 0.11, 0.22, length);
    const kerbMat = new THREE.MeshStandardMaterial({
      map: kerbTex,
      roughness: 0.62,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const leftKerb = new THREE.Mesh(leftKerbGeo, kerbMat);
    const rightKerb = new THREE.Mesh(rightKerbGeo, kerbMat);
    leftKerb.receiveShadow = true;
    rightKerb.receiveShadow = true;
    group.add(leftKerb, rightKerb);
    disposables.push(leftKerbGeo, rightKerbGeo, kerbMat);
  } else if (isCity) {
    // Weathered Pale Zebra Pedestrian Crosswalks along the Indian Bazaar Street (including right ahead of start!)
    const crosswalkTex = createCrosswalkTexture(effectiveAniso);
    const crosswalkGeo = new THREE.PlaneGeometry(1, 3.3);
    crosswalkGeo.rotateX(-Math.PI / 2);
    const crosswalkMat = new THREE.MeshStandardMaterial({
      map: crosswalkTex,
      color: isNight ? 0xb5afa3 : 0xdad3c4,
      transparent: true,
      opacity: 0.78,
      roughness: 0.88,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const cwIndices: number[] = [5];
    for (let i = 34; i < samples.length - 20; i += 38) {
      if (samples[i].curvature <= 0.16) cwIndices.push(i);
    }
    for (const i of cwIndices) {
      const s = samples[i];
      const cw = new THREE.Mesh(crosswalkGeo, crosswalkMat);
      cw.scale.x = cityHalfRoadAt(i) * 2 - 0.5;
      cw.position.set(s.pos.x, s.pos.y + 0.105, s.pos.z);
      cw.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
      group.add(cw);
    }
    disposables.push(crosswalkTex, crosswalkGeo, crosswalkMat);
  }

  // 4B. TRACK SPLIT-ROUTE DIVERSIONS ON CIRCUIT TRACKS (pure continuous narrow bazaar street on City Track!)
  const diversions: TrackDiversion[] = [];
  const diversionConfigs: Record<TrackId, Array<{ start: number; len: number; rampSide?: -1 | 1; left: string; right: string }>> = {
    'offroad-track': [],
    'hill-track': [],
    'city-track': [],
  };

  const hazardTex = createHazardStripeTexture(maxAniso);
  const hazardMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.45,
    metalness: 0.15,
    emissive: isNight ? 0x5c4200 : 0x000000,
    emissiveIntensity: isNight ? 0.5 : 0,
  });
  const islandBaseMat = new THREE.MeshStandardMaterial({
    color: isOffroad ? 0x5c4028 : 0x334155,
    roughness: 0.85,
    metalness: 0.12,
  });
  const islandTrimMat = new THREE.MeshStandardMaterial({
    map: kerbTex,
    roughness: 0.55,
    metalness: 0.08,
  });
  const signPostMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.65,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xffd014,
    emissive: 0xffd014,
    emissiveIntensity: isNight ? 2.2 : 1.1,
    roughness: 0.25,
  });
  disposables.push(hazardTex, hazardMat, islandBaseMat, islandTrimMat, signPostMat, beaconMat);

  const extraOuterWidth = isCity ? 0.0 : isGoKart ? 3.8 : 4.8;
  const islandHalfWidth = isCity ? 1.35 : isGoKart ? 1.45 : 1.75;

  // Helper to build a smooth flared diversion road ribbon for [startIdx .. endIdx]
  // Subdivided & sculpted with rampExtraYAt so split-lane jump mounds rise seamlessly out of the flared road!
  const buildDiversionApron = (startIdx: number, endIdx: number, side: -1 | 1): THREE.BufferGeometry => {
    const span = endIdx - startIdx;
    const pad = 8;
    const subSteps = ramps.length > 0 ? 2 : 1;
    const totalSteps = (span + pad * 2) * subSteps;
    const latSegs = ramps.length > 0 ? 8 : 1;
    const cols = latSegs + 1;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let row = 0; row <= totalSteps; row++) {
      const kFloat = row / subSteps;
      const fIdx = (startIdx - pad + kFloat + samples.length) % samples.length;
      const i0 = Math.floor(fIdx) % samples.length;
      const i1 = (i0 + 1) % samples.length;
      const frac = fIdx - Math.floor(fIdx);
      const s0 = samples[i0];
      const s1 = samples[i1];

      const px = s0.pos.x + (s1.pos.x - s0.pos.x) * frac;
      const py = s0.pos.y + (s1.pos.y - s0.pos.y) * frac;
      const pz = s0.pos.z + (s1.pos.z - s0.pos.z) * frac;
      let rx = s0.right.x + (s1.right.x - s0.right.x) * frac;
      let rz = s0.right.z + (s1.right.z - s0.right.z) * frac;
      const rLen = Math.hypot(rx, rz) || 1;
      rx /= rLen;
      rz /= rLen;

      const totalK = span + pad * 2;
      let flare = 1.0;
      if (kFloat < pad) {
        const u = kFloat / pad;
        flare = u * u * (3 - 2 * u);
      } else if (kFloat > totalK - pad) {
        const u = (totalK - kFloat) / pad;
        flare = u * u * (3 - 2 * u);
      }
      const innerLat = side * (halfRoad - 1.2);
      const outerLat = side * (halfRoad + extraOuterWidth * flare);
      const lLat = Math.min(innerLat, outerLat);
      const rLat = Math.max(innerLat, outerLat);
      const vCoord = kFloat * 0.35;

      for (let c = 0; c <= latSegs; c++) {
        const u = c / latSegs;
        const lat = lLat + (rLat - lLat) * u;
        // Sit 1.4cm above kerbs (+0.11) and rise identically with any split-lane sculpted jump!
        const y = py + 0.124 + rampExtraYAt(fIdx, lat);
        positions.push(px + rx * lat, y, pz + rz * lat);
        uvs.push(u, vCoord);
      }
    }

    for (let row = 0; row < totalSteps; row++) {
      for (let c = 0; c < latSegs; c++) {
        const a = row * cols + c;
        const b = a + 1;
        const cIdx = (row + 1) * cols + c;
        const d = cIdx + 1;
        indices.push(a, b, cIdx, b, d, cIdx);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  for (const cfg of diversionConfigs[trackId] ?? []) {
    const startIdx = cfg.start % samples.length;
    const endIdx = (cfg.start + cfg.len) % samples.length;
    if (endIdx <= startIdx) continue;

    diversions.push({
      startIdx,
      endIdx,
      centerOffset: 0,
      islandHalfWidth,
      extraOuterWidth,
      rampSide: cfg.rampSide,
      labelLeft: cfg.left,
      labelRight: cfg.right,
    });

    // Flared left & right drivable bypass lane aprons matching the main road surface (non-city tracks)
    if (extraOuterWidth > 0.1) {
      for (const side of [-1, 1] as const) {
        const apronGeo = buildDiversionApron(startIdx, endIdx, side);
        const apronMesh = new THREE.Mesh(apronGeo, roadMat);
        apronMesh.receiveShadow = true;
        group.add(apronMesh);
        disposables.push(apronGeo);
      }
    }

    // Build raised physical Split-Diversion Island running down the center of the fork
    const islandSteps = Math.max(4, endIdx - startIdx - 4);
    const segLenStep = 2;
    for (let si = startIdx + 2; si <= endIdx - 2; si += segLenStep) {
      const s0 = samples[si % samples.length];
      const s1 = samples[Math.min(endIdx - 1, si + segLenStep) % samples.length];
      const dx = s1.pos.x - s0.pos.x;
      const dy = s1.pos.y - s0.pos.y;
      const dz = s1.pos.z - s0.pos.z;
      const segLen = Math.max(1.5, Math.hypot(dx, dz));
      const yaw = Math.atan2(dx, dz);
      const tNorm = (si - startIdx) / Math.max(1, endIdx - startIdx);
      const taper = Math.sin(THREE.MathUtils.clamp(tNorm, 0.05, 0.95) * Math.PI);
      const w = Math.max(0.75, islandHalfWidth * 2 * (0.45 + 0.55 * Math.pow(taper, 0.5)));

      const blkGeo = new THREE.BoxGeometry(w, 1.2, segLen + 0.35);
      const blk = new THREE.Mesh(blkGeo, si <= startIdx + 5 ? hazardMat : islandTrimMat);
      blk.position.set(
        (s0.pos.x + s1.pos.x) * 0.5,
        (s0.pos.y + s1.pos.y) * 0.5 + 0.33,
        (s0.pos.z + s1.pos.z) * 0.5
      );
      blk.rotation.set(-Math.atan2(dy, segLen), yaw, 0);
      blk.castShadow = true;
      blk.receiveShadow = true;
      group.add(blk);
      disposables.push(blkGeo);
    }

    // Dramatic Crash-Attenuator Nose + Tall Glowing Split-Diversion Signboard facing oncoming racers!
    const noseSample = samples[(startIdx + 1) % samples.length];
    const noseYaw = Math.atan2(noseSample.tangent.x, noseSample.tangent.z);
    const noseGroup = new THREE.Group();
    noseGroup.position.set(noseSample.pos.x, noseSample.pos.y + 0.08, noseSample.pos.z);
    noseGroup.rotation.y = noseYaw;

    // Tapered yellow-black striped crash barrel nose
    const noseConeGeo = new THREE.CylinderGeometry(0.55, 1.35, 1.35, 6);
    noseConeGeo.translate(0, 0.68, 0);
    const noseCone = new THREE.Mesh(noseConeGeo, hazardMat);
    noseCone.castShadow = true;

    // Glowing amber warning beacon atop the nose
    const beaconGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0, 1.55, 0);

    // Tall unmistakable Split-Diversion Signboard (`◄ JUMP | DRIFT ►` or `◄ APEX | WIDE ►`)
    const divSignTex = createDiversionSignTexture(maxAniso, cfg.left, cfg.right);
    const divSignMat = new THREE.MeshStandardMaterial({
      map: divSignTex,
      roughness: 0.35,
      emissive: 0x1e293b,
      emissiveIntensity: isNight ? 1.15 : 0.35,
    });
    const postGeo = new THREE.CylinderGeometry(0.14, 0.16, 4.8, 6);
    const leftPost = new THREE.Mesh(postGeo, signPostMat);
    leftPost.position.set(-1.35, 2.4, 0.6);
    const rightPost = new THREE.Mesh(postGeo, signPostMat);
    rightPost.position.set(1.35, 2.4, 0.6);

    const boardGeo = new THREE.BoxGeometry(5.6, 2.15, 0.24);
    const board = new THREE.Mesh(boardGeo, [
      signPostMat,
      signPostMat,
      signPostMat,
      signPostMat,
      divSignMat,
      divSignMat,
    ]);
    board.position.set(0, 4.65, 0.6);
    board.castShadow = true;

    noseGroup.add(noseCone, beacon, leftPost, rightPost, board);
    group.add(noseGroup);
    // Register diversion nose sign posts as solid collidable poles
    for (const pxOff of [-1.35, 1.35]) {
      poleColliders.push({
        x: noseSample.pos.x + noseSample.right.x * pxOff + noseSample.tangent.x * 0.6,
        z: noseSample.pos.z + noseSample.right.z * pxOff + noseSample.tangent.z * 0.6,
        radius: 0.36,
        sampleIdx: (startIdx + 1) % samples.length,
      });
    }
    disposables.push(noseConeGeo, beaconGeo, divSignTex, divSignMat, postGeo, boardGeo);

    // Unused variable guard
    void islandSteps;
  }

  // 4C. ROAD-BLENDED JUMP LAUNCH MARKINGS, GROUNDED JUMP ZONE ARCHES & LANDING FLAGS
  // (The jump ramps themselves are already seamlessly sculpted into the road, kerbs, shoulders & aprons above!)
  if (ramps.length > 0) {
    const jumpMarkingTex = createJumpRoadMarkingTexture(maxAniso);
    const jumpArchTex = createJumpArchTexture(maxAniso, isOffroad ? 'JUMP ZONE' : 'CREST JUMP');
    const jumpMarkingMat = new THREE.MeshStandardMaterial({
      map: jumpMarkingTex,
      transparent: true,
      roughness: 0.78,
      metalness: 0.02,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      emissive: 0x3b2a04,
      emissiveIntensity: isNight ? 0.9 : 0.15,
    });
    const archPillarMat = new THREE.MeshStandardMaterial({
      color: 0x162235,
      roughness: 0.4,
      metalness: 0.6,
    });
    const archBannerMat = new THREE.MeshStandardMaterial({
      map: jumpArchTex,
      roughness: 0.32,
      emissive: 0x3a2a04,
      emissiveIntensity: isNight ? 1.25 : 0.42,
    });
    const rampFlagPoleMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.4,
      metalness: 0.6,
    });
    const rampFlagMat = new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    const flagGeo = new THREE.PlaneGeometry(1.5, 0.92);
    disposables.push(
      jumpMarkingTex,
      jumpArchTex,
      jumpMarkingMat,
      archPillarMat,
      archBannerMat,
      rampFlagPoleMat,
      rampFlagMat,
      flagGeo
    );

    const interpSpline = (fIdx: number) => {
      const wrapped = ((fIdx % samples.length) + samples.length) % samples.length;
      const i0 = Math.floor(wrapped);
      const i1 = (i0 + 1) % samples.length;
      const frac = wrapped - i0;
      const s0 = samples[i0];
      const s1 = samples[i1];
      const px = s0.pos.x + (s1.pos.x - s0.pos.x) * frac;
      const py = s0.pos.y + (s1.pos.y - s0.pos.y) * frac;
      const pz = s0.pos.z + (s1.pos.z - s0.pos.z) * frac;
      let tx = s0.tangent.x + (s1.tangent.x - s0.tangent.x) * frac;
      let tz = s0.tangent.z + (s1.tangent.z - s0.tangent.z) * frac;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen;
      tz /= tLen;
      let rx = s0.right.x + (s1.right.x - s0.right.x) * frac;
      let rz = s0.right.z + (s1.right.z - s0.right.z) * frac;
      const rLen = Math.hypot(rx, rz) || 1;
      rx /= rLen;
      rz /= rLen;
      return { px, py, pz, tx, tz, rx, rz };
    };

    for (const r of ramps) {
      // 1. Surface-hugging painted directional launch chevrons directly ON the sculpted road launch face!
      const span = r.endIdx - r.startIdx;
      const decalStart = r.startIdx + span * 0.08;
      const decalEnd = r.startIdx + span * r.crestU;
      const decalRows = 14;
      const decalCols = 6;
      const innerPad = r.fullWidth ? 1.6 : 1.35;
      const dLatMin = r.latMin + innerPad;
      const dLatMax = r.latMax - innerPad;

      const dPositions: number[] = [];
      const dUvs: number[] = [];
      const dIndices: number[] = [];

      for (let row = 0; row <= decalRows; row++) {
        const t = row / decalRows;
        const fIdx = decalStart + (decalEnd - decalStart) * t;
        const sp = interpSpline(fIdx);
        // v=1 at ramp bottom, v=0 at takeoff crest so chevrons point cleanly UP the jump!
        const vCoord = 1 - t;
        for (let c = 0; c <= decalCols; c++) {
          const u = c / decalCols;
          const lat = dLatMin + (dLatMax - dLatMin) * u;
          const onApron = !r.fullWidth && Math.abs(lat) >= halfRoad - 1.25;
          const baseOffset = onApron ? 0.148 : 0.108;
          const y = sp.py + baseOffset + rampExtraYAt(fIdx, lat);
          dPositions.push(sp.px + sp.rx * lat, y, sp.pz + sp.rz * lat);
          dUvs.push(u, vCoord);
        }
      }
      for (let row = 0; row < decalRows; row++) {
        for (let c = 0; c < decalCols; c++) {
          const a = row * (decalCols + 1) + c;
          const b = a + 1;
          const cIdx = (row + 1) * (decalCols + 1) + c;
          const d = cIdx + 1;
          dIndices.push(a, b, cIdx, b, d, cIdx);
        }
      }
      const decalGeo = new THREE.BufferGeometry();
      decalGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPositions, 3));
      decalGeo.setAttribute('uv', new THREE.Float32BufferAttribute(dUvs, 2));
      decalGeo.setIndex(dIndices);
      decalGeo.computeVertexNormals();
      const decalMesh = new THREE.Mesh(decalGeo, jumpMarkingMat);
      decalMesh.receiveShadow = true;
      group.add(decalMesh);
      disposables.push(decalGeo);

      // 2. Ground-planted overhead JUMP ZONE arch straddling the outer road banks (ZERO pillars in/penetrating dividers!)
      const crestFIdx = r.startIdx + span * r.crestU;
      const cs = interpSpline(crestFIdx);
      const crestYaw = Math.atan2(cs.tx, cs.tz);
      const outerBankLat = r.fullWidth
        ? halfRoad + kerbWidth + 0.95
        : halfRoad + extraOuterWidth + 0.85;
      const leftPostLat = -outerBankLat;
      const rightPostLat = outerBankLat;
      const bannerTopY = cs.py + r.height + 5.25;

      for (const postLat of [leftPostLat, rightPostLat]) {
        const wx = cs.px + cs.rx * postLat;
        const wz = cs.pz + cs.rz * postLat;
        const terrainY = sampleTerrainHeight(wx, wz).y;
        const bottomY = Math.min(cs.py, terrainY) - 1.5;
        const postHeight = Math.max(4.5, bannerTopY - bottomY);
        const postGeo = new THREE.BoxGeometry(0.62, postHeight, 0.72);
        const post = new THREE.Mesh(postGeo, archPillarMat);
        post.position.set(wx, bottomY + postHeight * 0.5, wz);
        post.rotation.y = crestYaw;
        post.castShadow = true;
        group.add(post);
        poleColliders.push({
          x: wx,
          z: wz,
          radius: 0.52,
          sampleIdx: Math.round(crestFIdx) % samples.length,
        });
        disposables.push(postGeo);
      }

      if (r.fullWidth) {
        const archSpan = Math.abs(rightPostLat - leftPostLat) + 1.1;
        const bannerGeo = new THREE.BoxGeometry(archSpan, 1.5, 0.72);
        const archBanner = new THREE.Mesh(bannerGeo, [
          archPillarMat,
          archPillarMat,
          archPillarMat,
          archPillarMat,
          archBannerMat,
          archBannerMat,
        ]);
        archBanner.position.set(cs.px, bannerTopY - 0.35, cs.pz);
        archBanner.rotation.y = crestYaw;
        group.add(archBanner);
        disposables.push(bannerGeo);
      } else {
        // Full outer-to-outer overhead gantry beam (completely clear of the central divider!)
        // with the JUMP ZONE sign positioned directly above the jump lane
        const gantrySpan = Math.abs(rightPostLat - leftPostLat) + 1.1;
        const beamGeo = new THREE.BoxGeometry(gantrySpan, 0.46, 0.54);
        const beam = new THREE.Mesh(beamGeo, archPillarMat);
        beam.position.set(cs.px, bannerTopY - 0.12, cs.pz);
        beam.rotation.y = crestYaw;
        beam.castShadow = true;
        group.add(beam);

        const laneBannerWidth = Math.abs(r.latMax - r.latMin) + 0.6;
        const laneMidLat = (r.latMin + r.latMax) * 0.5;
        const bannerGeo = new THREE.BoxGeometry(laneBannerWidth, 1.48, 0.74);
        const archBanner = new THREE.Mesh(bannerGeo, [
          archPillarMat,
          archPillarMat,
          archPillarMat,
          archPillarMat,
          archBannerMat,
          archBannerMat,
        ]);
        archBanner.position.set(
          cs.px + cs.rx * laneMidLat,
          bannerTopY - 0.42,
          cs.pz + cs.rz * laneMidLat
        );
        archBanner.rotation.y = crestYaw;
        group.add(archBanner);
        disposables.push(beamGeo, bannerGeo);
      }

      // 3. Ground-planted checkered landing-zone flags ~22m downrange past the crest
      const landIdx = (Math.round(r.endIdx) + 6) % samples.length;
      const ls = samples[landIdx];
      const landYaw = Math.atan2(ls.tangent.x, ls.tangent.z);
      const flagLats = r.fullWidth
        ? [-(halfRoad + kerbWidth + 0.9), halfRoad + kerbWidth + 0.9]
        : r.latMin < 0
        ? [-(halfRoad + extraOuterWidth + 0.65)]
        : [halfRoad + extraOuterWidth + 0.65];

      for (const fLat of flagLats) {
        const fx = ls.pos.x + ls.right.x * fLat;
        const fz = ls.pos.z + ls.right.z * fLat;
        const tY = sampleTerrainHeight(fx, fz).y;
        const poleBottom = Math.min(ls.pos.y, tY) - 1.2;
        const poleTop = ls.pos.y + 5.3;
        const poleH = Math.max(4.5, poleTop - poleBottom);
        const poleGeo = new THREE.CylinderGeometry(0.1, 0.12, poleH, 6);
        const pole = new THREE.Mesh(poleGeo, rampFlagPoleMat);
        pole.position.set(fx, poleBottom + poleH * 0.5, fz);
        const sideSign = Math.sign(fLat || 1);
        const flag = new THREE.Mesh(flagGeo, rampFlagMat);
        flag.position.set(
          fx + ls.right.x * sideSign * 0.78,
          poleTop - 0.52,
          fz + ls.right.z * sideSign * 0.78
        );
        flag.rotation.y = landYaw;
        group.add(pole, flag);
        disposables.push(poleGeo);
      }
    }
  }

  // 5. Track Perimeter Fences & Barriers
  // Reference-inspired warm wooden post-and-rail ranch fences along scenic right/outer stretches on Off-Road,
  // plus classic low motorsport rails on Racing & Go-Kart circuits!
  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  if (isRiverside) {
    // Stylized wooden post-and-rail fences curving smoothly along the dirt track edges (deeply anchored posts!)
    const fencePostGeo = new THREE.BoxGeometry(0.24, 2.05, 0.24);
    fencePostGeo.translate(0, 0.35, 0);
    const fenceRailGeo = new THREE.BoxGeometry(0.12, 0.16, 1.0);
    const woodFenceMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x4b311d : 0x7c4b24,
      roughness: 0.9,
      metalness: 0.02,
      flatShading: true,
    });

    const postMatrices: THREE.Matrix4[] = [];
    const railMatrices: THREE.Matrix4[] = [];
    const fenceMeta: Array<{
      midX: number;
      midY: number;
      midZ: number;
      groundY: number;
      postIdx: number;
      railIdx0: number;
      railIdx1: number;
      halfD: number;
      cosYaw: number;
      sinYaw: number;
      sampleIdx: number;
    }> = [];
    const fenceStep = 3;
    for (let i = 0; i < samples.length; i += fenceStep) {
      // Keep wooden fences completely clear of flared diversion bypass lanes
      if (diversions.some((d) => i >= d.startIdx - 12 && i <= d.endIdx + 12)) continue;
      const s = samples[i];
      const sNext = samples[(i + fenceStep) % samples.length];
      for (const side of [-1, 1]) {
        // Place wooden fence on the scenic outer/right edge & select stretches so open pine meadows stay visible
        const showSection =
          side === 1 ? (i % 66 < 46) : (i % 84 >= 26 && i % 84 < 58);
        if (!showSection) continue;

        const px = s.pos.x + s.right.x * side * barrierOffset;
        const py = s.pos.y - 0.05;
        const pz = s.pos.z + s.right.z * side * barrierOffset;
        const nx = sNext.pos.x + sNext.right.x * side * barrierOffset;
        const ny = sNext.pos.y - 0.05;
        const nz = sNext.pos.z + sNext.right.z * side * barrierOffset;

        const dx = nx - px;
        const dy = ny - py;
        const dz = nz - pz;
        const segLen = Math.hypot(dx, dy, dz);
        const yaw = Math.atan2(dx, dz);

        const postIdx = postMatrices.length;
        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMatrices.push(dummy.matrix.clone());

        // Upper & lower horizontal wooden fence rails connecting consecutive posts
        const railIdx0 = railMatrices.length;
        for (const railY of [0.52, 1.02]) {
          dummy.position.set((px + nx) * 0.5, (py + ny) * 0.5 + railY, (pz + nz) * 0.5);
          dummy.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), yaw, 0);
          dummy.scale.set(1, 1, segLen + 0.14);
          dummy.updateMatrix();
          railMatrices.push(dummy.matrix.clone());
        }

        const horizLen = Math.hypot(dx, dz);
        fenceMeta.push({
          midX: (px + nx) * 0.5,
          midY: (py + ny) * 0.5,
          midZ: (pz + nz) * 0.5,
          groundY: (s.pos.y + sNext.pos.y) * 0.5 + 0.05,
          postIdx,
          railIdx0,
          railIdx1: railIdx0 + 1,
          halfD: horizLen * 0.5 + 0.14,
          cosYaw: Math.cos(yaw),
          sinYaw: Math.sin(yaw),
          sampleIdx: i,
        });
      }
    }

    let postInst: THREE.InstancedMesh | null = null;
    let railInst: THREE.InstancedMesh | null = null;
    if (postMatrices.length > 0) {
      postInst = new THREE.InstancedMesh(fencePostGeo, woodFenceMat, postMatrices.length);
      postMatrices.forEach((m, idx) => postInst!.setMatrixAt(idx, m));
      postInst.instanceMatrix.needsUpdate = true;
      postInst.castShadow = !lowPower;
      postInst.computeBoundingSphere();
      group.add(postInst);
    }
    if (railMatrices.length > 0) {
      railInst = new THREE.InstancedMesh(fenceRailGeo, woodFenceMat, railMatrices.length);
      railMatrices.forEach((m, idx) => railInst!.setMatrixAt(idx, m));
      railInst.instanceMatrix.needsUpdate = true;
      railInst.castShadow = !lowPower;
      railInst.computeBoundingSphere();
      group.add(railInst);
    }
    if (postInst && railInst) {
      for (const fm of fenceMeta) {
        const breakableId = registerBreakable('fence', fm.midX, fm.midY, fm.midZ, fm.groundY, [
          { mesh: postInst, instanceId: fm.postIdx, worldMatrix: postMatrices[fm.postIdx] },
          { mesh: railInst, instanceId: fm.railIdx0, worldMatrix: railMatrices[fm.railIdx0] },
          { mesh: railInst, instanceId: fm.railIdx1, worldMatrix: railMatrices[fm.railIdx1] },
        ]);
        boxColliders.push({
          x: fm.midX,
          z: fm.midZ,
          halfW: 0.3,
          halfD: fm.halfD,
          cosYaw: fm.cosYaw,
          sinYaw: fm.sinYaw,
          sampleIdx: fm.sampleIdx,
          breakableId,
        });
      }
    }
    disposables.push(fencePostGeo, fenceRailGeo, woodFenceMat);
  } else if (isOffroad) {
    // Area 83 Off-Road: Interlocking Alternating RED & WHITE Concrete Jersey Barrier Blocks surrounding both sides!
    const cementTex = createCementBarrierTexture(effectiveAniso);
    const blockLen = 2.94;
    const jerseyShape = new THREE.Shape();
    // Cross-section in XY plane: deeply rooted concrete footing (-0.45m) -> sloped Jersey crash face -> tapered top cap (1.06m)
    jerseyShape.moveTo(-0.43, -0.45);
    jerseyShape.lineTo(0.43, -0.45);
    jerseyShape.lineTo(0.42, 0.16);
    jerseyShape.lineTo(0.24, 0.42);
    jerseyShape.lineTo(0.16, 1.06);
    jerseyShape.lineTo(-0.16, 1.06);
    jerseyShape.lineTo(-0.24, 0.42);
    jerseyShape.lineTo(-0.42, 0.16);
    jerseyShape.closePath();

    const cementBlockGeo = new THREE.ExtrudeGeometry(jerseyShape, {
      depth: blockLen,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 1,
      curveSegments: 2,
    });
    // Center along Z so each block rotates cleanly around its midpoint
    cementBlockGeo.translate(0, 0, -blockLen * 0.5);

    const cementBlockMat = new THREE.MeshStandardMaterial({
      map: cementTex,
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.12,
    });

    const blockMatrices: THREE.Matrix4[] = [];
    const blockColors: THREE.Color[] = [];
    const colRedCement = new THREE.Color(isNight ? 0x991b1b : 0xd42222);
    const colWhiteCement = new THREE.Color(isNight ? 0x94a3b8 : 0xeceae3);
    const tmpBlockCol = new THREE.Color();

    const blockSpacing = 3.06; // Crisp narrow joint seam between interlocking cement blocks
    const wallOffset = barrierOffset + 0.46; // Inner concrete face sits right at physics barrierOffset!
    const sampleCount = samples.length;

    for (const side of [-1, 1] as const) {
      let carryDist = 0;
      let blockCounter = 0;

      for (let i = 0; i < sampleCount; i++) {
        const s0 = samples[i];
        const s1 = samples[(i + 1) % sampleCount];
        const lat = side * wallOffset;

        const x0 = s0.pos.x + s0.right.x * lat;
        const y0 = s0.pos.y;
        const z0 = s0.pos.z + s0.right.z * lat;

        const x1 = s1.pos.x + s1.right.x * lat;
        const y1 = s1.pos.y;
        const z1 = s1.pos.z + s1.right.z * lat;

        const dx = x1 - x0;
        const dy = y1 - y0;
        const dz = z1 - z0;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.01) continue;

        const yaw = Math.atan2(dx, dz);
        const slopePitch = -Math.atan2(dy, segLen);

        let d = carryDist;
        while (d < segLen) {
          const frac = d / segLen;
          const bx = x0 + dx * frac;
          const by = y0 + dy * frac;
          const bz = z0 + dz * frac;
          const groundSupportY = sampleRoadsideGroundY(bx, bz, by, wallOffset);

          dummy.position.set(bx, groundSupportY - 0.04, bz);
          dummy.rotation.set(slopePitch, yaw, 0, 'YXZ');
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          blockMatrices.push(dummy.matrix.clone());

          // Crisp alternating RED and WHITE painted concrete blocks all around the circuit
          const isRed = blockCounter % 2 === 0;
          tmpBlockCol.copy(isRed ? colRedCement : colWhiteCement);
          const hash = Math.sin(blockCounter * 17.31 + side * 43.7) * 43758.5453;
          const shade = 0.93 + (hash - Math.floor(hash)) * 0.11;
          tmpBlockCol.multiplyScalar(shade);
          blockColors.push(tmpBlockCol.clone());

          blockCounter++;
          d += blockSpacing;
        }
        carryDist = d - segLen;
      }
    }

    if (blockMatrices.length > 0) {
      const cementInst = new THREE.InstancedMesh(cementBlockGeo, cementBlockMat, blockMatrices.length);
      for (let i = 0; i < blockMatrices.length; i++) {
        cementInst.setMatrixAt(i, blockMatrices[i]);
        cementInst.setColorAt(i, blockColors[i]);
      }
      cementInst.instanceMatrix.needsUpdate = true;
      if (cementInst.instanceColor) cementInst.instanceColor.needsUpdate = true;
      cementInst.castShadow = !lowPower;
      cementInst.receiveShadow = true;
      cementInst.computeBoundingSphere();
      group.add(cementInst);
    }
    disposables.push(cementTex, cementBlockGeo, cementBlockMat);
  } else if (isGoKart) {
    // Go-Kart Track: Authentic 3D Stacked Motorsport Tire-Barrier Fences lining both edges of the entire circuit!
    const tireTex = createTireBarrierTexture(effectiveAniso);
    const tireGeo = new THREE.TorusGeometry(0.42, 0.21, lowPower ? 8 : 10, lowPower ? 14 : 18);
    tireGeo.rotateX(Math.PI / 2);

    const tireMat = new THREE.MeshStandardMaterial({
      map: tireTex,
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.04,
    });

    // Dark vulcanized rubber retaining strap & steel anchor stakes linking the tire stacks
    const strapMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x161a22 : 0x1f242e,
      roughness: 0.9,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const stakeGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.62, 6);
    stakeGeo.translate(0, 0.22, 0);
    const stakeMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.45,
      metalness: 0.65,
    });

    // Compute lateral offset of the tire fence center (flares cleanly outside split-route bypass aprons!)
    const tireWallLatAt = (idx: number): number => {
      let extra = 0;
      for (const div of diversions) {
        const pad = 8;
        if (idx >= div.startIdx - pad && idx <= div.endIdx + pad) {
          let flare = 1.0;
          if (idx < div.startIdx) {
            const u = (idx - (div.startIdx - pad)) / pad;
            flare = u * u * (3 - 2 * u);
          } else if (idx > div.endIdx) {
            const u = (div.endIdx + pad - idx) / pad;
            flare = u * u * (3 - 2 * u);
          }
          extra = Math.max(extra, div.extraOuterWidth * flare * 0.72);
        }
      }
      // Inner rubber edge (offset - 0.63m) sits flush with physics barrierOffset + extra!
      return barrierOffset + extra + 0.56;
    };

    // Sleek matte-black rubber retaining strap behind the tire stacks binding the fence together
    const leftStrapGeo = buildVariableWallGeometry(samples, (i) => -(tireWallLatAt(i) + 0.42), 0.26);
    const rightStrapGeo = buildVariableWallGeometry(samples, (i) => tireWallLatAt(i) + 0.42, 0.26);
    const leftStrap = new THREE.Mesh(leftStrapGeo, strapMat);
    const rightStrap = new THREE.Mesh(rightStrapGeo, strapMat);
    leftStrap.position.y = 0.34;
    rightStrap.position.y = 0.34;
    group.add(leftStrap, rightStrap);
    disposables.push(leftStrapGeo, rightStrapGeo, strapMat);

    const tireMatrices: THREE.Matrix4[] = [];
    const tireColors: THREE.Color[] = [];
    const tireMeta: Array<{
      x: number;
      y: number;
      z: number;
      groundY: number;
      sampleIdx: number;
      tier: number;
      side: number;
    }> = [];
    const stakeMatrices: THREE.Matrix4[] = [];

    const colRed = new THREE.Color(isNight ? 0xb91c1c : 0xdc2626);
    const colWhite = new THREE.Color(isNight ? 0xcbd5e1 : 0xf1f5f9);
    const colBlack = new THREE.Color(isNight ? 0x1e222a : 0x2a2f3a);
    const tmpColor = new THREE.Color();

    const spacing = 1.24; // Close edge-to-edge tire stacks (outer diameter 1.26m)
    const sampleCount = samples.length;

    for (const side of [-1, 1] as const) {
      let carryDist = 0;
      let stackCounter = 0;

      for (let i = 0; i < sampleCount; i++) {
        const s0 = samples[i];
        const s1 = samples[(i + 1) % sampleCount];
        const lat0 = side * tireWallLatAt(i);
        const lat1 = side * tireWallLatAt((i + 1) % sampleCount);

        const x0 = s0.pos.x + s0.right.x * lat0;
        const y0 = s0.pos.y;
        const z0 = s0.pos.z + s0.right.z * lat0;

        const x1 = s1.pos.x + s1.right.x * lat1;
        const y1 = s1.pos.y;
        const z1 = s1.pos.z + s1.right.z * lat1;

        const segLen = Math.hypot(x1 - x0, z1 - z0);
        if (segLen < 0.01) continue;

        // Determine if this edge is the outside of a sharp drift corner (for taller 3-tier tire walls!)
        const nextS = samples[(i + 4) % sampleCount];
        const crossY = s0.tangent.z * nextS.tangent.x - s0.tangent.x * nextS.tangent.z;
        const isOutsideCurve =
          s0.curvature > 0.11 && ((side === 1 && crossY < -0.02) || (side === -1 && crossY > 0.02));
        const tiers = isOutsideCurve && s0.curvature > 0.145 ? 3 : 2;

        let d = carryDist;
        while (d < segLen) {
          const frac = d / segLen;
          const bx = x0 + (x1 - x0) * frac;
          const by = y0 + (y1 - y0) * frac;
          const bz = z0 + (z1 - z0) * frac;
          const absStackLat = Math.abs(lat0 + (lat1 - lat0) * frac);
          const groundSupportY = sampleRoadsideGroundY(bx, bz, by, absStackLat);

          // Classic alternating karting blocks: 4 Red stacks, 4 White stacks, with dark rubber base/accent tires
          const blockIdx = Math.floor(stackCounter / 4);
          const isRedBlock = blockIdx % 2 === 0;
          const isAccentBlackStack = stackCounter % 8 === 3 || stackCounter % 8 === 7;

          for (let tier = 0; tier < tiers; tier++) {
            const hash = Math.sin(stackCounter * 12.9898 + tier * 78.233 + side * 31.7) * 43758.5453;
            const jitter = (hash - Math.floor(hash) - 0.5) * 0.045;
            const rotY = (hash - Math.floor(hash)) * Math.PI * 2;
            const tx = bx + jitter;
            const ty = groundSupportY + 0.19 + tier * 0.415;
            const tz = bz - jitter;

            dummy.position.set(tx, ty, tz);
            dummy.rotation.set(0, rotY, 0);
            dummy.scale.set(1.0, 1.0, 1.0);
            dummy.updateMatrix();
            tireMatrices.push(dummy.matrix.clone());
            tireMeta.push({
              x: tx,
              y: ty,
              z: tz,
              groundY: groundSupportY,
              sampleIdx: i,
              tier,
              side,
            });

            if (isAccentBlackStack || (tier === 0 && stackCounter % 2 === 1)) {
              tmpColor.copy(colBlack);
            } else {
              tmpColor.copy(isRedBlock ? colRed : colWhite);
            }
            const shade = 0.92 + ((hash - Math.floor(hash)) * 0.14);
            tmpColor.multiplyScalar(shade);
            tireColors.push(tmpColor.clone());
          }

          // Steel anchor stake behind every 4th tire stack
          if (stackCounter % 4 === 0) {
            const rx = s0.right.x * side;
            const rz = s0.right.z * side;
            dummy.position.set(bx + rx * 0.62, groundSupportY, bz + rz * 0.62);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(1, tiers === 3 ? 1.25 : 1.0, 1);
            dummy.updateMatrix();
            stakeMatrices.push(dummy.matrix.clone());
          }

          stackCounter++;
          d += spacing;
        }
        carryDist = d - segLen;
      }
    }

    if (tireMatrices.length > 0) {
      const tireInst = new THREE.InstancedMesh(tireGeo, tireMat, tireMatrices.length);
      for (let i = 0; i < tireMatrices.length; i++) {
        tireInst.setMatrixAt(i, tireMatrices[i]);
        tireInst.setColorAt(i, tireColors[i]);
        const tm = tireMeta[i];
        const bId = registerBreakable('tyre', tm.x, tm.y, tm.z, tm.groundY, [
          { mesh: tireInst, instanceId: i, worldMatrix: tireMatrices[i] },
        ]);
        const prop = breakables[bId];
        prop.sampleIdx = tm.sampleIdx;
        prop.tier = tm.tier;
        prop.side = tm.side;
        prop.baseGroundY = tm.groundY;
        prop.hitCooldown = 0;
      }
      tireInst.instanceMatrix.needsUpdate = true;
      if (tireInst.instanceColor) tireInst.instanceColor.needsUpdate = true;
      tireInst.castShadow = !lowPower;
      tireInst.receiveShadow = true;
      tireInst.frustumCulled = false;
      tireInst.computeBoundingSphere();
      group.add(tireInst);
    }

    if (stakeMatrices.length > 0) {
      const stakeInst = new THREE.InstancedMesh(stakeGeo, stakeMat, stakeMatrices.length);
      for (let i = 0; i < stakeMatrices.length; i++) {
        stakeInst.setMatrixAt(i, stakeMatrices[i]);
      }
      stakeInst.instanceMatrix.needsUpdate = true;
      stakeInst.computeBoundingSphere();
      group.add(stakeInst);
    }

    disposables.push(tireTex, tireGeo, tireMat, stakeGeo, stakeMat);
  } else if (isHill) {
    // Shiradi Hill Circuit: Iconic Bright Safety-Yellow Mountain Guardrails hugging both edges of the Ghat cliff road!
    const leftRailGeo = buildGuardrailGeometry(samples, -barrierOffset, 0.96);
    const rightRailGeo = buildGuardrailGeometry(samples, barrierOffset, 0.96);
    const yellowRailMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0xb48c14 : 0xfacc15,
      roughness: 0.38,
      metalness: 0.28,
      emissive: isNight ? 0x3b2c04 : 0x000000,
      emissiveIntensity: isNight ? 0.55 : 0,
      side: THREE.DoubleSide,
    });
    const leftRail = new THREE.Mesh(leftRailGeo, yellowRailMat);
    const rightRail = new THREE.Mesh(rightRailGeo, yellowRailMat);
    leftRail.castShadow = !lowPower;
    rightRail.castShadow = !lowPower;
    leftRail.receiveShadow = true;
    rightRail.receiveShadow = true;
    group.add(leftRail, rightRail);

    // Deeply anchored dark steel cliff-side guardrail posts
    const hillPostGeo = new THREE.BoxGeometry(0.16, 1.85, 0.16);
    hillPostGeo.translate(0, 0.12, 0);
    const hillPostMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.6,
    });
    const hillPostStep = 4;
    const hillPostMatrices: THREE.Matrix4[] = [];
    for (let i = 0; i < samples.length; i += hillPostStep) {
      const s = samples[i];
      if (isOnSrisailamSpan(s.pos.x, s.pos.z)) continue;
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      for (const side of [-1, 1] as const) {
        const px = s.pos.x + s.right.x * side * (barrierOffset + 0.12);
        const pz = s.pos.z + s.right.z * side * (barrierOffset + 0.12);
        dummy.position.set(px, s.pos.y, pz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hillPostMatrices.push(dummy.matrix.clone());
      }
    }
    if (hillPostMatrices.length > 0) {
      const hillPostInst = new THREE.InstancedMesh(hillPostGeo, hillPostMat, hillPostMatrices.length);
      for (let i = 0; i < hillPostMatrices.length; i++) {
        hillPostInst.setMatrixAt(i, hillPostMatrices[i]);
      }
      hillPostInst.instanceMatrix.needsUpdate = true;
      hillPostInst.computeBoundingSphere();
      group.add(hillPostInst);
    }
    disposables.push(leftRailGeo, rightRailGeo, yellowRailMat, hillPostGeo, hillPostMat);
  } else {
    // Racing Track / Stadium (Armco barrier)
    const leftRailGeo = buildGuardrailGeometry(samples, -barrierOffset, 1.08);
    const rightRailGeo = buildGuardrailGeometry(samples, barrierOffset, 1.08);
    const railMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x64748b : 0xdbe4ef,
      roughness: 0.4,
      metalness: 0.65,
      side: THREE.DoubleSide,
    });
    const leftRail = new THREE.Mesh(leftRailGeo, railMat);
    const rightRail = new THREE.Mesh(rightRailGeo, railMat);
    leftRail.castShadow = !lowPower;
    rightRail.castShadow = !lowPower;
    group.add(leftRail, rightRail);
    disposables.push(leftRailGeo, rightRailGeo, railMat);

    // Decorative wooden ranch fencing outside the perimeter on Racing/Hill meadow corners
    const extPostGeo = new THREE.BoxGeometry(0.24, 1.8, 0.24);
    extPostGeo.translate(0, 0.42, 0);
    const extRailGeo = new THREE.BoxGeometry(0.11, 0.15, 1.0);
    const extWoodMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x4b311d : 0x7e4d26,
      roughness: 0.9,
      flatShading: true,
    });
    const extPosts: THREE.Matrix4[] = [];
    const extRails: THREE.Matrix4[] = [];
    const extFenceMeta: Array<{
      midX: number;
      midY: number;
      midZ: number;
      postIdx: number;
      railIdx0: number;
      railIdx1: number;
      halfD: number;
      cosYaw: number;
      sinYaw: number;
      sampleIdx: number;
    }> = [];
    for (let i = 36; i < samples.length - 20; i += 4) {
      if (i % 90 > 44) continue;
      const s = samples[i];
      const sNext = samples[(i + 4) % samples.length];
      const lat = barrierOffset + 3.2;
      const px = s.pos.x + s.right.x * lat;
      const pz = s.pos.z + s.right.z * lat;
      const nx = sNext.pos.x + sNext.right.x * lat;
      const nz = sNext.pos.z + sNext.right.z * lat;
      const py = sampleRoadsideGroundY(px, pz, s.pos.y, lat);
      const ny = sampleRoadsideGroundY(nx, nz, sNext.pos.y, lat);
      const dx = nx - px;
      const dy = ny - py;
      const dz = nz - pz;
      const segLen = Math.hypot(dx, dy, dz);
      const yaw = Math.atan2(dx, dz);

      const postIdx = extPosts.length;
      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      extPosts.push(dummy.matrix.clone());

      const railIdx0 = extRails.length;
      for (const ry of [0.48, 0.96]) {
        dummy.position.set((px + nx) * 0.5, (py + ny) * 0.5 + ry, (pz + nz) * 0.5);
        dummy.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), yaw, 0);
        dummy.scale.set(1, 1, segLen + 0.14);
        dummy.updateMatrix();
        extRails.push(dummy.matrix.clone());
      }

      const horizLen = Math.hypot(dx, dz);
      extFenceMeta.push({
        midX: (px + nx) * 0.5,
        midY: (py + ny) * 0.5,
        midZ: (pz + nz) * 0.5,
        postIdx,
        railIdx0,
        railIdx1: railIdx0 + 1,
        halfD: horizLen * 0.5 + 0.14,
        cosYaw: Math.cos(yaw),
        sinYaw: Math.sin(yaw),
        sampleIdx: i,
      });
    }
    let extPInst: THREE.InstancedMesh | null = null;
    let extRInst: THREE.InstancedMesh | null = null;
    if (extPosts.length > 0) {
      extPInst = new THREE.InstancedMesh(extPostGeo, extWoodMat, extPosts.length);
      extPosts.forEach((m, idx) => extPInst!.setMatrixAt(idx, m));
      extPInst.instanceMatrix.needsUpdate = true;
      extPInst.computeBoundingSphere();
      group.add(extPInst);
    }
    if (extRails.length > 0) {
      extRInst = new THREE.InstancedMesh(extRailGeo, extWoodMat, extRails.length);
      extRails.forEach((m, idx) => extRInst!.setMatrixAt(idx, m));
      extRInst.instanceMatrix.needsUpdate = true;
      extRInst.computeBoundingSphere();
      group.add(extRInst);
    }
    if (extPInst && extRInst) {
      for (const fm of extFenceMeta) {
        const breakableId = registerBreakable('fence', fm.midX, fm.midY, fm.midZ, fm.midY + 0.06, [
          { mesh: extPInst, instanceId: fm.postIdx, worldMatrix: extPosts[fm.postIdx] },
          { mesh: extRInst, instanceId: fm.railIdx0, worldMatrix: extRails[fm.railIdx0] },
          { mesh: extRInst, instanceId: fm.railIdx1, worldMatrix: extRails[fm.railIdx1] },
        ]);
        boxColliders.push({
          x: fm.midX,
          z: fm.midZ,
          halfW: 0.3,
          halfD: fm.halfD,
          cosYaw: fm.cosYaw,
          sinYaw: fm.sinYaw,
          sampleIdx: fm.sampleIdx,
          breakableId,
        });
      }
    }
    disposables.push(extPostGeo, extRailGeo, extWoodMat);
  }

  // 6. Iconic Red-and-White Trackside Marker Bollards (non-city, non-Area 83 & non-Shiradi circuits — knock-downable!)
  if (!isCity && !isOffroad && !isHill) {
    const bollardGeo = new THREE.CylinderGeometry(0.16, 0.18, 1.65, 8);
    bollardGeo.translate(0, 0.52, 0);
    const bollardMat = new THREE.MeshStandardMaterial({
      map: bollardTex,
      roughness: 0.42,
      metalness: 0.08,
      emissive: isNight ? 0x3b1818 : 0x000000,
      emissiveIntensity: isNight ? 0.5 : 0,
    });
    const bollardMatrices: THREE.Matrix4[] = [];
    const bollardMeta: Array<{ x: number; y: number; z: number; groundY: number; sampleIdx: number }> = [];
    const bollardStep = isGoKart ? 10 : 8;
    for (let i = 14; i < samples.length - 8; i += bollardStep) {
      if (diversions.some((d) => i >= d.startIdx - 8 && i <= d.endIdx + 8)) continue;
      const s = samples[i];
      const bollardLat = halfRoad + kerbWidth + (isOffroad ? 2.4 : runOffWidth + 1.15);
      const sides = isOffroad ? [-1, 1] : [-1];
      for (const side of sides) {
        if (isOffroad && side === 1 && i % 66 < 46) continue;
        const bx = s.pos.x + s.right.x * side * bollardLat;
        const bz = s.pos.z + s.right.z * side * bollardLat;
        const groundY = sampleRoadsideGroundY(bx, bz, s.pos.y, bollardLat);
        const by = groundY - 0.02;
        dummy.position.set(bx, by, bz);
        dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bollardMatrices.push(dummy.matrix.clone());
        bollardMeta.push({ x: bx, y: by, z: bz, groundY, sampleIdx: i });
      }
    }
    if (bollardMatrices.length > 0) {
      const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardMatrices.length);
      bollardMatrices.forEach((m, idx) => {
        bollardInst.setMatrixAt(idx, m);
        const meta = bollardMeta[idx];
        const breakableId = registerBreakable('bollard', meta.x, meta.y, meta.z, meta.groundY, [
          { mesh: bollardInst, instanceId: idx, worldMatrix: m },
        ]);
        poleColliders.push({
          x: meta.x,
          z: meta.z,
          radius: 0.26,
          sampleIdx: meta.sampleIdx,
          breakableId,
        });
      });
      bollardInst.instanceMatrix.needsUpdate = true;
      bollardInst.castShadow = !lowPower;
      bollardInst.computeBoundingSphere();
      group.add(bollardInst);
    }
    disposables.push(bollardGeo, bollardMat);
  }

  // 7. Start / Finish Line Strip + Starting Grid Boxes + Overhead Gantry
  const startSample = samples[0];
  const startAngle = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const lineGeo = new THREE.PlaneGeometry(roadWidth - 0.6, 3.6);
  lineGeo.rotateX(-Math.PI / 2);
  const lineMat = new THREE.MeshStandardMaterial({
    map: checkerTex,
    roughness: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const startLine = new THREE.Mesh(lineGeo, lineMat);
  startLine.position.set(startSample.pos.x, startSample.pos.y + 0.12, startSample.pos.z);
  startLine.rotation.y = startAngle;
  group.add(startLine);
  disposables.push(lineGeo, lineMat);

  const gridLineGeo = new THREE.PlaneGeometry(2.5, 0.26);
  gridLineGeo.rotateX(-Math.PI / 2);
  const gridSideGeo = new THREE.PlaneGeometry(0.22, 2.1);
  gridSideGeo.rotateX(-Math.PI / 2);
  const gridMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  for (let slot = 0; slot < 15; slot++) {
    const backIdx = (samples.length - (4 + slot * 3)) % samples.length;
    const gs = samples[backIdx];
    const laneSign = slot % 2 === 0 ? -1 : 1;
    const lat = laneSign * (isCity ? 2.25 : isGoKart ? 2.4 : 2.9);
    const slotGroup = new THREE.Group();
    slotGroup.position.set(
      gs.pos.x + gs.right.x * lat,
      gs.pos.y + 0.12,
      gs.pos.z + gs.right.z * lat
    );
    slotGroup.rotation.y = Math.atan2(gs.tangent.x, gs.tangent.z);
    const frontBar = new THREE.Mesh(gridLineGeo, gridMat);
    frontBar.position.set(0, 0, 2.4);
    const leftBar = new THREE.Mesh(gridSideGeo, gridMat);
    leftBar.position.set(-1.14, 0, 1.45);
    const rightBar = new THREE.Mesh(gridSideGeo, gridMat);
    rightBar.position.set(1.14, 0, 1.45);
    slotGroup.add(frontBar, leftBar, rightBar);
    group.add(slotGroup);
  }
  disposables.push(gridLineGeo, gridSideGeo, gridMat);

  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startSample.pos);
  gantryGroup.rotation.y = startAngle;

  if (isOffroad || isHill) {
    // Iconic Area 83 & Shiradi Hill Circuit Arched Black & Red/White Checkered START / FINISH Gantry
    const archDarkMat = new THREE.MeshStandardMaterial({
      color: 0x151a22,
      roughness: 0.48,
      metalness: 0.35,
    });
    const archRedMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.42,
      metalness: 0.18,
    });
    const archCheckMat = new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.45,
      metalness: 0.12,
    });
    const archBannerMat = new THREE.MeshStandardMaterial({
      map: gantryBannerTex,
      roughness: 0.36,
      metalness: 0.18,
      emissive: 0x18181b,
      emissiveIntensity: isNight ? 0.72 : 0.14,
    });
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x262d38,
      roughness: 0.5,
      metalness: 0.68,
    });

    const colSpan = halfRoad + 2.35;
    const colGeo = new THREE.BoxGeometry(1.75, 9.6, 1.85);
    const colStripeGeo = new THREE.BoxGeometry(0.32, 7.2, 1.92);
    const shoulderGeo = new THREE.BoxGeometry(2.35, 2.35, 1.92);
    const headerGeo = new THREE.BoxGeometry(roadWidth + 2.6, 2.35, 1.88);
    const headerRedCapGeo = new THREE.BoxGeometry(roadWidth + 5.6, 0.32, 1.98);
    const trussBarGeo = new THREE.BoxGeometry(roadWidth + 4.4, 0.24, 0.24);
    const podGeo = new THREE.BoxGeometry(0.95, 0.44, 0.34);
    const podMat = new THREE.MeshStandardMaterial({
      color: 0xe5252b,
      emissive: 0xe5252b,
      emissiveIntensity: isNight ? 1.65 : 0.9,
      roughness: 0.2,
    });

    for (const side of [-1, 1] as const) {
      const col = new THREE.Mesh(colGeo, archDarkMat);
      col.position.set(side * colSpan, 2.6, 0);
      col.castShadow = !lowPower;
      const stripe = new THREE.Mesh(colStripeGeo, archRedMat);
      stripe.position.set(side * (colSpan - 0.55), 3.6, 0);
      // Chamfered red-and-white checkered arch shoulder corner blocks
      const shoulder = new THREE.Mesh(shoulderGeo, archCheckMat);
      shoulder.position.set(side * (colSpan - 0.65), 7.55, 0);
      shoulder.rotation.z = side * -0.28;
      shoulder.castShadow = !lowPower;
      gantryGroup.add(col, stripe, shoulder);

      poleColliders.push({
        x: startSample.pos.x + startSample.right.x * side * colSpan,
        z: startSample.pos.z + startSample.right.z * side * colSpan,
        radius: 0.92,
        sampleIdx: 0,
      });
    }

    const headerMesh = new THREE.Mesh(headerGeo, [
      archDarkMat,
      archDarkMat,
      archRedMat,
      archDarkMat,
      archBannerMat,
      archBannerMat,
    ]);
    headerMesh.position.set(0, 7.85, 0);
    headerMesh.castShadow = !lowPower;
    const headerRedCap = new THREE.Mesh(headerRedCapGeo, archRedMat);
    headerRedCap.position.set(0, 9.08, 0);

    // Lower overhead steel timing truss & race start lights slung under the arch
    const upperTruss = new THREE.Mesh(trussBarGeo, trussMat);
    upperTruss.position.set(0, 5.55, 0);
    const lowerTruss = new THREE.Mesh(trussBarGeo, trussMat);
    lowerTruss.position.set(0, 5.15, 0);
    for (let p = -2; p <= 2; p++) {
      const pod = new THREE.Mesh(podGeo, podMat);
      pod.position.set(p * 2.0, 5.35, 0.24);
      gantryGroup.add(pod);
    }

    gantryGroup.add(headerMesh, headerRedCap, upperTruss, lowerTruss);
    group.add(gantryGroup);
    disposables.push(
      archDarkMat,
      archRedMat,
      archCheckMat,
      archBannerMat,
      trussMat,
      colGeo,
      colStripeGeo,
      shoulderGeo,
      headerGeo,
      headerRedCapGeo,
      trussBarGeo,
      podGeo,
      podMat
    );
  } else if (isCity) {
    // Authentic Narrow Indian Bazaar Street Overhead Welcome Banner & Slender Iron Street Arch
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.18, 8.2, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x262b31, roughness: 0.56, metalness: 0.55 });
    const spanLat = halfRoad + 1.15;
    for (const side of [-1, 1] as const) {
      const p = new THREE.Mesh(poleGeo, poleMat);
      p.position.set(side * spanLat, 4.1, 0);
      gantryGroup.add(p);
      poleColliders.push({
        x: startSample.pos.x + startSample.right.x * side * spanLat,
        z: startSample.pos.z + startSample.right.z * side * spanLat,
        radius: 0.26,
        sampleIdx: 0,
      });
    }
    const bannerGeo = new THREE.BoxGeometry(roadWidth + 2.3, 1.38, 0.22);
    const bannerMat = new THREE.MeshStandardMaterial({
      map: gantryBannerTex,
      roughness: 0.52,
      metalness: 0.08,
      emissive: 0x18181b,
      emissiveIntensity: isNight ? 0.55 : 0.06,
    });
    const banner = new THREE.Mesh(bannerGeo, [poleMat, poleMat, poleMat, poleMat, bannerMat, bannerMat]);
    banner.position.set(0, 6.75, 0);
    const wireBarGeo = new THREE.BoxGeometry(roadWidth + 2.5, 0.10, 0.10);
    const wireBarTop = new THREE.Mesh(wireBarGeo, poleMat);
    wireBarTop.position.set(0, 7.52, 0);
    const wireBarBot = new THREE.Mesh(wireBarGeo, poleMat);
    wireBarBot.position.set(0, 5.96, 0);
    gantryGroup.add(banner, wireBarTop, wireBarBot);
    group.add(gantryGroup);
    disposables.push(poleGeo, poleMat, bannerGeo, bannerMat, wireBarGeo);
  } else {
    // Deeply anchored gantry pillars extending 2.4m below track datum so they never float on sloped/embanked starts
    const pillarGeo = new THREE.BoxGeometry(1.1, 11.0, 1.3);
    const gantryMetalMat = new THREE.MeshStandardMaterial({
      color: 0x162235,
      roughness: 0.4,
      metalness: 0.55,
    });
    const leftPillar = new THREE.Mesh(pillarGeo, gantryMetalMat);
    leftPillar.position.set(-(halfRoad + 2.4), 3.1, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, gantryMetalMat);
    rightPillar.position.set(halfRoad + 2.4, 3.1, 0);
    for (const side of [-1, 1]) {
      poleColliders.push({
        x: startSample.pos.x + startSample.right.x * side * (halfRoad + 2.4),
        z: startSample.pos.z + startSample.right.z * side * (halfRoad + 2.4),
        radius: 0.65,
        sampleIdx: 0,
      });
    }

    const bridgeGeo = new THREE.BoxGeometry(roadWidth + 6.2, 2.2, 1.45);
    const bridgeBannerMat = new THREE.MeshStandardMaterial({
      map: gantryBannerTex,
      roughness: 0.38,
      metalness: 0.25,
      emissive: 0x1e293b,
      emissiveIntensity: isNight ? 0.65 : 0.15,
    });
    const bridgeMesh = new THREE.Mesh(bridgeGeo, [
      gantryMetalMat,
      gantryMetalMat,
      gantryMetalMat,
      gantryMetalMat,
      bridgeBannerMat,
      bridgeBannerMat,
    ]);
    bridgeMesh.position.set(0, 7.8, 0);

    const accentBarGeo = new THREE.BoxGeometry(roadWidth + 5.8, 0.28, 1.55);
    const accentBarMat = new THREE.MeshStandardMaterial({
      color: 0xffd014,
      emissive: 0xffd014,
      emissiveIntensity: isNight ? 1.4 : 0.35,
      roughness: 0.3,
    });
    const accentBar = new THREE.Mesh(accentBarGeo, accentBarMat);
    accentBar.position.set(0, 6.62, 0);

    const podGeo = new THREE.BoxGeometry(1.1, 0.5, 0.38);
    const podMat = new THREE.MeshStandardMaterial({
      color: 0xe5252b,
      emissive: 0xe5252b,
      emissiveIntensity: isNight ? 1.6 : 0.85,
      roughness: 0.2,
    });
    for (let p = -2; p <= 2; p++) {
      const pod = new THREE.Mesh(podGeo, podMat);
      pod.position.set(p * 2.1, 6.22, 0.78);
      gantryGroup.add(pod);
    }

    gantryGroup.add(leftPillar, rightPillar, bridgeMesh, accentBar);
    group.add(gantryGroup);
    disposables.push(pillarGeo, gantryMetalMat, bridgeGeo, bridgeBannerMat, accentBarGeo, accentBarMat, podGeo, podMat);
  }

  // 8. Start-Straight Grandstands / Pit Canopies (for Racing & Go-Kart; custom paddock for Area 83 & Shiradi; city blocks for City!)
  if (!isOffroad && !isHill && !isCity && !isStadium) {
    const standBaseH = isGoKart ? 4.2 : 6.5;
    const standPlinthDepth = 4.0;
    const standGeo = new THREE.BoxGeometry(isGoKart ? 5.5 : 8, standBaseH + standPlinthDepth, isGoKart ? 26 : 42);
    const standRoofGeo = new THREE.BoxGeometry(isGoKart ? 6.8 : 9.5, 0.45, isGoKart ? 28 : 44);
    const standMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75, metalness: 0.2 });
    const roofMat = new THREE.MeshStandardMaterial({
      color: isGoKart ? 0xdc2626 : 0xf1f5f9,
      roughness: 0.4,
      metalness: 0.35,
    });

    for (const side of [-1, 1]) {
      const stand = new THREE.Group();
      const base = new THREE.Mesh(standGeo, standMat);
      // Extends 4.0m below datum into terrain so grandstands never hover on hillsides from any camera angle
      base.position.y = (standBaseH - standPlinthDepth) * 0.5;
      base.castShadow = !lowPower;
      const roof = new THREE.Mesh(standRoofGeo, roofMat);
      roof.position.y = isGoKart ? 4.8 : 7.4;
      stand.add(base, roof);
      const gx = startSample.pos.x + startSample.right.x * side * (barrierOffset + (isGoKart ? 7.5 : 10));
      const gz = startSample.pos.z - (isGoKart ? 14 : 22);
      const standY = Math.min(startSample.pos.y, sampleMeshGroundY(gx, gz) + 0.15);
      stand.position.set(gx, standY, gz);
      group.add(stand);
      boxColliders.push({
        x: gx,
        z: gz,
        halfW: isGoKart ? 2.75 : 4.0,
        halfD: isGoKart ? 13.0 : 21.0,
        cosYaw: 1,
        sinYaw: 0,
        sampleIdx: 0,
      });
    }
    disposables.push(standGeo, standRoofGeo, standMat, roofMat);
  }

  // Helper: check clearance from track centerline
  const isClearOfTrack = (x: number, z: number, minClearance: number): boolean => {
    const minSq = minClearance * minClearance;
    for (let i = 0; i < samples.length; i += 4) {
      const dx = samples[i].pos.x - x;
      const dz = samples[i].pos.z - z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    return true;
  };

  // City-aware exact footprint clearance check: ensures NO corner of a building ever protrudes into the narrow road!
  const isClearOfCityRoad = (x: number, z: number, halfFootprint: number): boolean => {
    for (let i = 0; i < samples.length; i += 3) {
      const s = samples[i];
      const dx = s.pos.x - x;
      const dz = s.pos.z - z;
      const localClear = cityHalfRoadAt(i) + 1.75 + halfFootprint;
      if (dx * dx + dz * dz < localClear * localClear) return false;
    }
    return true;
  };
  const isCityBoxClear = (
    cx: number,
    cz: number,
    halfW: number,
    halfD: number,
    yaw: number,
    curbMargin = 1.65
  ): boolean => {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    // Test center + 4 footprint corners against every spline sample so buildings hug tight without ever clipping road!
    const pts: Array<[number, number]> = [
      [cx, cz],
      [cx + cosY * halfW + sinY * halfD, cz - sinY * halfW + cosY * halfD],
      [cx - cosY * halfW + sinY * halfD, cz + sinY * halfW + cosY * halfD],
      [cx + cosY * halfW - sinY * halfD, cz - sinY * halfW - cosY * halfD],
      [cx - cosY * halfW - sinY * halfD, cz + sinY * halfW - cosY * halfD],
    ];
    for (let i = 0; i < samples.length; i += 2) {
      const s = samples[i];
      const minClear = cityHalfRoadAt(i) + curbMargin;
      const minSq = minClear * minClear;
      for (let p = 0; p < pts.length; p++) {
        const dx = s.pos.x - pts[p][0];
        const dz = s.pos.z - pts[p][1];
        if (dx * dx + dz * dz < minSq) return false;
      }
    }
    return true;
  };

  // 9. Collidable Trackside Streetlamp Poles (Floodlights on Night/Stadium/Go-Kart; Indian utility poles built inside isCity block)
  if ((isNight || isGoKart || isStadium) && !isCity) {
    const postGeo = isCity
      ? new THREE.CylinderGeometry(0.11, 0.24, 6.8, 8)
      : new THREE.CylinderGeometry(0.13, 0.19, 9.8, 6);
    postGeo.translate(0, isCity ? 3.4 : 3.7, 0);
    const postMat = new THREE.MeshStandardMaterial({
      color: isCity ? 0x1a1e22 : 0x475569,
      roughness: isCity ? 0.38 : 0.45,
      metalness: isCity ? 0.78 : 0.72,
    });
    const lampBulbGeo = isCity
      ? new THREE.SphereGeometry(0.36, 8, 8)
      : new THREE.BoxGeometry(1.6, 0.28, 0.48);
    const lampBulbMat = new THREE.MeshStandardMaterial({
      color: isCity ? 0xfff8e1 : isNight ? 0xfef9c3 : 0xe2e8f0,
      emissive: isCity ? (isNight ? 0xffbf5e : isEvening ? 0xffcf77 : 0xfff3c4) : isNight ? 0xf59e0b : 0x000000,
      emissiveIntensity: isCity ? (isNight ? 2.4 : isEvening ? 1.55 : 0.45) : isNight ? 2.2 : 0.0,
      roughness: 0.18,
    });

    const step = isGoKart ? 24 : isCity ? 24 : 20;
    const lampIndices: number[] = [];
    for (let i = 0; i < samples.length; i += step) {
      // Keep City Track flared diversion lanes clear of side poles
      if (isCity && diversions.some((d) => i >= d.startIdx - 8 && i <= d.endIdx + 8)) continue;
      lampIndices.push(i);
    }

    const postInst = new THREE.InstancedMesh(postGeo, postMat, lampIndices.length * 2);
    const bulbInst = new THREE.InstancedMesh(lampBulbGeo, lampBulbMat, lampIndices.length * 2);
    // Decorative wrought-iron lantern collars & bracket arms for authentic Italian streetlamps
    const armGeo = isCity ? new THREE.BoxGeometry(0.95, 0.1, 0.1) : null;
    const armInst = isCity && armGeo ? new THREE.InstancedMesh(armGeo, postMat, lampIndices.length * 2) : null;
    let idx = 0;
    for (const si of lampIndices) {
      const s = samples[si];
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      // Plant streetlamps cleanly back on the sidewalk so main road stays clear & hits knock poles down!
      const poleLat = isCity ? cityHalfRoadAt(si) + 1.08 : barrierOffset - 0.15;
      for (const side of [-1, 1]) {
        const px = s.pos.x + s.right.x * side * poleLat;
        const py = s.pos.y + (isCity ? 0.18 : 0);
        const pz = s.pos.z + s.right.z * side * poleLat;
        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const postMat4 = dummy.matrix.clone();
        postInst.setMatrixAt(idx, postMat4);

        const parts: Array<{ mesh: THREE.InstancedMesh; instanceId: number; worldMatrix: THREE.Matrix4 }> = [
          { mesh: postInst, instanceId: idx, worldMatrix: postMat4 },
        ];

        if (isCity) {
          if (armInst) {
            dummy.position.set(px - s.right.x * side * 0.42, s.pos.y + 6.72, pz - s.right.z * side * 0.42);
            dummy.rotation.set(0, yaw, 0);
            dummy.updateMatrix();
            const armMat4 = dummy.matrix.clone();
            armInst.setMatrixAt(idx, armMat4);
            parts.push({ mesh: armInst, instanceId: idx, worldMatrix: armMat4 });
          }
          dummy.position.set(px - s.right.x * side * 0.78, s.pos.y + 7.04, pz - s.right.z * side * 0.78);
        } else {
          dummy.position.set(px - s.right.x * side * 1.1, s.pos.y + 8.4, pz - s.right.z * side * 1.1);
        }
        dummy.updateMatrix();
        const bulbMat4 = dummy.matrix.clone();
        bulbInst.setMatrixAt(idx, bulbMat4);
        parts.push({ mesh: bulbInst, instanceId: idx, worldMatrix: bulbMat4 });

        // Register every streetlamp pole as a knock-downable BreakableProp!
        const breakableId = registerBreakable('pole', px, py, pz, s.pos.y + 0.1, parts);
        poleColliders.push({
          x: px,
          z: pz,
          radius: isCity ? 0.26 : 0.34,
          sampleIdx: si,
          breakableId,
        });
        idx++;
      }
    }
    postInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    bulbInst.computeBoundingSphere();
    group.add(postInst, bulbInst);
    if (armInst && armGeo) {
      armInst.instanceMatrix.needsUpdate = true;
      armInst.computeBoundingSphere();
      group.add(armInst);
      disposables.push(armGeo);
    }
    disposables.push(postGeo, postMat, lampBulbGeo, lampBulbMat);
  }

  // =========================================================================
  // 10. REFERENCE-ART TRACKSIDE SCENERY:
  //     - Sparkling Trackside Alpine Ponds (turquoise water + pebble banks)
  //     - 4-Part Stylized Layered Low-Poly Pine Forests
  //     - Faceted Angular Grey Boulders
  //     - Lush Low-Poly Meadow Bushes & Shrub Tufts
  //     - Fallen Bark Timber Logs with Tan Cut Ends
  // =========================================================================
  let seed = isOffroad ? 991 : isGoKart ? 547 : 217;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  // A. Scenic Sparkling Turquoise Trackside Ponds (alpine / meadow tracks only — never in City, Area 83 Woodland, or Shiradi Gorge!)
  const pondCenters: Array<{ x: number; y: number; z: number; rx: number; rz: number }> = [];
  if (!isCity && !isOffroad && !isHill) {
    // Keep ponds in naturally level meadow clearings (never on steep hillsides like off-road start!)
    const candidatePondIndices = isGoKart
      ? [45, 295]
      : isOffroad || isHill
      ? [155, 285, 465]
      : [34, 210, 440];
    const pondWaterMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x113654 : isEvening ? 0x3b8fb8 : 0x2eb2e8,
      roughness: 0.16,
      metalness: 0.25,
      flatShading: true,
    });
    const pondBankMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x4b463d : 0xd2bf9b,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: true,
    });
    const pondCircleGeo = new THREE.CircleGeometry(1, 16);
    pondCircleGeo.rotateX(-Math.PI / 2);
    // Deep flared earthen shoreline basin (12m downward skirt) so pond edges ALWAYS anchor deeply into terrain!
    const pondBasinGeo = new THREE.CylinderGeometry(1.0, 1.38, 12.0, 16);
    pondBasinGeo.translate(0, -6.0, 0);
    disposables.push(pondWaterMat, pondBankMat, pondCircleGeo, pondBasinGeo);

    for (const si of candidatePondIndices) {
      const s = samples[si % samples.length];
      const rx = isGoKart ? 11 : isOffroad || isHill ? 13 : 17;
      const rz = isGoKart ? 18 : isOffroad || isHill ? 20 : 28;
      const dist = barrierOffset + rx + 8.5;
      const px = s.pos.x + s.right.x * dist;
      const pz = s.pos.z + s.right.z * dist;
      if (!isClearOfTrack(px, pz, barrierOffset + rx + 4.0)) continue;

      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const probeOffsets: Array<[number, number]> = [
        [0, 0],
        [rx, 0],
        [-rx, 0],
        [0, rz],
        [0, -rz],
        [rx * 0.72, rz * 0.72],
        [-rx * 0.72, rz * 0.72],
        [rx * 0.72, -rz * 0.72],
        [-rx * 0.72, -rz * 0.72],
      ];
      let minH = Infinity;
      let maxH = -Infinity;
      let sumH = 0;
      for (const [lx, lz] of probeOffsets) {
        const wx = px + lx * cosY + lz * sinY;
        const wz = pz - lx * sinY + lz * cosY;
        const h = sampleMeshGroundY(wx, wz);
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
        sumH += h;
      }
      // Never place a flat pond basin across a steep hillside where it would protrude like floating land!
      if (maxH - minH > 2.2) continue;

      const avgH = sumH / probeOffsets.length;
      const py = Math.max(avgH + 0.08, maxH - 0.18);

      const bankMesh = new THREE.Mesh(pondBasinGeo, pondBankMat);
      bankMesh.position.set(px, py - 0.04, pz);
      bankMesh.rotation.y = yaw;
      bankMesh.scale.set(rx + 2.4, 1, rz + 2.6);
      group.add(bankMesh);

      const waterMesh = new THREE.Mesh(pondCircleGeo, pondWaterMat);
      waterMesh.position.set(px, py + 0.04, pz);
      waterMesh.rotation.y = yaw;
      waterMesh.scale.set(rx, 1, rz);
      group.add(waterMesh);

      pondCenters.push({ x: px, y: py, z: pz, rx: rx + 3.5, rz: rz + 3.5 });
    }
  }

  const isInsidePond = (x: number, z: number): boolean => {
    for (const p of pondCenters) {
      const dx = (x - p.x) / p.rx;
      const dz = (z - p.z) / p.rz;
      if (dx * dx + dz * dz < 1.15) return true;
    }
    return false;
  };

  // B. 4-Part Layered Trees: Sunlit Broadleaf Woodland / Western Ghats Rainforest Canopies for Area 83 & Shiradi Hill, Layered Pines elsewhere!
  const isBroadleafForest = isOffroad || isHill;
  const trunkGeo = isBroadleafForest
    ? new THREE.CylinderGeometry(0.44, 0.9, 5.8, 7)
    : new THREE.CylinderGeometry(0.4, 0.78, 5.2, 7);
  trunkGeo.translate(0, 1.85, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x3b2414 : isHill ? 0x523620 : isOffroad ? 0x6f4324 : 0x8e4e24,
    roughness: 0.92,
    metalness: 0.0,
    flatShading: true,
  });

  const tier1Geo = isBroadleafForest
    ? new THREE.DodecahedronGeometry(isHill ? 3.85 : 3.35, 1)
    : new THREE.ConeGeometry(3.45, 4.9, 7);
  if (isBroadleafForest) {
    tier1Geo.scale(1.22, 0.84, 1.16);
    tier1Geo.translate(-0.4, 5.7, 0.2);
  } else {
    tier1Geo.translate(0, 5.5, 0);
  }
  const tier1Mat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x15391d : isHill ? 0x225a24 : isOffroad ? 0x3c6922 : 0x2f8e27,
    roughness: 0.86,
    metalness: 0.02,
    flatShading: true,
  });

  const tier2Geo = isBroadleafForest
    ? new THREE.DodecahedronGeometry(isHill ? 3.15 : 2.72, 1)
    : new THREE.ConeGeometry(2.75, 4.7, 7);
  if (isBroadleafForest) {
    tier2Geo.scale(1.18, 0.8, 1.1);
    tier2Geo.translate(1.4, 7.2, -0.5);
  } else {
    tier2Geo.translate(0, 8.2, 0);
  }
  const tier2Mat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x1c4a24 : isHill ? 0x357a29 : isOffroad ? 0x5c8c26 : 0x49b82c,
    roughness: 0.82,
    metalness: 0.02,
    flatShading: true,
  });

  const tier3Geo = isBroadleafForest
    ? new THREE.DodecahedronGeometry(isHill ? 2.55 : 2.25, 1)
    : new THREE.ConeGeometry(1.95, 4.3, 7);
  if (isBroadleafForest) {
    tier3Geo.scale(1.12, 0.85, 1.08);
    tier3Geo.translate(-0.35, 8.7, 0.35);
  } else {
    tier3Geo.translate(0, 10.8, 0);
  }
  const tier3Mat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x245d2a : isHill ? 0x629e2e : isOffroad ? 0x89aa2e : 0x6dd136,
    roughness: 0.78,
    metalness: 0.02,
    flatShading: true,
  });

  // =========================================================================
  // 10B. SPECIALTY TRACK LANDMARKS (Area 83 Pit Paddock, City Skyline, Riverside River, Stadium Bowl)
  // =========================================================================
  const area83ClearZones: Array<{ x: number; z: number; r: number }> = [];
  if (isOffroad) {
    // Shared materials for Area 83 Raceway landmarks
    const steelFrameMat = new THREE.MeshStandardMaterial({ color: 0x252c36, roughness: 0.46, metalness: 0.65 });
    const whiteWallMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x8a929e : 0xeae6de,
      roughness: 0.78,
      metalness: 0.05,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x454a52 : 0x8b867d,
      roughness: 0.92,
      metalness: 0.04,
    });
    const timberMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x4a3220 : 0x855630,
      roughness: 0.88,
      metalness: 0.04,
    });
    const roofMetalMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x3b4454 : 0xb8bec8,
      roughness: 0.44,
      metalness: 0.45,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x1e293b : 0x1f2937,
      emissive: isNight ? 0xf59e0b : 0x000000,
      emissiveIntensity: isNight ? 0.55 : 0,
      roughness: 0.2,
      metalness: 0.75,
    });
    const spareTireMat = new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.9, metalness: 0.05 });
    const canopyMatBlue = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.62 });
    const canopyMatRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.62 });
    const canopyMatWhite = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 });
    const canopyMatYellow = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.55 });
    const spareTireGeo = new THREE.TorusGeometry(0.38, 0.17, 7, 12);
    spareTireGeo.rotateX(Math.PI / 2);

    // 1. Five Pop-Up Pit Paddock Canopy Tents flanking Start/Finish straight (Blue, White, Red, White)
    const canopyLegGeo = new THREE.BoxGeometry(0.14, 4.4, 0.14);
    const canopyRoofGeo = new THREE.ConeGeometry(4.1, 1.45, 4);
    canopyRoofGeo.rotateY(Math.PI / 4);
    const canopyValanceGeo = new THREE.BoxGeometry(5.6, 0.52, 5.6);
    const tableTopGeo = new THREE.BoxGeometry(2.8, 0.12, 1.1);
    const tableLegGeo = new THREE.BoxGeometry(2.5, 0.85, 0.9);

    const canopyPlacements: Array<{ idx: number; side: -1 | 1; lat: number; mat: THREE.Material }> = [
      // Outer South paddock just West of Start/Finish arch (Blue + White canopies)
      { idx: 12, side: -1, lat: barrierOffset + 6.4, mat: canopyMatWhite },
      { idx: 18, side: -1, lat: barrierOffset + 6.4, mat: canopyMatBlue },
      // Inner North paddock just East of Start/Finish arch (Blue + Red + White canopies)
      { idx: 742, side: 1, lat: barrierOffset + 6.2, mat: canopyMatWhite },
      { idx: 748, side: 1, lat: barrierOffset + 6.2, mat: canopyMatRed },
      { idx: 754, side: 1, lat: barrierOffset + 6.2, mat: canopyMatBlue },
    ];

    for (const cp of canopyPlacements) {
      const s = samples[cp.idx % samples.length];
      const cx = s.pos.x + s.right.x * cp.side * cp.lat;
      const cz = s.pos.z + s.right.z * cp.side * cp.lat;
      if (!isClearOfTrack(cx, cz, barrierOffset + 3.0)) continue;
      const gy = sampleMeshGroundY(cx, cz);
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);

      const tent = new THREE.Group();
      tent.position.set(cx, gy, cz);
      tent.rotation.y = yaw;

      for (const lx of [-2.6, 2.6]) {
        for (const lz of [-2.6, 2.6]) {
          const leg = new THREE.Mesh(canopyLegGeo, steelFrameMat);
          leg.position.set(lx, 1.0, lz);
          tent.add(leg);
        }
      }
      const valance = new THREE.Mesh(canopyValanceGeo, cp.mat);
      valance.position.y = 3.05;
      valance.castShadow = !lowPower;
      const roof = new THREE.Mesh(canopyRoofGeo, cp.mat);
      roof.position.y = 4.02;
      roof.castShadow = !lowPower;

      const tableTop = new THREE.Mesh(tableTopGeo, whiteWallMat);
      tableTop.position.set(0, 0.92, -0.4);
      const tableBase = new THREE.Mesh(tableLegGeo, steelFrameMat);
      tableBase.position.set(0, 0.44, -0.4);
      tent.add(valance, roof, tableTop, tableBase);

      // Stacked spare rally tires beside each pit tent
      for (let t = 0; t < 3; t++) {
        const st = new THREE.Mesh(spareTireGeo, spareTireMat);
        st.position.set(3.25, 0.18 + t * 0.34, 1.5);
        tent.add(st);
      }

      group.add(tent);
      area83ClearZones.push({ x: cx, z: cz, r: 7.5 });
      boxColliders.push({
        x: cx,
        z: cz,
        halfW: 2.8,
        halfD: 2.8,
        cosYaw: Math.cos(yaw),
        sinYaw: Math.sin(yaw),
        sampleIdx: cp.idx % samples.length,
      });
    }

    // 2. 2-Story Race Marshal Observation Tower beside Start/Finish straight
    const towerSample = samples[726 % samples.length];
    const towerLat = barrierOffset + 7.2;
    const tx = towerSample.pos.x + towerSample.right.x * towerLat;
    const tz = towerSample.pos.z + towerSample.right.z * towerLat;
    const ty = sampleMeshGroundY(tx, tz);
    const towerYaw = Math.atan2(towerSample.tangent.x, towerSample.tangent.z);

    const towerGroup = new THREE.Group();
    towerGroup.position.set(tx, ty, tz);
    towerGroup.rotation.y = towerYaw;

    const towerPostGeo = new THREE.BoxGeometry(0.24, 10.6, 0.24);
    const towerBraceGeo = new THREE.BoxGeometry(0.12, 5.4, 0.12);
    const towerDeckGeo = new THREE.BoxGeometry(5.0, 0.32, 5.0);
    const towerRailGeo = new THREE.BoxGeometry(5.0, 0.14, 0.14);
    const towerWallGeo = new THREE.BoxGeometry(4.8, 1.15, 0.16);
    const towerRoofGeo = new THREE.ConeGeometry(4.2, 2.0, 4);
    towerRoofGeo.rotateY(Math.PI / 4);

    for (const sx of [-2.2, 2.2]) {
      for (const sz of [-2.2, 2.2]) {
        const post = new THREE.Mesh(towerPostGeo, steelFrameMat);
        post.position.set(sx, 3.1, sz);
        post.castShadow = !lowPower;
        towerGroup.add(post);
      }
    }
    // Cross X-bracing under observation deck
    for (const sz of [-2.2, 2.2]) {
      const b1 = new THREE.Mesh(towerBraceGeo, steelFrameMat);
      b1.position.set(0, 2.15, sz);
      b1.rotation.z = 0.78;
      const b2 = new THREE.Mesh(towerBraceGeo, steelFrameMat);
      b2.position.set(0, 2.15, sz);
      b2.rotation.z = -0.78;
      towerGroup.add(b1, b2);
    }
    const deck = new THREE.Mesh(towerDeckGeo, timberMat);
    deck.position.y = 4.45;
    deck.castShadow = !lowPower;
    const midFloor = new THREE.Mesh(towerDeckGeo, concreteMat);
    midFloor.scale.set(1.06, 0.8, 1.06);
    midFloor.position.y = 0.08;
    const parapetFront = new THREE.Mesh(towerWallGeo, timberMat);
    parapetFront.position.set(0, 5.15, -2.32);
    const parapetBack = new THREE.Mesh(towerWallGeo, timberMat);
    parapetBack.position.set(0, 5.15, 2.32);
    const railL = new THREE.Mesh(towerRailGeo, steelFrameMat);
    railL.position.set(-2.35, 5.65, 0);
    railL.rotation.y = Math.PI / 2;
    const railR = new THREE.Mesh(towerRailGeo, steelFrameMat);
    railR.position.set(2.35, 5.65, 0);
    railR.rotation.y = Math.PI / 2;
    const towerRoof = new THREE.Mesh(towerRoofGeo, canopyMatWhite);
    towerRoof.position.y = 8.95;
    towerRoof.castShadow = !lowPower;

    towerGroup.add(midFloor, deck, parapetFront, parapetBack, railL, railR, towerRoof);
    group.add(towerGroup);
    area83ClearZones.push({ x: tx, z: tz, r: 9.0 });
    boxColliders.push({
      x: tx,
      z: tz,
      halfW: 2.6,
      halfD: 2.6,
      cosYaw: Math.cos(towerYaw),
      sinYaw: Math.sin(towerYaw),
      sampleIdx: 726 % samples.length,
    });

    // 3. White Concrete Timing & Pit Office Building at outer bottom-left corner near Turn 1
    const officeSample = samples[34];
    const officeLat = barrierOffset + 12.8;
    const ox = officeSample.pos.x - officeSample.right.x * officeLat;
    const oz = officeSample.pos.z - officeSample.right.z * officeLat;
    const oy = sampleMeshGroundY(ox, oz);
    const officeYaw = Math.atan2(officeSample.tangent.x, officeSample.tangent.z);

    const officeGroup = new THREE.Group();
    officeGroup.position.set(ox, oy, oz);
    officeGroup.rotation.y = officeYaw;

    const officePlinthGeo = new THREE.BoxGeometry(11.4, 3.6, 8.2);
    const officeBodyGeo = new THREE.BoxGeometry(10.8, 4.4, 7.6);
    const officeRoofLipGeo = new THREE.BoxGeometry(11.2, 0.55, 8.0);
    const officeAcGeo = new THREE.BoxGeometry(2.1, 1.0, 1.6);
    const officeWinGeo = new THREE.BoxGeometry(2.2, 1.35, 0.18);
    const officeDoorGeo = new THREE.BoxGeometry(1.4, 2.55, 0.18);

    const oPlinth = new THREE.Mesh(officePlinthGeo, concreteMat);
    oPlinth.position.y = -1.65;
    const oBody = new THREE.Mesh(officeBodyGeo, whiteWallMat);
    oBody.position.y = 2.2;
    oBody.castShadow = !lowPower;
    const oRoof = new THREE.Mesh(officeRoofLipGeo, roofMetalMat);
    oRoof.position.y = 4.55;
    const oAc = new THREE.Mesh(officeAcGeo, concreteMat);
    oAc.position.set(-2.4, 5.25, 0.8);
    const oWin1 = new THREE.Mesh(officeWinGeo, glassMat);
    oWin1.position.set(-2.6, 2.5, -3.82);
    const oWin2 = new THREE.Mesh(officeWinGeo, glassMat);
    oWin2.position.set(2.4, 2.5, -3.82);
    const oDoor = new THREE.Mesh(officeDoorGeo, steelFrameMat);
    oDoor.position.set(0, 1.32, -3.82);
    officeGroup.add(oPlinth, oBody, oRoof, oAc, oWin1, oWin2, oDoor);

    for (let stIdx = 0; stIdx < 4; stIdx++) {
      for (let t = 0; t < 3; t++) {
        const st = new THREE.Mesh(spareTireGeo, spareTireMat);
        st.position.set(6.4 + (stIdx % 2) * 1.15, 0.18 + t * 0.34, -2.0 + Math.floor(stIdx / 2) * 1.2);
        officeGroup.add(st);
      }
    }
    group.add(officeGroup);
    area83ClearZones.push({ x: ox, z: oz, r: 12.5 });
    boxColliders.push({
      x: ox,
      z: oz,
      halfW: 5.5,
      halfD: 4.0,
      cosYaw: Math.cos(officeYaw),
      sinYaw: Math.sin(officeYaw),
      sampleIdx: 34,
    });

    // 4. Hillside Open-Sided Timber Viewing Pavilion / Garage Shed overlooking upper north-east curve (near P25)
    let pavSampleIdx = 560;
    let bestPavDistSq = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const dx = samples[i].pos.x - 148;
      const dz = samples[i].pos.z + 156;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestPavDistSq) {
        bestPavDistSq = dSq;
        pavSampleIdx = i;
      }
    }
    const pavS = samples[pavSampleIdx];
    const pavLat = barrierOffset + 9.4;
    // Place on outer north-east hillside (-right or +right whichever is further from track center)
    let pavSide: -1 | 1 = -1;
    const pTestA = { x: pavS.pos.x - pavS.right.x * pavLat, z: pavS.pos.z - pavS.right.z * pavLat };
    const pTestB = { x: pavS.pos.x + pavS.right.x * pavLat, z: pavS.pos.z + pavS.right.z * pavLat };
    if (!isClearOfTrack(pTestA.x, pTestA.z, barrierOffset + 4.0) && isClearOfTrack(pTestB.x, pTestB.z, barrierOffset + 4.0)) {
      pavSide = 1;
    }
    const pavX = pavS.pos.x + pavS.right.x * pavSide * pavLat;
    const pavZ = pavS.pos.z + pavS.right.z * pavSide * pavLat;
    const pavY = sampleMeshGroundY(pavX, pavZ);
    const pavYaw = Math.atan2(pavS.tangent.x, pavS.tangent.z);

    const pavGroup = new THREE.Group();
    pavGroup.position.set(pavX, pavY, pavZ);
    pavGroup.rotation.y = pavYaw;

    const pavSlabGeo = new THREE.BoxGeometry(8.6, 4.2, 16.4);
    const pavPostGeo = new THREE.BoxGeometry(0.32, 4.8, 0.32);
    const pavBackWallGeo = new THREE.BoxGeometry(0.28, 3.6, 15.8);
    const pavRoofHalfGeo = new THREE.BoxGeometry(5.6, 0.24, 17.6);
    const pavGableSignGeo = new THREE.BoxGeometry(8.2, 1.1, 0.22);

    const pavSlab = new THREE.Mesh(pavSlabGeo, concreteMat);
    pavSlab.position.y = -1.9;
    const pavBackWall = new THREE.Mesh(pavBackWallGeo, whiteWallMat);
    pavBackWall.position.set(pavSide * 3.8, 1.9, 0);
    pavBackWall.castShadow = !lowPower;
    pavGroup.add(pavSlab, pavBackWall);

    for (const pz of [-7.2, -2.4, 2.4, 7.2]) {
      for (const px of [-3.8, 3.8]) {
        const post = new THREE.Mesh(pavPostGeo, timberMat);
        post.position.set(px, 2.4, pz);
        post.castShadow = !lowPower;
        pavGroup.add(post);
      }
    }
    const roofL = new THREE.Mesh(pavRoofHalfGeo, roofMetalMat);
    roofL.position.set(-2.35, 5.25, 0);
    roofL.rotation.z = 0.26;
    roofL.castShadow = !lowPower;
    const roofR = new THREE.Mesh(pavRoofHalfGeo, roofMetalMat);
    roofR.position.set(2.35, 5.25, 0);
    roofR.rotation.z = -0.26;
    roofR.castShadow = !lowPower;
    const gableBanner = new THREE.Mesh(pavGableSignGeo, canopyMatWhite);
    gableBanner.position.set(0, 4.55, 8.2);
    pavGroup.add(roofL, roofR, gableBanner);

    group.add(pavGroup);
    area83ClearZones.push({ x: pavX, z: pavZ, r: 14.0 });
    boxColliders.push({
      x: pavX,
      z: pavZ,
      halfW: 4.4,
      halfD: 8.2,
      cosYaw: Math.cos(pavYaw),
      sinYaw: Math.sin(pavYaw),
      sampleIdx: pavSampleIdx,
    });

    // 5. Vibrant Trackside Rally Feather Flags & Low Sponsor Boards along Start/Finish & Key Curves
    const flagPoleGeo = new THREE.CylinderGeometry(0.05, 0.07, 5.2, 6);
    flagPoleGeo.translate(0, 2.2, 0);
    const flagSailGeo = new THREE.BoxGeometry(0.08, 2.85, 0.92);
    flagSailGeo.translate(0, 3.35, 0.48);
    const flagMats = [canopyMatRed, canopyMatBlue, canopyMatWhite, canopyMatYellow];
    const flagIndices = [
      708, 718, 728, 738, 748, 756, 8, 20, 32,
      95, 165, 250, 335, 420, 505, 585, 650,
    ];
    for (let f = 0; f < flagIndices.length; f++) {
      const si = flagIndices[f] % samples.length;
      const fs = samples[si];
      const fSide = f % 2 === 0 ? 1 : -1;
      const fLat = barrierOffset + 2.25;
      const fx = fs.pos.x + fs.right.x * fSide * fLat;
      const fz = fs.pos.z + fs.right.z * fSide * fLat;
      if (!isClearOfTrack(fx, fz, barrierOffset + 1.4)) continue;
      const fy = sampleRoadsideGroundY(fx, fz, fs.pos.y, fLat);
      const flagGroup = new THREE.Group();
      flagGroup.position.set(fx, fy - 0.15, fz);
      flagGroup.rotation.y = Math.atan2(fs.tangent.x, fs.tangent.z) + (f % 3 - 1) * 0.25;
      const pole = new THREE.Mesh(flagPoleGeo, steelFrameMat);
      const sail = new THREE.Mesh(flagSailGeo, flagMats[f % flagMats.length]);
      flagGroup.add(pole, sail);
      group.add(flagGroup);
    }

    const boardGeo = new THREE.BoxGeometry(0.18, 1.05, 4.6);
    const boardIndices = [714, 732, 746, 6, 22, 38];
    for (let b = 0; b < boardIndices.length; b++) {
      const si = boardIndices[b] % samples.length;
      const bs = samples[si];
      const bLat = barrierOffset + 1.85;
      const bx = bs.pos.x + bs.right.x * bLat;
      const bz = bs.pos.z + bs.right.z * bLat;
      const by = sampleRoadsideGroundY(bx, bz, bs.pos.y, bLat);
      const board = new THREE.Mesh(boardGeo, b % 2 === 0 ? canopyMatWhite : canopyMatRed);
      board.position.set(bx, by + 0.55, bz);
      board.rotation.y = Math.atan2(bs.tangent.x, bs.tangent.z);
      group.add(board);
    }

    disposables.push(
      steelFrameMat,
      whiteWallMat,
      concreteMat,
      timberMat,
      roofMetalMat,
      glassMat,
      spareTireMat,
      canopyMatBlue,
      canopyMatRed,
      canopyMatWhite,
      canopyMatYellow,
      spareTireGeo,
      canopyLegGeo,
      canopyRoofGeo,
      canopyValanceGeo,
      tableTopGeo,
      tableLegGeo,
      towerPostGeo,
      towerBraceGeo,
      towerDeckGeo,
      towerRailGeo,
      towerWallGeo,
      towerRoofGeo,
      officePlinthGeo,
      officeBodyGeo,
      officeRoofLipGeo,
      officeAcGeo,
      officeWinGeo,
      officeDoorGeo,
      pavSlabGeo,
      pavPostGeo,
      pavBackWallGeo,
      pavRoofHalfGeo,
      pavGableSignGeo,
      flagPoleGeo,
      flagSailGeo,
      boardGeo
    );
  }

  // SRISAILAM DAM & TWO-HILL NALLAMALA GHAT LANDMARKS:
  // Monumental Srisailam Concrete Gravity Dam (drivable crest), 12 Arched Spillway Bays, Open Roaring Waterfall
  // & Billowing Mist Cloud, High Turquoise Reservoir Lake, Deep Downstream Krishna River Gorge with Pebble Banks,
  // Scenic Downstream Gorge Crossing Bridge, Forested Hill Viewpoints & Start/Finish Paddock!
  const shiradiClearZones: Array<{ x: number; z: number; r: number }> = [];
  const isInsideSrisailamWaterOrDam = (x: number, z: number, gy: number): boolean => {
    if (!isHill) return false;
    if (z > SRISAILAM_DAM_Z - 26 && z < SRISAILAM_DAM_Z + 48 && Math.abs(x) < 130) return true;
    if (z <= SRISAILAM_DAM_Z - 4 && gy < SRISAILAM_RESERVOIR_Y + 1.6) return true;
    if (z >= SRISAILAM_DAM_Z && Math.abs(x - shiradiGorgeCenterX(z)) < 54) return true;
    if (Math.abs(z - SRISAILAM_BRIDGE_Z) < 18 && Math.abs(x - shiradiGorgeCenterX(z)) < 64) return true;
    return false;
  };

  if (isHill) {
    // 1. Procedural Weathered Reinforced-Concrete Texture for Srisailam Gravity Dam & Bridge
    const damConcCanvas = document.createElement('canvas');
    damConcCanvas.width = 512;
    damConcCanvas.height = 512;
    const dcCtx = damConcCanvas.getContext('2d')!;
    dcCtx.fillStyle = isNight ? '#494d54' : '#b7b4aa';
    dcCtx.fillRect(0, 0, 512, 512);
    // Subtle sun-baked masonry / poured concrete aggregate speckles & horizontal lift lines
    for (let i = 0; i < 1600; i++) {
      const gx = Math.random() * 512;
      const gy = Math.random() * 512;
      const shade = isNight ? 58 + Math.floor(Math.random() * 28) : 156 + Math.floor(Math.random() * 44);
      dcCtx.fillStyle = `rgba(${shade}, ${shade - 2}, ${shade - 8}, 0.22)`;
      dcCtx.fillRect(gx, gy, 2 + Math.random() * 5, 2 + Math.random() * 3);
    }
    // Vertical monolith contraction joints & monsoon water staining streaks
    for (let j = 0; j < 8; j++) {
      const jx = j * 64;
      dcCtx.fillStyle = isNight ? 'rgba(20, 24, 30, 0.45)' : 'rgba(72, 70, 64, 0.34)';
      dcCtx.fillRect(jx, 0, 3, 512);
      const streakGrad = dcCtx.createLinearGradient(0, 0, 0, 512);
      streakGrad.addColorStop(0, isNight ? 'rgba(18, 22, 26, 0.34)' : 'rgba(64, 68, 62, 0.26)');
      streakGrad.addColorStop(0.55, isNight ? 'rgba(24, 30, 36, 0.14)' : 'rgba(84, 88, 78, 0.12)');
      streakGrad.addColorStop(1, isNight ? 'rgba(12, 20, 26, 0.46)' : 'rgba(42, 56, 52, 0.36)');
      dcCtx.fillStyle = streakGrad;
      dcCtx.fillRect(jx + 3, 0, 22, 512);
    }
    for (let ly = 0; ly < 512; ly += 32) {
      dcCtx.fillStyle = isNight ? 'rgba(30, 34, 40, 0.24)' : 'rgba(90, 88, 80, 0.16)';
      dcCtx.fillRect(0, ly, 512, 2);
    }
    const damConcTex = new THREE.CanvasTexture(damConcCanvas);
    damConcTex.wrapS = THREE.RepeatWrapping;
    damConcTex.wrapT = THREE.RepeatWrapping;
    damConcTex.repeat.set(0.036, 0.036);
    damConcTex.colorSpace = THREE.SRGBColorSpace;
    damConcTex.anisotropy = effectiveAniso;

    const damBodyMat = new THREE.MeshStandardMaterial({
      map: damConcTex,
      roughness: 0.88,
      metalness: 0.04,
    });
    const damPierMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x525760 : 0xc5c1b6,
      roughness: 0.84,
      metalness: 0.05,
    });
    const damParapetMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x626872 : 0xd6d3c8,
      roughness: 0.8,
      metalness: 0.06,
    });
    const damGateSteelMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x1e293b : 0x334155,
      roughness: 0.44,
      metalness: 0.72,
    });
    const damHoistYellowMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x855a14 : 0xd99b26,
      roughness: 0.48,
      metalness: 0.42,
    });

    // 2. Monumental Srisailam Concrete Gravity Dam Wall (Trapezoidal Ogee Cross-Section spanning x = -152..+152)
    const damShape = new THREE.Shape();
    damShape.moveTo(-12.5, -6.5);                // Upstream bottom toe deeply rooted below reservoir floor
    damShape.lineTo(-12.5, SRISAILAM_DAM_Y - 0.05); // Vertical upstream wall holding back the high reservoir
    damShape.lineTo(12.2, SRISAILAM_DAM_Y - 0.05);  // Top roadway shelf flush underneath the asphalt dam road
    damShape.lineTo(17.5, SRISAILAM_DAM_Y - 7.5);   // Upper spillway crest curve
    damShape.lineTo(31.5, 4.5);                     // Sloped downstream concrete gravity face
    damShape.lineTo(38.0, 0.4);                     // Curved ogee stilling-basin toe lip
    damShape.lineTo(38.0, -6.5);                    // Deep foundation anchored under riverbed
    damShape.closePath();

    const damSpanWidth = 304;
    const damWallGeo = new THREE.ExtrudeGeometry(damShape, {
      depth: damSpanWidth,
      bevelEnabled: false,
      curveSegments: 4,
    });
    damWallGeo.rotateY(-Math.PI / 2);
    damWallGeo.translate(damSpanWidth * 0.5, 0, SRISAILAM_DAM_Z);
    damWallGeo.computeVertexNormals();
    const damWallMesh = new THREE.Mesh(damWallGeo, damBodyMat);
    damWallMesh.castShadow = !lowPower;
    damWallMesh.receiveShadow = true;
    group.add(damWallMesh);

    // 3. 12 Rhythmic Arched Spillway Gate Bays, 13 Concrete Buttress Piers, Radial Steel Gates & Hoist Houses
    const damGroup = new THREE.Group();
    const bayCount = 12;
    const bayWidth = 13.0;
    const spillwayStartX = -(bayCount * bayWidth) * 0.5; // -78 to +78
    const pierGeo = new THREE.BoxGeometry(2.6, 36.5, 16.5);
    const pierNoseGeo = new THREE.BoxGeometry(2.4, 24.0, 12.0);
    const closedGateGeo = new THREE.BoxGeometry(10.2, 11.2, 1.4);
    const openGateGeo = new THREE.BoxGeometry(10.2, 4.2, 1.4);
    const hoistHouseGeo = new THREE.BoxGeometry(2.7, 3.1, 3.8);
    const gantryBeamGeo = new THREE.BoxGeometry(bayCount * bayWidth + 4, 0.9, 1.1);

    for (let b = 0; b <= bayCount; b++) {
      const px = spillwayStartX + b * bayWidth;
      const pier = new THREE.Mesh(pierGeo, damPierMat);
      pier.position.set(px, SRISAILAM_DAM_Y - 18.2, SRISAILAM_DAM_Z + 14.5);
      pier.castShadow = !lowPower;
      pier.receiveShadow = true;
      damGroup.add(pier);

      const pierNose = new THREE.Mesh(pierNoseGeo, damPierMat);
      pierNose.position.set(px, 11.5, SRISAILAM_DAM_Z + 23.5);
      pierNose.rotation.x = -0.38;
      damGroup.add(pierNose);

      // Control hoist tower cap perched just outside the south parapet wall
      const hoist = new THREE.Mesh(hoistHouseGeo, damPierMat);
      hoist.position.set(px, SRISAILAM_DAM_Y + 1.55, SRISAILAM_DAM_Z + barrierOffset + 2.35);
      damGroup.add(hoist);
    }

    // Continuous overhead steel spillway hoist gantry beam linking the 13 piers
    const gantryBeam = new THREE.Mesh(gantryBeamGeo, damHoistYellowMat);
    gantryBeam.position.set(0, SRISAILAM_DAM_Y + 3.25, SRISAILAM_DAM_Z + barrierOffset + 2.35);
    damGroup.add(gantryBeam);

    // 12 Radial Spillway Gates: outer 8 closed dark steel gates, central 4 hoisted open for the roaring waterfall!
    for (let b = 0; b < bayCount; b++) {
      const gx = spillwayStartX + (b + 0.5) * bayWidth;
      const isOpenBay = b >= 4 && b <= 7; // Central 4 bays wide open!
      const gate = new THREE.Mesh(isOpenBay ? openGateGeo : closedGateGeo, damGateSteelMat);
      gate.position.set(
        gx,
        isOpenBay ? SRISAILAM_DAM_Y - 2.6 : SRISAILAM_DAM_Y - 6.8,
        SRISAILAM_DAM_Z + 12.8
      );
      damGroup.add(gate);
    }

    // Concrete Dam Crest Parapet Walls + Chamfered Coping + Arch Lampposts flanking the drivable Dam Roadway!
    const damRoadSpan = 248;
    const damParapetGeo = new THREE.BoxGeometry(damRoadSpan, 1.32, 0.88);
    const damCopingGeo = new THREE.BoxGeometry(damRoadSpan, 0.22, 1.06);
    const damLampPoleGeo = new THREE.CylinderGeometry(0.11, 0.15, 5.4, 6);
    const damLampHeadGeo = new THREE.BoxGeometry(0.85, 0.24, 0.45);
    const damLampGlowMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0xfef08a : 0xf8fafc,
      emissive: isNight ? 0xfbbf24 : 0xfff7ed,
      emissiveIntensity: isNight ? 2.2 : 0.25,
      roughness: 0.3,
    });

    for (const side of [-1, 1] as const) {
      const pz = SRISAILAM_DAM_Z + side * (barrierOffset + 0.18);
      const parapet = new THREE.Mesh(damParapetGeo, damParapetMat);
      parapet.position.set(0, SRISAILAM_DAM_Y + 0.62, pz);
      parapet.castShadow = !lowPower;
      parapet.receiveShadow = true;
      damGroup.add(parapet);

      const coping = new THREE.Mesh(damCopingGeo, damPierMat);
      coping.position.set(0, SRISAILAM_DAM_Y + 1.32, pz);
      damGroup.add(coping);

      for (let lx = -110; lx <= 110; lx += 22) {
        const pole = new THREE.Mesh(damLampPoleGeo, damGateSteelMat);
        pole.position.set(lx, SRISAILAM_DAM_Y + 3.9, pz);
        const head = new THREE.Mesh(damLampHeadGeo, damLampGlowMat);
        head.position.set(lx, SRISAILAM_DAM_Y + 6.55, pz - side * 0.55);
        damGroup.add(pole, head);
      }
    }
    group.add(damGroup);

    // 4. Roaring Open Spillway Waterfall Chutes + Churning Foam Plunge Pool + Billowing Mist Spray Cloud!
    const waterfallCanvas = document.createElement('canvas');
    waterfallCanvas.width = 256;
    waterfallCanvas.height = 512;
    const wfCtx = waterfallCanvas.getContext('2d')!;
    const wfGrad = wfCtx.createLinearGradient(0, 0, 0, 512);
    wfGrad.addColorStop(0, isNight ? '#94b8c8' : '#e6f8ff');
    wfGrad.addColorStop(0.35, isNight ? '#b8d4e0' : '#ffffff');
    wfGrad.addColorStop(0.75, isNight ? '#c8e0ec' : '#f4fcff');
    wfGrad.addColorStop(1, isNight ? '#82b4c8' : '#d6f4ff');
    wfCtx.fillStyle = wfGrad;
    wfCtx.fillRect(0, 0, 256, 512);
    // High-energy vertical cascading aerated foam streaks
    for (let i = 0; i < 320; i++) {
      const sx = Math.random() * 256;
      const sy = Math.random() * 512;
      const sw = 2 + Math.random() * 8;
      const sh = 24 + Math.random() * 90;
      wfCtx.fillStyle =
        i % 3 === 0
          ? isNight
            ? 'rgba(210, 232, 245, 0.5)'
            : 'rgba(255, 255, 255, 0.85)'
          : isNight
          ? 'rgba(66, 126, 152, 0.35)'
          : 'rgba(130, 212, 230, 0.45)';
      wfCtx.fillRect(sx, sy, sw, sh);
    }
    const waterfallTex = new THREE.CanvasTexture(waterfallCanvas);
    waterfallTex.wrapS = THREE.RepeatWrapping;
    waterfallTex.wrapT = THREE.RepeatWrapping;
    waterfallTex.repeat.set(2, 2);
    waterfallTex.colorSpace = THREE.SRGBColorSpace;
    waterfallTex.anisotropy = effectiveAniso;

    const waterfallMat = new THREE.MeshStandardMaterial({
      map: waterfallTex,
      color: isNight ? 0x9ec5d8 : 0xffffff,
      emissive: isNight ? 0x2c4b5c : 0xd8f3ff,
      emissiveIntensity: isNight ? 0.38 : 0.24,
      roughness: 0.25,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });

    // Build curved ogee waterfall chute mesh spanning the 4 open central spillway bays (x = -26..+26)
    const wfSegsY = 14;
    const wfSegsX = 10;
    const wfPos: number[] = [];
    const wfUvs: number[] = [];
    const wfIdx: number[] = [];
    const wfWidth = 51.0;
    for (let iy = 0; iy <= wfSegsY; iy++) {
      const v = iy / wfSegsY;
      // Smooth ogee spillway cascade curve hugging proud of the concrete dam wall down into the plunge pool
      const wy = THREE.MathUtils.lerp(SRISAILAM_RESERVOIR_Y + 0.4, SRISAILAM_RIVER_Y - 0.3, Math.pow(v, 1.18));
      const wz = SRISAILAM_DAM_Z + 12.8 + Math.pow(v, 0.86) * 26.8;
      // Natural outward billow widening at the churning plunge impact
      const spread = wfWidth * (1 + v * v * 0.24);
      for (let ix = 0; ix <= wfSegsX; ix++) {
        const u = ix / wfSegsX;
        const wx = (u - 0.5) * spread;
        const rippleZ = Math.sin(u * Math.PI * 8 + v * 6) * (0.45 + v * 0.8);
        wfPos.push(wx, wy, wz + rippleZ);
        wfUvs.push(u, v);
      }
    }
    for (let iy = 0; iy < wfSegsY; iy++) {
      for (let ix = 0; ix < wfSegsX; ix++) {
        const a = iy * (wfSegsX + 1) + ix;
        const b = a + 1;
        const c = a + (wfSegsX + 1);
        const d = c + 1;
        wfIdx.push(a, c, b, b, c, d);
      }
    }
    const waterfallGeo = new THREE.BufferGeometry();
    waterfallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wfPos, 3));
    waterfallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wfUvs, 2));
    waterfallGeo.setIndex(wfIdx);
    waterfallGeo.computeVertexNormals();
    const waterfallMesh = new THREE.Mesh(waterfallGeo, waterfallMat);
    group.add(waterfallMesh);

    // Churning Turquoise-White Plunge Pool Apron at the foot of the roaring spillway
    const plungeCanvas = document.createElement('canvas');
    plungeCanvas.width = 256;
    plungeCanvas.height = 256;
    const plCtx = plungeCanvas.getContext('2d')!;
    const plGrad = plCtx.createRadialGradient(128, 72, 16, 128, 128, 124);
    plGrad.addColorStop(0, isNight ? 'rgba(204, 232, 244, 0.94)' : 'rgba(255, 255, 255, 0.96)');
    plGrad.addColorStop(0.42, isNight ? 'rgba(130, 190, 212, 0.78)' : 'rgba(224, 248, 255, 0.84)');
    plGrad.addColorStop(0.76, isNight ? 'rgba(54, 126, 148, 0.42)' : 'rgba(128, 214, 226, 0.46)');
    plGrad.addColorStop(1, 'rgba(56, 160, 180, 0)');
    plCtx.fillStyle = plGrad;
    plCtx.fillRect(0, 0, 256, 256);
    const plungeTex = new THREE.CanvasTexture(plungeCanvas);
    plungeTex.colorSpace = THREE.SRGBColorSpace;
    const plungeGeo = new THREE.PlaneGeometry(116, 62);
    plungeGeo.rotateX(-Math.PI / 2);
    const plungeMat = new THREE.MeshStandardMaterial({
      map: plungeTex,
      transparent: true,
      depthWrite: false,
      roughness: 0.35,
      emissive: isNight ? 0x1e3a4c : 0xd8f3ff,
      emissiveIntensity: isNight ? 0.3 : 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const plungeMesh = new THREE.Mesh(plungeGeo, plungeMat);
    plungeMesh.position.set(0, SRISAILAM_RIVER_Y + 0.14, SRISAILAM_DAM_Z + 52);
    group.add(plungeMesh);

    // 5. High Turquoise Srisailam Reservoir Lake (North of the Dam, y = 30.8m)
    const resTexCanvas = document.createElement('canvas');
    resTexCanvas.width = 256;
    resTexCanvas.height = 256;
    const resCtx = resTexCanvas.getContext('2d')!;
    resCtx.fillStyle = isNight ? '#113a4e' : isEvening ? '#2e7d92' : '#40adc2';
    resCtx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 220; i++) {
      const rx = Math.random() * 256;
      const ry = Math.random() * 256;
      const rw = 12 + Math.random() * 34;
      const rh = 1.5 + Math.random() * 3.5;
      resCtx.fillStyle =
        i % 2 === 0
          ? isNight
            ? 'rgba(120, 184, 210, 0.16)'
            : 'rgba(186, 238, 248, 0.28)'
          : isNight
          ? 'rgba(14, 42, 58, 0.22)'
          : 'rgba(32, 128, 152, 0.22)';
      resCtx.fillRect(rx, ry, rw, rh);
    }
    const reservoirTex = new THREE.CanvasTexture(resTexCanvas);
    reservoirTex.wrapS = THREE.RepeatWrapping;
    reservoirTex.wrapT = THREE.RepeatWrapping;
    reservoirTex.repeat.set(16, 16);
    reservoirTex.colorSpace = THREE.SRGBColorSpace;
    reservoirTex.anisotropy = effectiveAniso;

    const reservoirGeo = new THREE.PlaneGeometry(780, 620);
    reservoirGeo.rotateX(-Math.PI / 2);
    const reservoirMat = new THREE.MeshStandardMaterial({
      map: reservoirTex,
      roughness: 0.15,
      metalness: 0.24,
      envMapIntensity: 1.15,
    });
    const reservoirMesh = new THREE.Mesh(reservoirGeo, reservoirMat);
    reservoirMesh.position.set(0, SRISAILAM_RESERVOIR_Y, SRISAILAM_DAM_Z - 320);
    reservoirMesh.receiveShadow = true;
    group.add(reservoirMesh);

    // 6. Deep Downstream Krishna River Gorge with Swirling White-Water Rapids (South of Dam, y = 1.8m)
    const riverTexCanvas = document.createElement('canvas');
    riverTexCanvas.width = 256;
    riverTexCanvas.height = 512;
    const rCtx = riverTexCanvas.getContext('2d')!;
    const rGrad = rCtx.createLinearGradient(0, 0, 256, 0);
    rGrad.addColorStop(0, isNight ? '#0a2534' : '#1b5d6c');
    rGrad.addColorStop(0.22, isNight ? '#113c52' : '#257c8e');
    rGrad.addColorStop(0.5, isNight ? '#164d68' : '#3095a6');
    rGrad.addColorStop(0.78, isNight ? '#113c52' : '#257c8e');
    rGrad.addColorStop(1, isNight ? '#0a2534' : '#1b5d6c');
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(0, 0, 256, 512);
    // Frothy white-water river rapids & swirling downstream foam trails (matching reference photo!)
    for (let i = 0; i < 320; i++) {
      const rx = 16 + Math.random() * 224;
      const ry = Math.random() * 512;
      const rw = 2 + Math.random() * 9;
      const rh = 18 + Math.random() * 52;
      rCtx.fillStyle =
        i % 3 === 0
          ? isNight
            ? 'rgba(164, 216, 238, 0.34)'
            : 'rgba(242, 252, 255, 0.56)'
          : isNight
          ? 'rgba(92, 168, 206, 0.18)'
          : 'rgba(186, 238, 248, 0.32)';
      rCtx.fillRect(rx, ry, rw, rh);
    }
    const shiradiRiverTex = new THREE.CanvasTexture(riverTexCanvas);
    shiradiRiverTex.wrapS = THREE.RepeatWrapping;
    shiradiRiverTex.wrapT = THREE.RepeatWrapping;
    shiradiRiverTex.repeat.set(1, 14);
    shiradiRiverTex.colorSpace = THREE.SRGBColorSpace;
    shiradiRiverTex.anisotropy = effectiveAniso;

    const riverSegs = 80;
    const riverPositions: number[] = [];
    const riverUvs: number[] = [];
    const riverIndices: number[] = [];
    const riverHalfWidth = 52;
    const riverY = SRISAILAM_RIVER_Y;
    for (let i = 0; i <= riverSegs; i++) {
      const u = i / riverSegs;
      const rz = SRISAILAM_DAM_Z + 18 + u * 720;
      const cx = shiradiGorgeCenterX(rz);
      const nextCx = shiradiGorgeCenterX(rz + 8);
      const tx = nextCx - cx;
      const tz = 8;
      const tLen = Math.hypot(tx, tz) || 1;
      const rightX = tz / tLen;
      const rightZ = -tx / tLen;
      riverPositions.push(cx - rightX * riverHalfWidth, riverY, rz - rightZ * riverHalfWidth);
      riverPositions.push(cx + rightX * riverHalfWidth, riverY, rz + rightZ * riverHalfWidth);
      riverUvs.push(0, u);
      riverUvs.push(1, u);
      if (i < riverSegs) {
        const base = i * 2;
        riverIndices.push(base, base + 2, base + 1);
        riverIndices.push(base + 1, base + 2, base + 3);
      }
    }
    const shiradiRiverGeo = new THREE.BufferGeometry();
    shiradiRiverGeo.setAttribute('position', new THREE.Float32BufferAttribute(riverPositions, 3));
    shiradiRiverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(riverUvs, 2));
    shiradiRiverGeo.setIndex(riverIndices);
    shiradiRiverGeo.computeVertexNormals();
    const shiradiRiverMat = new THREE.MeshStandardMaterial({
      map: shiradiRiverTex,
      roughness: 0.16,
      metalness: 0.26,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide,
    });
    const shiradiRiverMesh = new THREE.Mesh(shiradiRiverGeo, shiradiRiverMat);
    shiradiRiverMesh.receiveShadow = true;
    group.add(shiradiRiverMesh);

    // Pebble & Boulder Riverbanks lining both rocky shores of the downstream Krishna canyon (matching photo!)
    const riverRockGeo = new THREE.DodecahedronGeometry(2.4, 0);
    const riverRockMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x3b3d42 : 0x7a716c,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    const riverRockCount = lowPower ? 90 : 165;
    const riverRockInst = new THREE.InstancedMesh(riverRockGeo, riverRockMat, riverRockCount);
    let rrPlaced = 0;
    for (let i = 0; i < riverRockCount; i++) {
      const rz = SRISAILAM_DAM_Z + 52 + (i / riverRockCount) * 620 + (rand() - 0.5) * 14;
      if (Math.abs(rz - SRISAILAM_BRIDGE_Z) < 15) continue;
      const side = i % 2 === 0 ? -1 : 1;
      const inStream = i % 9 === 0;
      const lat = inStream ? (rand() - 0.5) * 32 : side * (36 + rand() * 17);
      const rx = shiradiGorgeCenterX(rz) + lat;
      if (!isClearOfTrack(rx, rz, barrierOffset + 6.0)) continue;
      const sx = 0.8 + rand() * 2.1;
      const sy = 0.45 + rand() * 1.1;
      const sz = 0.8 + rand() * 2.1;
      dummy.position.set(rx, inStream ? riverY - 0.3 : riverY - 0.05 + rand() * 1.6, rz);
      dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      riverRockInst.setMatrixAt(rrPlaced, dummy.matrix);
      rrPlaced++;
    }
    riverRockInst.count = rrPlaced;
    riverRockInst.instanceMatrix.needsUpdate = true;
    riverRockInst.computeBoundingSphere();
    group.add(riverRockInst);

    // 7. Scenic Downstream Gorge Crossing Bridge IN FRONT OF SRISAILAM DAM (z = -66, y = 10.2)
    // Carries the outbound road from the East Hill across the rushing river to the West Hill!
    const bridgeGroup = new THREE.Group();
    const bridgeCenterX = shiradiGorgeCenterX(SRISAILAM_BRIDGE_Z);
    const bridgeSpan = 128;
    const bridgeDeckGeo = new THREE.BoxGeometry(bridgeSpan, 1.85, barrierOffset * 2 + 1.8);
    const bridgeDeck = new THREE.Mesh(bridgeDeckGeo, damBodyMat);
    bridgeDeck.position.set(bridgeCenterX, SRISAILAM_BRIDGE_Y - 0.94, SRISAILAM_BRIDGE_Z);
    bridgeDeck.castShadow = !lowPower;
    bridgeDeck.receiveShadow = true;
    bridgeGroup.add(bridgeDeck);

    // 5 Heavy Concrete River Piers deeply rooted into the riverbed (y = -6.0 up to bridge deck!)
    const bridgePierGeo = new THREE.BoxGeometry(3.2, 16.2, barrierOffset * 1.68);
    const bridgeCapGeo = new THREE.BoxGeometry(4.6, 1.4, barrierOffset * 1.9);
    for (const bxOff of [-44, -22, 0, 22, 44]) {
      const bPier = new THREE.Mesh(bridgePierGeo, damPierMat);
      bPier.position.set(bridgeCenterX + bxOff, 2.0, SRISAILAM_BRIDGE_Z);
      bPier.castShadow = !lowPower;
      bPier.receiveShadow = true;
      const bCap = new THREE.Mesh(bridgeCapGeo, damParapetMat);
      bCap.position.set(bridgeCenterX + bxOff, SRISAILAM_BRIDGE_Y - 2.0, SRISAILAM_BRIDGE_Z);
      bridgeGroup.add(bPier, bCap);
    }

    // Concrete Bridge Parapet Walls flanking both sides of the downstream gorge bridge
    const bridgeParapetGeo = new THREE.BoxGeometry(bridgeSpan, 1.24, 0.84);
    for (const side of [-1, 1] as const) {
      const bParapet = new THREE.Mesh(bridgeParapetGeo, damParapetMat);
      bParapet.position.set(
        bridgeCenterX,
        SRISAILAM_BRIDGE_Y + 0.58,
        SRISAILAM_BRIDGE_Z + side * (barrierOffset + 0.16)
      );
      bParapet.castShadow = !lowPower;
      bridgeGroup.add(bParapet);
    }
    group.add(bridgeGroup);

    // 8. Dramatic Billowing Spillway Mist Plume + Soft Valley Mist Banks hovering above the river gorge!
    const vMistCanvas = document.createElement('canvas');
    vMistCanvas.width = 128;
    vMistCanvas.height = 128;
    const vmCtx = vMistCanvas.getContext('2d')!;
    const vmGrad = vmCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
    vmGrad.addColorStop(0, 'rgba(252, 254, 255, 0.68)');
    vmGrad.addColorStop(0.45, 'rgba(232, 245, 252, 0.36)');
    vmGrad.addColorStop(1, 'rgba(212, 232, 246, 0)');
    vmCtx.fillStyle = vmGrad;
    vmCtx.fillRect(0, 0, 128, 128);
    const vMistTex = new THREE.CanvasTexture(vMistCanvas);
    vMistTex.colorSpace = THREE.SRGBColorSpace;
    const vMistMat = new THREE.SpriteMaterial({
      map: vMistTex,
      color: isNight ? 0x64748b : isEvening ? 0xfce0c8 : 0xf8fcff,
      transparent: true,
      opacity: isNight ? 0.42 : 0.78,
      depthWrite: false,
    });
    const sprayMistMat = new THREE.SpriteMaterial({
      map: vMistTex,
      color: isNight ? 0x8da6bc : 0xffffff,
      transparent: true,
      opacity: isNight ? 0.56 : 0.92,
      depthWrite: false,
    });

    // Towering luminous white spray cloud billowing straight out from Srisailam Dam's open spillway gates!
    const spillwayMistPlume: Array<[number, number, number, number, number]> = [
      [0, 11.5, SRISAILAM_DAM_Z + 43, 66, 32],
      [-22, 10.0, SRISAILAM_DAM_Z + 46, 56, 28],
      [22, 10.0, SRISAILAM_DAM_Z + 46, 56, 28],
      [-10, 17.5, SRISAILAM_DAM_Z + 40, 52, 28],
      [12, 17.5, SRISAILAM_DAM_Z + 40, 52, 28],
      [0, 22.0, SRISAILAM_DAM_Z + 38, 44, 24],
      [-34, 8.5, SRISAILAM_DAM_Z + 56, 54, 22],
      [34, 8.5, SRISAILAM_DAM_Z + 56, 54, 22],
      [0, 8.0, SRISAILAM_DAM_Z + 62, 74, 24],
      [-16, 13.0, SRISAILAM_DAM_Z + 54, 58, 26],
      [16, 13.0, SRISAILAM_DAM_Z + 54, 58, 26],
    ];
    for (const [mx, my, mz, mw, mh] of spillwayMistPlume) {
      const sp = new THREE.Sprite(sprayMistMat);
      sp.position.set(mx, my, mz);
      sp.scale.set(mw, mh, 1);
      group.add(sp);
    }

    // Soft downstream canyon mist wisps drifting along the Krishna river valley
    const mistSites: Array<[number, number, number, number, number]> = [
      [shiradiGorgeCenterX(40), 7.5, 40, 96, 24],
      [shiradiGorgeCenterX(170), 7.0, 170, 112, 26],
      [shiradiGorgeCenterX(310), 6.5, 310, 125, 28],
      [-285, 28, -40, 115, 30],
      [310, 28, -30, 115, 30],
    ];
    for (const [mx, my, mz, mw, mh] of mistSites) {
      const sp = new THREE.Sprite(vMistMat);
      sp.position.set(mx, my, mz);
      sp.scale.set(mw, mh, 1);
      group.add(sp);
    }

    // 9. Shared Materials for Ghat Viewpoint Gazebos, Basalt Cliffs & Start/Finish Paddock Village
    const shWoodMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x422a18 : 0x7c4e28,
      roughness: 0.88,
      metalness: 0.04,
    });
    const shDeckMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x3b352e : 0x9c8264,
      roughness: 0.9,
      metalness: 0.02,
    });
    const shTerracottaRoofMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x6b281c : 0xc2482c,
      roughness: 0.72,
      metalness: 0.08,
      flatShading: true,
    });
    const shThatchRoofMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x52422d : 0xa38558,
      roughness: 0.88,
      metalness: 0.02,
      flatShading: true,
    });
    const shSignYellowMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: isNight ? 0x713f12 : 0x000000,
      emissiveIntensity: isNight ? 0.55 : 0,
      roughness: 0.35,
      metalness: 0.15,
    });
    const shSignDarkMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.45,
      metalness: 0.3,
    });
    const shConcreteMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x374151 : 0x6b7280,
      roughness: 0.9,
      metalness: 0.05,
    });
    const shTentRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 });
    const shTentWhite = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.62 });
    const shTentYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.58 });
    const shTentBlue = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.6 });

    // Helper: place an authentic Nallamala cliffside Viewpoint Overlook + Octagonal Gazebo + Yellow Viewpoint Sign!
    const gazeboDeckGeo = new THREE.CylinderGeometry(5.6, 6.0, 0.55, 8);
    const gazeboPilingGeo = new THREE.CylinderGeometry(0.32, 0.4, 14.0, 6);
    const gazeboPostGeo = new THREE.CylinderGeometry(0.16, 0.18, 3.6, 6);
    const gazeboRoofGeo = new THREE.ConeGeometry(4.9, 2.35, 8);
    const gazeboRailGeo = new THREE.CylinderGeometry(5.35, 5.35, 0.95, 8, 1, true);
    const signPoleGeo = new THREE.CylinderGeometry(0.12, 0.14, 4.4, 6);
    const signBoardGeo = new THREE.BoxGeometry(3.4, 1.1, 0.18);
    const signCamGeo = new THREE.BoxGeometry(1.15, 0.82, 0.24);

    const buildViewpointGazebo = (
      targetX: number,
      targetZ: number,
      outwardDirX: number,
      outwardDirZ: number,
      hasGazebo: boolean,
      terracottaRoof: boolean
    ) => {
      let bestIdx = 0;
      let bestD = Infinity;
      for (let i = 0; i < samples.length; i++) {
        const dx = samples[i].pos.x - targetX;
        const dz = samples[i].pos.z - targetZ;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          bestIdx = i;
        }
      }
      const s = samples[bestIdx];
      const dotR = s.right.x * outwardDirX + s.right.z * outwardDirZ;
      const side = dotR >= 0 ? 1 : -1;
      const lat = barrierOffset + 7.2;
      const vx = s.pos.x + s.right.x * side * lat;
      const vz = s.pos.z + s.right.z * side * lat;
      const vy = s.pos.y - 0.15;

      const vpGroup = new THREE.Group();
      vpGroup.position.set(vx, vy, vz);
      vpGroup.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

      const deck = new THREE.Mesh(gazeboDeckGeo, shDeckMat);
      deck.position.y = 0.05;
      deck.receiveShadow = true;
      vpGroup.add(deck);

      for (let p = 0; p < 6; p++) {
        const a = (p / 6) * Math.PI * 2;
        const piling = new THREE.Mesh(gazeboPilingGeo, shConcreteMat);
        piling.position.set(Math.cos(a) * 4.4, -7.0, Math.sin(a) * 4.4);
        vpGroup.add(piling);
      }

      const rail = new THREE.Mesh(gazeboRailGeo, shWoodMat);
      rail.position.y = 0.72;
      vpGroup.add(rail);

      if (hasGazebo) {
        for (let p = 0; p < 6; p++) {
          const a = (p / 6) * Math.PI * 2;
          const post = new THREE.Mesh(gazeboPostGeo, shWoodMat);
          post.position.set(Math.cos(a) * 3.4, 2.0, Math.sin(a) * 3.4);
          post.castShadow = !lowPower;
          vpGroup.add(post);
        }
        const roof = new THREE.Mesh(
          gazeboRoofGeo,
          terracottaRoof ? shTerracottaRoofMat : shThatchRoofMat
        );
        roof.position.y = 4.95;
        roof.castShadow = !lowPower;
        vpGroup.add(roof);
      }

      const signPole = new THREE.Mesh(signPoleGeo, shSignYellowMat);
      signPole.position.set(side * -2.2, 2.2, 3.6);
      const signBoard = new THREE.Mesh(signBoardGeo, shSignDarkMat);
      signBoard.position.set(side * -2.2, 4.15, 3.6);
      const signCam = new THREE.Mesh(signCamGeo, shSignYellowMat);
      signCam.position.set(side * -2.2, 5.15, 3.6);
      vpGroup.add(signPole, signBoard, signCam);

      group.add(vpGroup);
      shiradiClearZones.push({ x: vx, z: vz, r: 12.5 });
      boxColliders.push({
        x: vx,
        z: vz,
        halfW: 5.5,
        halfD: 5.5,
        cosYaw: Math.cos(vpGroup.rotation.y),
        sinYaw: Math.sin(vpGroup.rotation.y),
        sampleIdx: bestIdx,
      });
    };

    // Dam Viewpoint 1: East-Hill Hairpin Bluff overlooking Srisailam Dam & Roaring Spillway
    buildViewpointGazebo(124, 56, -1, -0.3, true, true);
    // Dam Viewpoint 2: West-Hill Panoramic Bluff looking across the river gorge to the East-Hill switchbacks
    buildViewpointGazebo(-136, 98, 1, -0.2, true, false);
    // Dam Viewpoint 3: Upper East-Hill Terrace overlooking the Srisailam Dam crest & reservoir!
    buildViewpointGazebo(224, -110, -0.7, -0.7, true, true);

    // 10. Start / Finish Paddock Village tucked cleanly East (+X) of the East-Hill Start/Finish Straight
    const padSlabGeo = new THREE.BoxGeometry(18.5, 12.0, 44);
    const padTentRoofGeo = new THREE.ConeGeometry(3.4, 1.9, 4);
    padTentRoofGeo.rotateY(Math.PI / 4);
    const padTentLegGeo = new THREE.CylinderGeometry(0.09, 0.1, 3.2, 6);
    const padS = samples[0];
    const padYaw = Math.atan2(padS.tangent.x, padS.tangent.z);
    // Right of heading North (-Z) is East (+X), safely away from the river canyon!
    const padLat = barrierOffset + 11.2;
    const padX = padS.pos.x + padS.right.x * padLat;
    const padZ = padS.pos.z + padS.right.z * padLat;
    const padY = padS.pos.y - 0.12;

    const padGroup = new THREE.Group();
    padGroup.position.set(padX, padY, padZ);
    padGroup.rotation.y = padYaw;

    const padSlab = new THREE.Mesh(padSlabGeo, shConcreteMat);
    padSlab.position.y = -6.0;
    padSlab.receiveShadow = true;
    padGroup.add(padSlab);

    const tentSpecs = [
      { z: -15.5, mat: shTentRed },
      { z: -8.5, mat: shTentWhite },
      { z: -1.5, mat: shTentYellow },
      { z: 7.5, mat: shTentRed },
      { z: 14.5, mat: shTentBlue },
    ];
    for (const ts of tentSpecs) {
      const roof = new THREE.Mesh(padTentRoofGeo, ts.mat);
      roof.position.set(0, 3.85, ts.z);
      roof.castShadow = !lowPower;
      padGroup.add(roof);
      for (const lx of [-2.1, 2.1]) {
        for (const lz of [-2.1, 2.1]) {
          const leg = new THREE.Mesh(padTentLegGeo, shSignDarkMat);
          leg.position.set(lx, 1.6, ts.z + lz);
          padGroup.add(leg);
        }
      }
    }
    group.add(padGroup);
    shiradiClearZones.push({ x: padX, z: padZ, r: 26 });

    // 11. Exposed Nallamala Reddish-Basalt Rock Escarpments embedded well off the road on steep canyon flanks!
    const cliffRockGeo = new THREE.DodecahedronGeometry(4.8, 0);
    const cliffRockMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x332b29 : 0x6b564a,
      roughness: 0.94,
      metalness: 0.04,
      flatShading: true,
    });
    const rawCliffSites: Array<[number, number, number, number, number]> = [
      [148, -196, 2.5, 2.7, 2.2],  // East Dam abutment rocky crag
      [-148, -196, 2.5, 2.7, 2.2], // West Dam abutment rocky crag
      [88, 128, 2.2, 2.3, 2.0],    // East canyon bluff overlooking pebble riverbank
      [-92, 54, 2.3, 2.4, 2.0],    // West canyon rock face above river rapids
      [-104, -124, 2.4, 2.6, 2.1], // West gorge cliff facing the spillway waterfall
      [112, -118, 2.4, 2.6, 2.1],  // East gorge cliff facing the spillway waterfall
      [308, 40, 2.6, 2.8, 2.4],    // Upper East-Hill mountain rock outcrop
      [-298, 20, 2.6, 2.8, 2.4],   // Upper West-Hill mountain rock outcrop
    ];
    const cliffSites = rawCliffSites.filter(([cx, cz, sx, , sz]) => {
      const maxR = Math.max(sx, sz) * 4.8;
      if (!isClearOfTrack(cx, cz, barrierOffset + maxR + 10.5)) return false;
      if (isInsideSrisailamWaterOrDam(cx, cz, sampleMeshGroundY(cx, cz))) return false;
      if (
        shiradiClearZones.some(
          (z) => (cx - z.x) * (cx - z.x) + (cz - z.z) * (cz - z.z) < (z.r + maxR) * (z.r + maxR)
        )
      ) {
        return false;
      }
      return true;
    });
    if (cliffSites.length > 0) {
      const cliffInst = new THREE.InstancedMesh(cliffRockGeo, cliffRockMat, cliffSites.length);
      for (let i = 0; i < cliffSites.length; i++) {
        const [cx, cz, sx, sy, sz] = cliffSites[i];
        const cy = sampleMeshGroundY(cx, cz);
        dummy.position.set(cx, cy - sy * 2.0, cz);
        dummy.rotation.set(0.15 * (i % 3), i * 1.1, -0.12 * (i % 2));
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        cliffInst.setMatrixAt(i, dummy.matrix);
      }
      cliffInst.instanceMatrix.needsUpdate = true;
      cliffInst.receiveShadow = true;
      cliffInst.computeBoundingSphere();
      group.add(cliffInst);
    }

    disposables.push(
      damConcTex,
      damBodyMat,
      damPierMat,
      damParapetMat,
      damGateSteelMat,
      damHoistYellowMat,
      damWallGeo,
      pierGeo,
      pierNoseGeo,
      closedGateGeo,
      openGateGeo,
      hoistHouseGeo,
      gantryBeamGeo,
      damParapetGeo,
      damCopingGeo,
      damLampPoleGeo,
      damLampHeadGeo,
      damLampGlowMat,
      waterfallTex,
      waterfallMat,
      waterfallGeo,
      plungeTex,
      plungeGeo,
      plungeMat,
      reservoirTex,
      reservoirGeo,
      reservoirMat,
      shiradiRiverTex,
      shiradiRiverGeo,
      shiradiRiverMat,
      riverRockGeo,
      riverRockMat,
      bridgeDeckGeo,
      bridgePierGeo,
      bridgeCapGeo,
      bridgeParapetGeo,
      vMistTex,
      vMistMat,
      sprayMistMat,
      shWoodMat,
      shDeckMat,
      shTerracottaRoofMat,
      shThatchRoofMat,
      shSignYellowMat,
      shSignDarkMat,
      shConcreteMat,
      shTentRed,
      shTentWhite,
      shTentYellow,
      shTentBlue,
      gazeboDeckGeo,
      gazeboPilingGeo,
      gazeboPostGeo,
      gazeboRoofGeo,
      gazeboRailGeo,
      signPoleGeo,
      signBoardGeo,
      signCamGeo,
      padSlabGeo,
      padTentRoofGeo,
      padTentLegGeo,
      cliffRockGeo,
      cliffRockMat
    );
  }

  if (isRiverside) {
    // Wide sparkling turquoise river winding parallel along the outer right side of Riverside Track!
    const riverRibbonGeo = buildRibbonGeometry(
      samples,
      barrierOffset + 6.5,
      barrierOffset + 48.0,
      -0.38,
      0.04,
      length
    );
    const riverMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x104062 : isEvening ? 0x2e88b5 : 0x22b8eb,
      roughness: 0.14,
      metalness: 0.28,
      side: THREE.DoubleSide,
    });
    const riverMesh = new THREE.Mesh(riverRibbonGeo, riverMat);
    group.add(riverMesh);

    // Sandy pebble river embankment bridging track to water
    const bankGeo = buildRibbonGeometry(
      samples,
      barrierOffset + 1.2,
      barrierOffset + 8.5,
      -0.25,
      0.06,
      length
    );
    const bankMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x4b463d : 0xd6c096,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    const bankMesh = new THREE.Mesh(bankGeo, bankMat);
    group.add(bankMesh);
    disposables.push(riverRibbonGeo, riverMat, bankGeo, bankMat);
  }

  if (isCity) {
    // =========================================================================
    // AUTHENTIC OLD-CITY INDIAN BAZAAR STREET CIRCUIT (MATCHING UPLOADED PHOTO!)
    //   1. Dense multi-story flat-parapet Indian commercial buildings in weathered concrete, cream, burnt terracotta & ochre
    //   2. Tall projecting vertical shop signboards (KENVI, SHIVAM ART, HINGLAJ, MASTER, VIKAS SILVER) & civic A.M.C. signs
    //   3. Concrete window chajjas, metal-railed balconies, exterior AC condenser units & slanted bazaar tarp awnings
    //   4. Parked green-and-yellow 3-wheel Auto-Rickshaws, commuter motorcycles, white utility SUVs & blue street drums
    //   5. Crisscrossing dark overhead electrical wires & sparse festive pennant bunting against hazy warm sky!
    // =========================================================================
    const creamTex = createCityFacadeTexture('bazaar-cream', isNight, effectiveAniso);
    const terracottaTex = createCityFacadeTexture('bazaar-terracotta', isNight, effectiveAniso);
    const stoneTex = createCityFacadeTexture('bazaar-stone', isNight, effectiveAniso);
    const ochreTex = createCityFacadeTexture('bazaar-ochre', isNight, effectiveAniso);

    const kenviSignTex = createBazaarVerticalSignTexture(['K', 'E', 'N', 'V', 'I'], '#17191d', '#d8b75c', '#4b5563', effectiveAniso);
    const shivamSignTex = createBazaarVerticalSignTexture(['S', 'H', 'I', 'V', 'A', 'M'], '#1d4ed8', '#facc15', '#93c5fd', effectiveAniso);
    const masterSignTex = createBazaarVerticalSignTexture(['M', 'A', 'S', 'T', 'E', 'R'], '#f8fafc', '#dc2626', '#cbd5e1', effectiveAniso);
    const hinglajSignTex = createBazaarVerticalSignTexture(['H', 'I', 'N', 'G', 'L', 'A', 'J'], '#e8d7a6', '#7f1d1d', '#92400e', effectiveAniso);
    const amcSignTex = createMunicipalSignTexture(effectiveAniso);

    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    unitBoxGeo.translate(0, 0.5, 0);

    // Rooftop stepped concrete water tank & stairhead boxes (iconic Indian flat-roof skyline!)
    const tankGeo = new THREE.CylinderGeometry(0.95, 0.95, 1.45, 10);
    tankGeo.translate(0, 0.725, 0);

    // Slanted worn canvas market tarp awning overhanging ground-floor shops
    const slantedAwningGeo = new THREE.BoxGeometry(2.15, 0.12, 1.0);
    slantedAwningGeo.rotateZ(0.32);

    // Projecting weathered concrete balcony slab + dark iron grille railing
    const balconyFloorGeo = new THREE.BoxGeometry(1.18, 0.18, 2.75);
    const balconyRailGeo = new THREE.BoxGeometry(0.10, 0.96, 2.70);
    balconyRailGeo.translate(-0.52, 0.54, 0);

    // Wall-mounted boxy white exterior AC condenser unit (visible along facades in reference photo!)
    const acUnitGeo = new THREE.BoxGeometry(0.56, 0.62, 0.92);
    const acFanGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.08, 10);
    acFanGeo.rotateZ(Math.PI / 2);
    acFanGeo.translate(-0.27, 0, -0.14);

    // Tall vertical projecting shop signboard + twin iron wall mounting struts!
    const vertSignGeo = new THREE.BoxGeometry(0.16, 4.1, 1.12);
    const vertSignSmallGeo = new THREE.BoxGeometry(0.14, 2.85, 0.95);
    const signBracketGeo = new THREE.BoxGeometry(0.08, 0.08, 1.15);

    const emScale = isNight ? 1.45 : isEvening ? 0.85 : 0.22;
    const creamMat = new THREE.MeshStandardMaterial({
      map: creamTex.map,
      emissiveMap: creamTex.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: emScale,
      roughness: 0.88,
      metalness: 0.04,
    });
    const terracottaMat = new THREE.MeshStandardMaterial({
      map: terracottaTex.map,
      emissiveMap: terracottaTex.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: emScale,
      roughness: 0.86,
      metalness: 0.04,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      map: stoneTex.map,
      emissiveMap: stoneTex.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: emScale,
      roughness: 0.92,
      metalness: 0.04,
    });
    const ochreMat = new THREE.MeshStandardMaterial({
      map: ochreTex.map,
      emissiveMap: ochreTex.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: emScale,
      roughness: 0.88,
      metalness: 0.04,
    });
    const parapetMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x3b3a36 : 0xa59f94,
      roughness: 0.92,
      metalness: 0.04,
    });
    const tankMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x1e242c : 0x262d36,
      roughness: 0.62,
      metalness: 0.12,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x1c2026,
      roughness: 0.48,
      metalness: 0.68,
    });
    const acBodyMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x6b7280 : 0xd6d3cb,
      roughness: 0.64,
      metalness: 0.18,
    });
    const awningMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.05,
    });

    const signEm = isNight ? 0.78 : isEvening ? 0.34 : 0.08;
    const kenviMat = new THREE.MeshStandardMaterial({
      map: kenviSignTex,
      emissiveMap: kenviSignTex,
      emissive: 0xffe4b5,
      emissiveIntensity: signEm,
      roughness: 0.36,
    });
    const shivamMat = new THREE.MeshStandardMaterial({
      map: shivamSignTex,
      emissiveMap: shivamSignTex,
      emissive: 0xbfdbfe,
      emissiveIntensity: signEm,
      roughness: 0.36,
    });
    const masterMat = new THREE.MeshStandardMaterial({
      map: masterSignTex,
      emissiveMap: masterSignTex,
      emissive: 0xfef2f2,
      emissiveIntensity: signEm,
      roughness: 0.38,
    });
    const hinglajMat = new THREE.MeshStandardMaterial({
      map: hinglajSignTex,
      emissiveMap: hinglajSignTex,
      emissive: 0xfef3c7,
      emissiveIntensity: signEm,
      roughness: 0.42,
    });
    const amcMat = new THREE.MeshStandardMaterial({
      map: amcSignTex,
      emissiveMap: amcSignTex,
      emissive: 0xe0f2fe,
      emissiveIntensity: isNight ? 0.45 : 0.05,
      roughness: 0.48,
    });

    interface PlacedInst {
      matrix: THREE.Matrix4;
      color?: number;
    }

    const creamBlocks: PlacedInst[] = [];
    const terracottaBlocks: PlacedInst[] = [];
    const stoneBlocks: PlacedInst[] = [];
    const ochreBlocks: PlacedInst[] = [];
    const parapets: PlacedInst[] = [];
    const waterTanks: PlacedInst[] = [];
    const balconies: PlacedInst[] = [];
    const acUnits: PlacedInst[] = [];
    const awnings: PlacedInst[] = [];
    const kenviSigns: PlacedInst[] = [];
    const shivamSigns: PlacedInst[] = [];
    const masterSigns: PlacedInst[] = [];
    const hinglajSigns: PlacedInst[] = [];
    const signBrackets: PlacedInst[] = [];

    const bazaarTints = [0xffffff, 0xf6efe2, 0xeee8dc, 0xfaf3e6, 0xe8e4da];
    const awningColors = [0x991b1b, 0x1d4ed8, 0xb45309, 0x374151, 0x15803d, 0x7c2d12, 0x6b7280];

    const pushBox = (
      list: PlacedInst[],
      x: number,
      y: number,
      z: number,
      yaw: number,
      sx: number,
      sy: number,
      sz: number,
      color?: number
    ) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      list.push({ matrix: dummy.matrix.clone(), color });
    };

    // Row 1: Continuous Shoulder-to-Shoulder 3-5 Story Indian Bazaar Shopfronts right next to the narrow street!
    let streetCounter = 0;
    for (let i = 0; i < samples.length; i += 3) {
      const s = samples[i];
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      const localBarrier = cityBarrierOffsetAt(i);

      for (const side of [-1, 1]) {
        streetCounter++;
        const bw = 7.4 + rand() * 2.4;
        const bd = 10.8 + rand() * 1.8; // Slightly wider than 3-sample arc (~10.4m) so shopfronts meet seamlessly!
        const baseSetBack = -0.15 + rand() * 0.48; // Organic Indian old-city irregular building frontage!

        // Try hugging tight to the curb; on sharp inner corners step back gently rather than leaving an empty gap!
        let placed = false;
        let bx = 0;
        let bz = 0;
        let dist = 0;
        for (const extraBack of [0, 1.1, 2.3, 3.6]) {
          dist = localBarrier + baseSetBack + extraBack + bw * 0.5;
          bx = s.pos.x + s.right.x * side * dist;
          bz = s.pos.z + s.right.z * side * dist;
          if (isCityBoxClear(bx, bz, bw * 0.5, bd * 0.5, yaw, 1.55)) {
            placed = true;
            break;
          }
        }
        if (!placed) continue;

        const frontX = bx - s.right.x * side * (bw * 0.5);
        const frontZ = bz - s.right.z * side * (bw * 0.5);
        // Local -X points TOWARD the street on BOTH sides
        const faceYaw = side === -1 ? yaw : yaw + Math.PI;

        // Varied jagged old-city roofline (3 to 5 stories, towering closely over the narrow bazaar street!)
        const bh = 10.4 + rand() * 9.2;
        const roll = streetCounter % 4;
        const targetList =
          roll === 0
            ? creamBlocks
            : roll === 1
            ? stoneBlocks
            : roll === 2
            ? terracottaBlocks
            : ochreBlocks;

        pushBox(targetList, bx, 0.16, bz, yaw, bw, bh, bd, bazaarTints[streetCounter % bazaarTints.length]);
        boxColliders.push({
          x: bx,
          z: bz,
          halfW: bw * 0.5,
          halfD: bd * 0.5,
          cosYaw: Math.cos(yaw),
          sinYaw: Math.sin(yaw),
          sampleIdx: i,
        });

        // Flat Indian concrete terrace parapet rim + black rooftop water tank!
        pushBox(parapets, bx, 0.16 + bh, bz, yaw, bw * 1.03, 0.85, bd * 1.03);
        if (streetCounter % 3 === 0) {
          pushBox(
            waterTanks,
            bx + s.right.x * side * (bw * 0.14),
            0.98 + bh,
            bz + s.right.z * side * (bw * 0.14),
            yaw,
            1,
            1,
            1
          );
        }

        // Projecting weathered concrete balcony with dark metal railing overhanging the footpath
        const balX = frontX - s.right.x * side * 0.48;
        const balZ = frontZ - s.right.z * side * 0.48;
        pushBox(balconies, balX, 5.1, balZ, faceYaw, 1, 1, 1);
        if (bh > 12.6 && streetCounter % 2 === 0) {
          pushBox(balconies, balX, 8.8, balZ, faceYaw, 1, 1, 1);
        }

        // Exterior wall-mounted boxy white AC condenser unit on 1st/2nd floor facade
        if (streetCounter % 2 === 0) {
          const acX = frontX - s.right.x * side * 0.26 + s.tangent.x * 2.2;
          const acZ = frontZ - s.right.z * side * 0.26 + s.tangent.z * 2.2;
          pushBox(acUnits, acX, 4.15, acZ, faceYaw, 1, 1, 1);
        }

        // Worn market shopfront tarp/corrugated awning overhanging the narrow sidewalk right beside the road!
        const awnX = frontX - s.right.x * side * 0.82;
        const awnZ = frontZ - s.right.z * side * 0.82;
        pushBox(
          awnings,
          awnX,
          3.48,
          awnZ,
          faceYaw,
          0.82,
          1,
          bd * 0.84,
          awningColors[streetCounter % awningColors.length]
        );

        // Dense Layered Tall Projecting Vertical Indian Bazaar Shop Signboards (KENVI / SHIVAM / MASTER / HINGLAJ!)
        const signOut = 0.88 + (streetCounter % 3) * 0.22;
        const signY = 5.4 + (streetCounter % 4) * 1.35;
        const tanOff = streetCounter % 2 === 0 ? -1.8 : 1.8;
        const signX = frontX - s.right.x * side * signOut + s.tangent.x * tanOff;
        const signZ = frontZ - s.right.z * side * signOut + s.tangent.z * tanOff;
        const signYaw = faceYaw + Math.PI * 0.5;
        const signType = streetCounter % 4;
        const signList =
          signType === 0
            ? kenviSigns
            : signType === 1
            ? shivamSigns
            : signType === 2
            ? masterSigns
            : hinglajSigns;
        pushBox(signList, signX, signY, signZ, signYaw, 1, 1, 1);
        const brkX = frontX - s.right.x * side * (signOut * 0.5) + s.tangent.x * tanOff;
        const brkZ = frontZ - s.right.z * side * (signOut * 0.5) + s.tangent.z * tanOff;
        pushBox(signBrackets, brkX, signY + 0.85, brkZ, signYaw, 1, 1, 1);
        pushBox(signBrackets, brkX, signY - 0.85, brkZ, signYaw, 1, 1, 1);

        // Secondary smaller lower/upper projecting signboard on alternating shops (iconic layered market clutter!)
        if (streetCounter % 3 !== 0) {
          const s2Out = 0.72 + ((streetCounter + 1) % 2) * 0.24;
          const s2Y = signY > 7.0 ? 4.35 : 8.6;
          const s2Tan = -tanOff * 0.9;
          const s2X = frontX - s.right.x * side * s2Out + s.tangent.x * s2Tan;
          const s2Z = frontZ - s.right.z * side * s2Out + s.tangent.z * s2Tan;
          const s2List = (streetCounter + 2) % 4 === 2 ? masterSigns : (streetCounter + 1) % 2 === 0 ? shivamSigns : hinglajSigns;
          pushBox(s2List, s2X, s2Y, s2Z, signYaw, 0.85, 0.82, 0.85);
        }
      }
    }

    // Row 2: Tight Dense Multi-Story Old-City Skyline packed immediately behind the main bazaar street
    for (let tries = 0; tries < 520; tries++) {
      const sIdx = Math.floor(rand() * samples.length);
      const s = samples[sIdx];
      const side = rand() > 0.5 ? 1 : -1;
      const dist = barrierOffset + 11.5 + rand() * 44;
      const bx = s.pos.x + s.right.x * side * dist + (rand() - 0.5) * 10;
      const bz = s.pos.z + s.right.z * side * dist + (rand() - 0.5) * 10;
      const bw = 9.5 + rand() * 9.5;
      const bd = 9.5 + rand() * 9.5;
      if (!isClearOfCityRoad(bx, bz, Math.max(bw, bd) * 0.62 + 5.5)) continue;

      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      const bh = 13.5 + rand() * 14.5;
      const list =
        tries % 4 === 0
          ? creamBlocks
          : tries % 4 === 1
          ? stoneBlocks
          : tries % 4 === 2
          ? terracottaBlocks
          : ochreBlocks;
      pushBox(list, bx, -0.02, bz, yaw, bw, bh, bd, bazaarTints[tries % bazaarTints.length]);
      pushBox(parapets, bx, bh - 0.02, bz, yaw, bw * 1.02, 0.9, bd * 1.02);
    }

    const addInstBatch = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      items: PlacedInst[],
      useColor: boolean
    ) => {
      if (items.length === 0) return;
      const inst = new THREE.InstancedMesh(geo, mat, items.length);
      for (let idx = 0; idx < items.length; idx++) {
        inst.setMatrixAt(idx, items[idx].matrix);
        if (useColor && items[idx].color !== undefined) {
          colorTmp.setHex(items[idx].color!);
          inst.setColorAt(idx, colorTmp);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    };

    addInstBatch(unitBoxGeo, creamMat, creamBlocks, true);
    addInstBatch(unitBoxGeo, terracottaMat, terracottaBlocks, true);
    addInstBatch(unitBoxGeo, stoneMat, stoneBlocks, true);
    addInstBatch(unitBoxGeo, ochreMat, ochreBlocks, true);
    addInstBatch(unitBoxGeo, parapetMat, parapets, false);
    addInstBatch(tankGeo, tankMat, waterTanks, false);
    addInstBatch(balconyFloorGeo, parapetMat, balconies, false);
    addInstBatch(balconyRailGeo, ironMat, balconies, false);
    addInstBatch(acUnitGeo, acBodyMat, acUnits, false);
    addInstBatch(acFanGeo, ironMat, acUnits, false);
    addInstBatch(slantedAwningGeo, awningMat, awnings, true);
    addInstBatch(vertSignGeo, kenviMat, kenviSigns, false);
    addInstBatch(vertSignGeo, shivamMat, shivamSigns, false);
    addInstBatch(vertSignSmallGeo, masterMat, masterSigns, false);
    addInstBatch(vertSignGeo, hinglajMat, hinglajSigns, false);
    addInstBatch(signBracketGeo, ironMat, signBrackets, false);

    // =========================================================================
    // AUTHENTIC INDIAN STREET-SIDE PROPS & PARKED VEHICLES (TUCKED ALONG NARROW CURBS!)
    // - Iconic Green-and-Yellow 3-Wheel Auto-Rickshaws
    // - Parked Black/Colored Commuter Motorcycles (right beside curbs like photo!)
    // - Boxy White Indian Utility SUVs (with rear-mounted spare tire!)
    // - Municipal A.M.C. Street Pole Signboards & Blue Plastic Market Drums
    // =========================================================================

    // 1. Iconic Green & Yellow 3-Wheel Auto-Rickshaws tucked neatly along the shopfront curb!
    const autoBodyGeo = new THREE.BoxGeometry(1.18, 0.70, 2.25);
    autoBodyGeo.translate(0, 0.58, -0.04);
    const autoNoseGeo = new THREE.BoxGeometry(1.0, 0.76, 0.40);
    autoNoseGeo.translate(0, 0.62, 1.08);
    const autoRoofGeo = new THREE.BoxGeometry(1.20, 0.64, 1.90);
    autoRoofGeo.translate(0, 1.24, -0.14);
    const autoGlassGeo = new THREE.BoxGeometry(0.98, 0.50, 0.14);
    autoGlassGeo.translate(0, 1.20, 0.92);
    const autoWheelGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.16, 10);
    autoWheelGeo.rotateZ(Math.PI / 2);
    const autoWheelFGeo = autoWheelGeo.clone();
    autoWheelFGeo.translate(0, 0.23, 0.98);
    const autoWheelRLGeo = autoWheelGeo.clone();
    autoWheelRLGeo.translate(-0.52, 0.23, -0.78);
    const autoWheelRRGeo = autoWheelGeo.clone();
    autoWheelRRGeo.translate(0.52, 0.23, -0.78);

    const autoGreenMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x115e38 : 0x15803d,
      roughness: 0.36,
      metalness: 0.24,
    });
    const autoYellowMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0xb48212 : 0xfacc15,
      roughness: 0.42,
      metalness: 0.12,
    });
    const vehicleGlassMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.16,
      metalness: 0.55,
    });
    const vehicleTireMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.88 });

    const autoItems: PlacedInst[] = [];
    for (let i = 16; i < samples.length - 12; i += 28) {
      const s = samples[i];
      if (s.curvature > 0.22) continue;
      const side = (i % 56 === 16 ? 1 : -1) as -1 | 1;
      const lat = cityHalfRoadAt(i) + 1.15;
      const yaw = Math.atan2(s.tangent.x, s.tangent.z) + (i % 4 === 0 ? 0 : Math.PI);
      const ax = s.pos.x + s.right.x * side * lat;
      const az = s.pos.z + s.right.z * side * lat;
      pushBox(autoItems, ax, 0.20, az, yaw, 1, 1, 1);
      boxColliders.push({
        x: ax,
        z: az,
        halfW: 0.64,
        halfD: 1.22,
        cosYaw: Math.cos(yaw),
        sinYaw: Math.sin(yaw),
        sampleIdx: i,
      });
    }
    if (autoItems.length > 0) {
      addInstBatch(autoBodyGeo, autoGreenMat, autoItems, false);
      addInstBatch(autoNoseGeo, autoGreenMat, autoItems, false);
      addInstBatch(autoRoofGeo, autoYellowMat, autoItems, false);
      addInstBatch(autoGlassGeo, vehicleGlassMat, autoItems, false);
      addInstBatch(autoWheelFGeo, vehicleTireMat, autoItems, false);
      addInstBatch(autoWheelRLGeo, vehicleTireMat, autoItems, false);
      addInstBatch(autoWheelRRGeo, vehicleTireMat, autoItems, false);
    }

    // 2. Parked Commuter Motorcycles & Scooters angled along the narrow curb (just like foreground right of photo!)
    const bikeFrameGeo = new THREE.BoxGeometry(0.32, 0.44, 1.54);
    bikeFrameGeo.translate(0, 0.56, 0);
    const bikeTankGeo = new THREE.BoxGeometry(0.36, 0.26, 0.56);
    bikeTankGeo.translate(0, 0.84, 0.22);
    const bikeSeatGeo = new THREE.BoxGeometry(0.34, 0.14, 0.70);
    bikeSeatGeo.translate(0, 0.78, -0.34);
    const bikeHandleGeo = new THREE.BoxGeometry(0.74, 0.08, 0.10);
    bikeHandleGeo.translate(0, 1.02, 0.54);
    const bikeWheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.14, 10);
    bikeWheelGeo.rotateZ(Math.PI / 2);
    const bikeFrontWheelGeo = bikeWheelGeo.clone();
    bikeFrontWheelGeo.translate(0, 0.28, 0.60);
    const bikeRearWheelGeo = bikeWheelGeo.clone();
    bikeRearWheelGeo.translate(0, 0.28, -0.60);
    const bikeTankMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.35 });
    const bikeDarkMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.74, metalness: 0.25 });

    const bikeItems: PlacedInst[] = [];
    const bikePalette = [0x17191e, 0x1e293b, 0x991b1b, 0x334155, 0x1d4ed8, 0xd4d4d8];
    for (let i = 7; i < samples.length - 8; i += 12) {
      const s = samples[i];
      if (s.curvature > 0.24) continue;
      const side = (i % 24 === 7 ? 1 : -1) as -1 | 1;
      const lat = cityHalfRoadAt(i) + 1.02;
      const yaw = Math.atan2(s.tangent.x, s.tangent.z) + side * 0.52;
      const bx = s.pos.x + s.right.x * side * lat;
      const bz = s.pos.z + s.right.z * side * lat;
      pushBox(bikeItems, bx, 0.20, bz, yaw, 1, 1, 1, bikePalette[i % bikePalette.length]);
      boxColliders.push({
        x: bx,
        z: bz,
        halfW: 0.34,
        halfD: 0.86,
        cosYaw: Math.cos(yaw),
        sinYaw: Math.sin(yaw),
        sampleIdx: i,
      });
    }
    if (bikeItems.length > 0) {
      addInstBatch(bikeFrameGeo, bikeDarkMat, bikeItems, false);
      addInstBatch(bikeTankGeo, bikeTankMat, bikeItems, true);
      addInstBatch(bikeSeatGeo, bikeDarkMat, bikeItems, false);
      addInstBatch(bikeHandleGeo, ironMat, bikeItems, false);
      addInstBatch(bikeFrontWheelGeo, vehicleTireMat, bikeItems, false);
      addInstBatch(bikeRearWheelGeo, vehicleTireMat, bikeItems, false);
    }

    // 3. Occasional Boxy White Indian Utility SUV (with rear spare tire, matching the photo!) tucked along straight curbs
    const suvLowerGeo = new THREE.BoxGeometry(1.68, 0.80, 3.65);
    suvLowerGeo.translate(0, 0.70, 0);
    const suvCabinGeo = new THREE.BoxGeometry(1.58, 0.74, 2.38);
    suvCabinGeo.translate(0, 1.44, -0.32);
    const suvGlassGeo = new THREE.BoxGeometry(1.61, 0.54, 2.24);
    suvGlassGeo.translate(0, 1.44, -0.32);
    const suvSpareGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.20, 12);
    suvSpareGeo.rotateX(Math.PI / 2);
    suvSpareGeo.translate(0, 1.00, -1.88);
    const suvWhiteMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x9ca3af : 0xe8e6df,
      roughness: 0.42,
      metalness: 0.16,
    });
    const suvItems: PlacedInst[] = [];
    for (let i = 14; i < samples.length - 24; i += 54) {
      const s = samples[i];
      if (s.curvature > 0.16) continue;
      const side = (i % 108 === 14 ? -1 : 1) as -1 | 1;
      const lat = cityHalfRoadAt(i) + 1.32;
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      const sx = s.pos.x + s.right.x * side * lat;
      const sz = s.pos.z + s.right.z * side * lat;
      pushBox(suvItems, sx, 0.20, sz, yaw, 1, 1, 1);
      boxColliders.push({
        x: sx,
        z: sz,
        halfW: 0.88,
        halfD: 1.92,
        cosYaw: Math.cos(yaw),
        sinYaw: Math.sin(yaw),
        sampleIdx: i,
      });
    }
    if (suvItems.length > 0) {
      addInstBatch(suvLowerGeo, suvWhiteMat, suvItems, false);
      addInstBatch(suvCabinGeo, suvWhiteMat, suvItems, false);
      addInstBatch(suvGlassGeo, vehicleGlassMat, suvItems, false);
      addInstBatch(suvSpareGeo, vehicleTireMat, suvItems, false);
    }

    // 4. Municipal A.M.C. Curbside Pole Signboards & Blue Plastic Market Drums (knock-downable!)
    const amcPoleGeo = new THREE.CylinderGeometry(0.055, 0.07, 2.30, 6);
    amcPoleGeo.translate(0, 1.15, 0);
    const amcBoardGeo = new THREE.BoxGeometry(1.12, 1.12, 0.08);
    amcBoardGeo.translate(0, 2.28, 0);
    const drumGeo = new THREE.CylinderGeometry(0.30, 0.28, 0.86, 10);
    drumGeo.translate(0, 0.43, 0);
    const drumBlueMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x1e3a8a : 0x1d4ed8,
      roughness: 0.52,
      metalness: 0.08,
    });

    const amcItems: PlacedInst[] = [];
    const amcMeta: Array<{ x: number; y: number; z: number; groundY: number; sampleIdx: number }> = [];
    const drumItems: PlacedInst[] = [];
    const drumMeta: Array<{ x: number; y: number; z: number; groundY: number; sampleIdx: number }> = [];

    for (let i = 4; i < samples.length - 10; i += 22) {
      const s = samples[i];
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      const side = (i % 44 === 4 ? -1 : 1) as -1 | 1;
      const lat = cityHalfRoadAt(i) + 0.88;
      const px = s.pos.x + s.right.x * side * lat;
      const pz = s.pos.z + s.right.z * side * lat;
      pushBox(amcItems, px, 0.21, pz, yaw, 1, 1, 1);
      amcMeta.push({ x: px, y: 0.21, z: pz, groundY: s.pos.y + 0.1, sampleIdx: i });

      // Pair a blue plastic market drum tucked beside the opposite shopfront step
      const dLat = cityHalfRoadAt(i) + 1.38;
      const dx = s.pos.x - s.right.x * side * dLat;
      const dz = s.pos.z - s.right.z * side * dLat;
      pushBox(drumItems, dx, 0.21, dz, 0, 1, 1, 1);
      drumMeta.push({ x: dx, y: 0.21, z: dz, groundY: s.pos.y + 0.1, sampleIdx: i });
    }
    if (amcItems.length > 0) {
      const amcPoleInst = new THREE.InstancedMesh(amcPoleGeo, ironMat, amcItems.length);
      const amcBoardInst = new THREE.InstancedMesh(amcBoardGeo, amcMat, amcItems.length);
      for (let idx = 0; idx < amcItems.length; idx++) {
        const item = amcItems[idx];
        const meta = amcMeta[idx];
        amcPoleInst.setMatrixAt(idx, item.matrix);
        amcBoardInst.setMatrixAt(idx, item.matrix);
        const breakableId = registerBreakable('pole', meta.x, meta.y, meta.z, meta.groundY, [
          { mesh: amcPoleInst, instanceId: idx, worldMatrix: item.matrix },
          { mesh: amcBoardInst, instanceId: idx, worldMatrix: item.matrix },
        ]);
        poleColliders.push({
          x: meta.x,
          z: meta.z,
          radius: 0.24,
          sampleIdx: meta.sampleIdx,
          breakableId,
        });
      }
      amcPoleInst.instanceMatrix.needsUpdate = true;
      amcBoardInst.instanceMatrix.needsUpdate = true;
      amcPoleInst.computeBoundingSphere();
      amcBoardInst.computeBoundingSphere();
      group.add(amcPoleInst, amcBoardInst);
    }
    if (drumItems.length > 0) {
      const drumInst = new THREE.InstancedMesh(drumGeo, drumBlueMat, drumItems.length);
      for (let idx = 0; idx < drumItems.length; idx++) {
        const item = drumItems[idx];
        const meta = drumMeta[idx];
        drumInst.setMatrixAt(idx, item.matrix);
        const breakableId = registerBreakable('pot', meta.x, meta.y, meta.z, meta.groundY, [
          { mesh: drumInst, instanceId: idx, worldMatrix: item.matrix },
        ]);
        poleColliders.push({
          x: meta.x,
          z: meta.z,
          radius: 0.32,
          sampleIdx: meta.sampleIdx,
          breakableId,
        });
      }
      drumInst.instanceMatrix.needsUpdate = true;
      drumInst.computeBoundingSphere();
      group.add(drumInst);
    }

    // =========================================================================
    // CRISSCROSSING OVERHEAD UTILITY WIRES, INDIAN STREET UTILITY POLES & FESTIVE PENNANTS
    // =========================================================================
    const wireGeo = new THREE.BoxGeometry(1, 0.038, 0.038);
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.78 });
    const flagTriGeo = new THREE.BoxGeometry(0.28, 0.34, 0.04);
    const flagTriMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58 });

    const wireMatrices: THREE.Matrix4[] = [];
    const flagItems: PlacedInst[] = [];
    const festivePalette = [0xf97316, 0xf8fafc, 0x16a34a, 0xfacc15];

    for (let i = 4; i < samples.length - 4; i += 6) {
      const s = samples[i];
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      const span = cityBarrierOffsetAt(i) * 2 + 1.8;

      // Criss-crossing overhead electrical/telecom cables spanning tightly between opposite rooftops (photo sky!)
      const h1 = 7.8 + (i % 3) * 1.15;
      dummy.position.set(s.pos.x, s.pos.y + h1, s.pos.z);
      dummy.rotation.set(0, yaw + 0.22, 0);
      dummy.scale.set(span * 1.10, 1, 1);
      dummy.updateMatrix();
      wireMatrices.push(dummy.matrix.clone());

      dummy.position.set(s.pos.x, s.pos.y + h1 + 1.4, s.pos.z);
      dummy.rotation.set(0, yaw - 0.26, 0);
      dummy.scale.set(span * 1.12, 1, 1);
      dummy.updateMatrix();
      wireMatrices.push(dummy.matrix.clone());

      // Occasional higher diagonal wire crisscrossing the narrow sky strip
      if (i % 12 === 4) {
        dummy.position.set(s.pos.x, s.pos.y + h1 + 2.8, s.pos.z);
        dummy.rotation.set(0, yaw + 0.42, 0);
        dummy.scale.set(span * 1.24, 1, 1);
        dummy.updateMatrix();
        wireMatrices.push(dummy.matrix.clone());
      }

      if (i % 24 === 4) {
        const count = 7;
        const halfC = (count - 1) * 0.5;
        for (let k = 0; k < count; k++) {
          const u = (k - halfC) / Math.max(1, halfC);
          const lat = u * (span * 0.44);
          const sag = (1 - u * u) * 0.65;
          dummy.position.set(
            s.pos.x + s.right.x * lat,
            s.pos.y + h1 - 0.18 - sag,
            s.pos.z + s.right.z * lat
          );
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          flagItems.push({
            matrix: dummy.matrix.clone(),
            color: festivePalette[k % festivePalette.length],
          });
        }
      }
    }

    // Twin-Head Urban Streetlight Poles along the concrete median of City's Split-Route Diversions (ALL COLLIDABLE!)
    const twinPoleGeo = new THREE.CylinderGeometry(0.11, 0.20, 7.2, 8);
    twinPoleGeo.translate(0, 3.6, 0);
    const twinArmGeo = new THREE.BoxGeometry(2.6, 0.11, 0.11);
    twinArmGeo.translate(0, 7.1, 0);
    const twinLampGeo = new THREE.BoxGeometry(0.62, 0.14, 0.26);
    const twinLampMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xffd27d,
      emissiveIntensity: isNight ? 2.5 : isEvening ? 1.5 : 0.35,
    });
    const twinPoleMatrices: THREE.Matrix4[] = [];
    const twinBulbMatrices: THREE.Matrix4[] = [];
    const twinMeta: Array<{ x: number; y: number; z: number; groundY: number; sampleIdx: number }> = [];
    for (const d of diversions) {
      for (let di = d.startIdx + 6; di <= d.endIdx - 6; di += 10) {
        const s = samples[di % samples.length];
        const yaw = Math.atan2(s.tangent.x, s.tangent.z);
        dummy.position.set(s.pos.x, s.pos.y + 0.3, s.pos.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        twinPoleMatrices.push(dummy.matrix.clone());
        twinMeta.push({
          x: s.pos.x,
          y: s.pos.y + 0.3,
          z: s.pos.z,
          groundY: s.pos.y + 0.1,
          sampleIdx: di % samples.length,
        });
        for (const armSide of [-1.25, 1.25]) {
          dummy.position.set(
            s.pos.x + s.right.x * armSide,
            s.pos.y + 7.16,
            s.pos.z + s.right.z * armSide
          );
          dummy.updateMatrix();
          twinBulbMatrices.push(dummy.matrix.clone());
        }
      }
    }
    if (twinPoleMatrices.length > 0) {
      const tpInst = new THREE.InstancedMesh(twinPoleGeo, ironMat, twinPoleMatrices.length);
      const taInst = new THREE.InstancedMesh(twinArmGeo, ironMat, twinPoleMatrices.length);
      const tbInst = new THREE.InstancedMesh(twinLampGeo, twinLampMat, twinBulbMatrices.length);
      twinBulbMatrices.forEach((m, idx) => tbInst.setMatrixAt(idx, m));
      twinPoleMatrices.forEach((m, idx) => {
        tpInst.setMatrixAt(idx, m);
        taInst.setMatrixAt(idx, m);
        const meta = twinMeta[idx];
        const breakableId = registerBreakable('pole', meta.x, meta.y, meta.z, meta.groundY, [
          { mesh: tpInst, instanceId: idx, worldMatrix: m },
          { mesh: taInst, instanceId: idx, worldMatrix: m },
          { mesh: tbInst, instanceId: idx * 2, worldMatrix: twinBulbMatrices[idx * 2] },
          { mesh: tbInst, instanceId: idx * 2 + 1, worldMatrix: twinBulbMatrices[idx * 2 + 1] },
        ]);
        poleColliders.push({
          x: meta.x,
          z: meta.z,
          radius: 0.34,
          sampleIdx: meta.sampleIdx,
          breakableId,
        });
      });
      for (const inst of [tpInst, taInst, tbInst]) {
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        group.add(inst);
      }
    }

    if (wireMatrices.length > 0) {
      const wireInst = new THREE.InstancedMesh(wireGeo, wireMat, wireMatrices.length);
      wireMatrices.forEach((m, idx) => wireInst.setMatrixAt(idx, m));
      wireInst.instanceMatrix.needsUpdate = true;
      wireInst.computeBoundingSphere();
      group.add(wireInst);
    }
    addInstBatch(flagTriGeo, flagTriMat, flagItems, true);

    disposables.push(
      creamTex.map,
      creamTex.emissiveMap,
      terracottaTex.map,
      terracottaTex.emissiveMap,
      stoneTex.map,
      stoneTex.emissiveMap,
      ochreTex.map,
      ochreTex.emissiveMap,
      kenviSignTex,
      shivamSignTex,
      masterSignTex,
      hinglajSignTex,
      amcSignTex,
      unitBoxGeo,
      tankGeo,
      slantedAwningGeo,
      balconyFloorGeo,
      balconyRailGeo,
      acUnitGeo,
      acFanGeo,
      vertSignGeo,
      vertSignSmallGeo,
      signBracketGeo,
      creamMat,
      terracottaMat,
      stoneMat,
      ochreMat,
      parapetMat,
      tankMat,
      ironMat,
      acBodyMat,
      awningMat,
      kenviMat,
      shivamMat,
      masterMat,
      hinglajMat,
      amcMat,
      autoBodyGeo,
      autoNoseGeo,
      autoRoofGeo,
      autoGlassGeo,
      autoWheelGeo,
      autoWheelFGeo,
      autoWheelRLGeo,
      autoWheelRRGeo,
      autoGreenMat,
      autoYellowMat,
      vehicleGlassMat,
      vehicleTireMat,
      bikeFrameGeo,
      bikeTankGeo,
      bikeSeatGeo,
      bikeHandleGeo,
      bikeWheelGeo,
      bikeFrontWheelGeo,
      bikeRearWheelGeo,
      bikeTankMat,
      bikeDarkMat,
      suvLowerGeo,
      suvCabinGeo,
      suvGlassGeo,
      suvSpareGeo,
      suvWhiteMat,
      amcPoleGeo,
      amcBoardGeo,
      drumGeo,
      drumBlueMat,
      wireGeo,
      wireMat,
      flagTriGeo,
      flagTriMat,
      twinPoleGeo,
      twinArmGeo,
      twinLampGeo,
      twinLampMat
    );
  }

  if (isStadium) {
    // =========================================================================
    // FULL-BOWL MULTI-TIER AUDIENCE SEATING STAGES + SEATED SPECTATORS + JUMBOTRONS!
    // Each stage has:
    //   - Front trackside concrete sponsor wall + red/gold RUSH LINE parapet trim
    //   - 5 physically stepped amphitheater bleacher tiers climbing skyward away from track
    //   - Hundreds of colorful 3D seated spectators (torso + head) sitting across every tier!
    //   - Cantilevered white stadium canopy roof + rear steel trusses + glowing LED ribbon
    //   - Wrapped continuously around the ENTIRE outer bowl + spacious infield viewing areas!
    // =========================================================================
    const crowdTex = createStadiumCrowdTexture(effectiveAniso);
    const jumbotronTex = createStadiumJumbotronTexture(effectiveAniso);

    const stageLength = 21.5;

    // 1. Trackside concrete front parapet wall & vivid red/gold stadium fascia (deeply skirted 1.6m below datum!)
    const stageSkirt = 1.6;
    const frontWallGeo = new THREE.BoxGeometry(1.1, 2.0 + stageSkirt, stageLength);
    frontWallGeo.translate(-6.4, (2.0 - stageSkirt) * 0.5, 0);
    const frontWallMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.65,
      metalness: 0.12,
    });
    const fasciaStripeGeo = new THREE.BoxGeometry(1.22, 0.55, stageLength + 0.1);
    fasciaStripeGeo.translate(-6.4, 1.72, 0);
    const fasciaStripeMat = new THREE.MeshStandardMaterial({
      color: 0xe5252b,
      emissive: isNight ? 0x7f1d1d : 0x000000,
      emissiveIntensity: isNight ? 0.55 : 0,
      roughness: 0.42,
    });

    // 2. Five physically stepped amphitheater seating tiers rising from trackside (-X) to rear (+X)!
    const tierSpecs = [
      { x: -4.4, h: 2.3, d: 2.8 },
      { x: -1.7, h: 3.9, d: 2.8 },
      { x: 1.0, h: 5.5, d: 2.8 },
      { x: 3.7, h: 7.1, d: 2.8 },
      { x: 6.4, h: 8.7, d: 3.0 },
    ];
    const tierGeos = tierSpecs.map((ts) => {
      const g = new THREE.BoxGeometry(ts.d, ts.h + stageSkirt, stageLength);
      g.translate(ts.x, (ts.h - stageSkirt) * 0.5, 0);
      return g;
    });
    const tierMat = new THREE.MeshStandardMaterial({
      map: crowdTex,
      roughness: 0.72,
      metalness: 0.08,
    });

    // 3. Rear concourse enclosure wall, structural steel canopy pillars & cantilevered architectural roof!
    const backWallGeo = new THREE.BoxGeometry(1.0, 12.6 + stageSkirt, stageLength);
    backWallGeo.translate(8.1, (12.6 - stageSkirt) * 0.5, 0);
    const backWallMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.62,
      metalness: 0.35,
    });
    const canopyGeo = new THREE.BoxGeometry(16.8, 0.68, stageLength + 0.6);
    canopyGeo.rotateZ(-0.11); // slight upward architectural tilt toward track!
    canopyGeo.translate(0.6, 13.0, 0);
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.36,
      metalness: 0.32,
    });
    const canopyLedGeo = new THREE.BoxGeometry(0.42, 0.35, stageLength + 0.4);
    canopyLedGeo.translate(-7.5, 13.45, 0);
    const canopyLedMat = new THREE.MeshStandardMaterial({
      color: 0xffd014,
      emissive: 0xffd014,
      emissiveIntensity: isNight ? 2.1 : 0.75,
      roughness: 0.2,
    });
    const stPillarGeo = new THREE.BoxGeometry(0.75, 12.6 + stageSkirt, 0.75);
    const stPillarMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.68,
    });

    // Collect outer stadium bowl stages (side = -1: full 360° perimeter!) + spacious infield stages (side = +1)
    const stagePlacements: Array<{ x: number; y: number; z: number; yaw: number; side: -1 | 1 }> = [];
    const stageMatrices: THREE.Matrix4[] = [];
    const pillarMatrices: THREE.Matrix4[] = [];

    // Outer Stadium Bowl (continuous encircling audience stages!)
    for (let i = 0; i < samples.length; i += 11) {
      const s = samples[i];
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      // Place center of stage at barrierOffset + 10.6 so trackside front wall (-6.4) sits neatly at barrierOffset + 4.2m!
      const dist = barrierOffset + 10.6;
      const sx = s.pos.x - s.right.x * dist;
      const sz = s.pos.z - s.right.z * dist;
      if (!isClearOfTrack(sx, sz, barrierOffset + 7.2)) continue;

      dummy.position.set(sx, s.pos.y - 0.1, sz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stageMatrices.push(dummy.matrix.clone());
      stagePlacements.push({ x: sx, y: s.pos.y - 0.1, z: sz, yaw, side: -1 });
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      boxColliders.push({
        x: sx + cosY * 0.85,
        z: sz - sinY * 0.85,
        halfW: 7.7,
        halfD: stageLength * 0.5,
        cosYaw: cosY,
        sinYaw: sinY,
        sampleIdx: i,
      });
    }

    // Infield Audience Viewing Stages along clear straights & main paddock plaza (facing straight at track!)
    for (let i = 10; i < samples.length - 10; i += 14) {
      const s = samples[i];
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      const dist = barrierOffset + 11.4;
      const sx = s.pos.x + s.right.x * dist;
      const sz = s.pos.z + s.right.z * dist;
      // Strict clearance so infield stages never touch opposite inner curves
      if (!isClearOfTrack(sx, sz, barrierOffset + 10.2)) continue;

      const stageYaw = yaw + Math.PI;
      dummy.position.set(sx, s.pos.y - 0.1, sz);
      dummy.rotation.set(0, stageYaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stageMatrices.push(dummy.matrix.clone());
      stagePlacements.push({ x: sx, y: s.pos.y - 0.1, z: sz, yaw: stageYaw, side: 1 });
      const cosY = Math.cos(stageYaw);
      const sinY = Math.sin(stageYaw);
      boxColliders.push({
        x: sx + cosY * 0.85,
        z: sz - sinY * 0.85,
        halfW: 7.7,
        halfD: stageLength * 0.5,
        cosYaw: cosY,
        sinYaw: sinY,
        sampleIdx: i,
      });
    }

    if (stageMatrices.length > 0) {
      const frontWallInst = new THREE.InstancedMesh(frontWallGeo, frontWallMat, stageMatrices.length);
      const fasciaInst = new THREE.InstancedMesh(fasciaStripeGeo, fasciaStripeMat, stageMatrices.length);
      const backWallInst = new THREE.InstancedMesh(backWallGeo, backWallMat, stageMatrices.length);
      const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, stageMatrices.length);
      const canopyLedInst = new THREE.InstancedMesh(canopyLedGeo, canopyLedMat, stageMatrices.length);
      const tierInsts = tierGeos.map((g) => new THREE.InstancedMesh(g, tierMat, stageMatrices.length));

      stageMatrices.forEach((m, idx) => {
        frontWallInst.setMatrixAt(idx, m);
        fasciaInst.setMatrixAt(idx, m);
        backWallInst.setMatrixAt(idx, m);
        canopyInst.setMatrixAt(idx, m);
        canopyLedInst.setMatrixAt(idx, m);
        for (let t = 0; t < tierInsts.length; t++) {
          tierInsts[t].setMatrixAt(idx, m);
        }
      });

      // Twin rear steel roof support columns per stage
      for (const sp of stagePlacements) {
        const cosY = Math.cos(sp.yaw);
        const sinY = Math.sin(sp.yaw);
        for (const localZ of [-8.2, 8.2]) {
          const lx = 7.4;
          const wx = sp.x + lx * cosY + localZ * sinY;
          const wz = sp.z - lx * sinY + localZ * cosY;
          dummy.position.set(wx, sp.y + 6.3, wz);
          dummy.rotation.set(0, sp.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          pillarMatrices.push(dummy.matrix.clone());
        }
      }

      const pillarInst = new THREE.InstancedMesh(stPillarGeo, stPillarMat, pillarMatrices.length);
      pillarMatrices.forEach((m, idx) => pillarInst.setMatrixAt(idx, m));

      for (const inst of [
        frontWallInst,
        fasciaInst,
        backWallInst,
        canopyInst,
        canopyLedInst,
        pillarInst,
        ...tierInsts,
      ]) {
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        group.add(inst);
      }

      // 4. Thousands of 3D Seated Spectators sitting across all 5 stepped tiers (only 2 GPU draw calls!)
      const specBodyGeo = new THREE.BoxGeometry(0.46, 0.72, 0.52);
      specBodyGeo.translate(0, 0.36, 0);
      const specHeadGeo = new THREE.SphereGeometry(0.22, 5, 4);
      specHeadGeo.translate(0, 0.92, 0);
      const specBodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
      const specHeadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });

      const jerseyPalette = [0xe5252b, 0xffd014, 0x2563eb, 0xf8fafc, 0xf97316, 0x10b981, 0x38bdf8, 0xa855f7];
      const skinPalette = [0xf5d0b5, 0xe8b896, 0xc68b63, 0x8d5524, 0xffdfc4];

      const seatsPerRow = lowPower ? 7 : 10;
      const maxSpectators = stagePlacements.length * tierSpecs.length * seatsPerRow;
      const specBodyInst = new THREE.InstancedMesh(specBodyGeo, specBodyMat, maxSpectators);
      const specHeadInst = new THREE.InstancedMesh(specHeadGeo, specHeadMat, maxSpectators);

      let sCount = 0;
      for (let stIdx = 0; stIdx < stagePlacements.length; stIdx++) {
        const sp = stagePlacements[stIdx];
        const cosY = Math.cos(sp.yaw);
        const sinY = Math.sin(sp.yaw);

        for (let t = 0; t < tierSpecs.length; t++) {
          const ts = tierSpecs[t];
          for (let seat = 0; seat < seatsPerRow; seat++) {
            // Skip occasional empty seats & center aisle for natural cheering stadium look
            if (seat === Math.floor(seatsPerRow / 2)) continue;
            if (rand() < 0.14) continue;
            if (sCount >= maxSpectators) break;

            const u = (seat + 0.5) / seatsPerRow;
            const localZ = (u - 0.5) * (stageLength - 2.4) + (rand() - 0.5) * 0.45;
            const localX = ts.x - 0.25 + (rand() - 0.5) * 0.55;
            const wx = sp.x + localX * cosY + localZ * sinY;
            const wz = sp.z - localX * sinY + localZ * cosY;
            const wy = sp.y + ts.h;

            const scaleH = 0.88 + rand() * 0.26;
            dummy.position.set(wx, wy, wz);
            dummy.rotation.set(0, sp.yaw, 0);
            dummy.scale.set(1, scaleH, 1);
            dummy.updateMatrix();
            specBodyInst.setMatrixAt(sCount, dummy.matrix);
            specHeadInst.setMatrixAt(sCount, dummy.matrix);

            colorTmp.setHex(jerseyPalette[(stIdx * 7 + t * 13 + seat * 5) % jerseyPalette.length]);
            specBodyInst.setColorAt(sCount, colorTmp);
            colorTmp.setHex(skinPalette[(stIdx + t * 3 + seat) % skinPalette.length]);
            specHeadInst.setColorAt(sCount, colorTmp);
            sCount++;
          }
        }
      }
      specBodyInst.count = sCount;
      specHeadInst.count = sCount;
      specBodyInst.instanceMatrix.needsUpdate = true;
      specHeadInst.instanceMatrix.needsUpdate = true;
      if (specBodyInst.instanceColor) specBodyInst.instanceColor.needsUpdate = true;
      if (specHeadInst.instanceColor) specHeadInst.instanceColor.needsUpdate = true;
      specBodyInst.computeBoundingSphere();
      specHeadInst.computeBoundingSphere();
      group.add(specBodyInst, specHeadInst);

      disposables.push(specBodyGeo, specHeadGeo, specBodyMat, specHeadMat);
    }

    // 5. Four Giant Elevated Stadium Jumbotron Scoreboard Screens above the outer grandstands!
    const jumboFrameGeo = new THREE.BoxGeometry(1.1, 8.4, 16.4);
    const jumboScreenGeo = new THREE.PlaneGeometry(15.2, 7.2);
    jumboScreenGeo.rotateY(Math.PI / 2); // faces +X; we flip inward toward track
    const jumboPylonGeo = new THREE.CylinderGeometry(0.4, 0.55, 22.0, 8);
    jumboPylonGeo.translate(0, 8.5, 0);
    const jumboScreenMat = new THREE.MeshStandardMaterial({
      map: jumbotronTex,
      emissiveMap: jumbotronTex,
      emissive: 0xffffff,
      emissiveIntensity: isNight ? 1.05 : 0.45,
      roughness: 0.2,
    });

    const jumboIndices = [45, 195, 345, 495];
    for (const ji of jumboIndices) {
      const s = samples[ji % samples.length];
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      const dist = barrierOffset + 19.5;
      const jx = s.pos.x - s.right.x * dist;
      const jz = s.pos.z - s.right.z * dist;

      const jGroup = new THREE.Group();
      jGroup.position.set(jx, Math.min(s.pos.y, sampleMeshGroundY(jx, jz) + 0.2), jz);
      jGroup.rotation.y = yaw;

      const leftPylon = new THREE.Mesh(jumboPylonGeo, stPillarMat);
      leftPylon.position.set(0, 0, -5.6);
      const rightPylon = new THREE.Mesh(jumboPylonGeo, stPillarMat);
      rightPylon.position.set(0, 0, 5.6);
      const frame = new THREE.Mesh(jumboFrameGeo, stPillarMat);
      frame.position.set(0, 19.2, 0);
      // Screen sits on local -X face pointing directly back toward the racing track!
      const screen = new THREE.Mesh(jumboScreenGeo, jumboScreenMat);
      screen.rotation.y = Math.PI;
      screen.position.set(-0.62, 19.2, 0);

      jGroup.add(leftPylon, rightPylon, frame, screen);
      group.add(jGroup);
    }

    // 6. Eight Giant Stadium Corner Floodlight Towers rising above the arena bowl
    const mastGeo = new THREE.CylinderGeometry(0.45, 0.85, 34, 8);
    mastGeo.translate(0, 15, 0);
    const headGeo = new THREE.BoxGeometry(7.2, 3.0, 1.2);
    headGeo.translate(0, 32.4, 0);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfef08a,
      emissiveIntensity: isNight ? 2.6 : 1.1,
      roughness: 0.2,
    });
    const towerCount = 8;
    const mastInst = new THREE.InstancedMesh(mastGeo, stPillarMat, towerCount);
    const headInst = new THREE.InstancedMesh(headGeo, headMat, towerCount);
    for (let k = 0; k < towerCount; k++) {
      const ang = (k / towerCount) * Math.PI * 2;
      const tx = centerX + Math.cos(ang) * 172;
      const tz = centerZ + Math.sin(ang) * 192;
      dummy.position.set(tx, sampleMeshGroundY(tx, tz) - 0.35, tz);
      dummy.rotation.set(0, Math.atan2(centerX - tx, centerZ - tz), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mastInst.setMatrixAt(k, dummy.matrix);
      headInst.setMatrixAt(k, dummy.matrix);
    }
    mastInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    mastInst.computeBoundingSphere();
    headInst.computeBoundingSphere();
    group.add(mastInst, headInst);

    disposables.push(
      crowdTex,
      jumbotronTex,
      frontWallGeo,
      frontWallMat,
      fasciaStripeGeo,
      fasciaStripeMat,
      ...tierGeos,
      tierMat,
      backWallGeo,
      backWallMat,
      canopyGeo,
      canopyMat,
      canopyLedGeo,
      canopyLedMat,
      stPillarGeo,
      stPillarMat,
      jumboFrameGeo,
      jumboScreenGeo,
      jumboPylonGeo,
      jumboScreenMat,
      mastGeo,
      headGeo,
      headMat
    );
  }

  // Pine / Broadleaf woodland forest, boulders, meadow bushes & fallen logs belong on natural/circuit tracks — NOT downtown City Streets!
  if (!isCity) {
  const maxTrees = isHill
    ? lowPower
      ? 520
      : 980
    : isOffroad
    ? lowPower
      ? 320
      : 580
    : isStadium
    ? 95
    : isGoKart
    ? 185
    : 310;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, maxTrees);
  const tier1Inst = new THREE.InstancedMesh(tier1Geo, tier1Mat, maxTrees);
  const tier2Inst = new THREE.InstancedMesh(tier2Geo, tier2Mat, maxTrees);
  const tier3Inst = new THREE.InstancedMesh(tier3Geo, tier3Mat, maxTrees);

  let tCount = 0;
  const maxTreeTries = isHill ? 7200 : isOffroad ? 4200 : 1800;
  for (let tries = 0; tries < maxTreeTries && tCount < maxTrees; tries++) {
    let sampleIdx = Math.floor(rand() * samples.length);
    let x = 0;
    let z = 0;
    let dist = barrierOffset + 10;

    if (isHill && rand() < 0.42) {
      // Blanket BOTH steep Nallamala hills flanking the Krishna river gorge and the forested reservoir shoreline!
      const band = rand();
      if (band < 0.36) {
        // Dense East Nallamala Hill rainforest canopy between and above the ghat switchbacks
        z = -380 + rand() * 720;
        x = 68 + rand() * 290;
      } else if (band < 0.72) {
        // Dense West Nallamala Hill rainforest canopy rising opposite the river gorge
        z = -380 + rand() * 720;
        x = -68 - rand() * 290;
      } else {
        // Far Northern reservoir headlands & forested peninsulas framing the high turquoise lake!
        z = -620 + rand() * 250;
        x = (rand() > 0.5 ? 1 : -1) * (135 + rand() * 260);
      }
      dist = barrierOffset + 48;
    } else {
      const sample = samples[sampleIdx];
      const side = rand() > 0.5 ? 1 : -1;
      // Area 83 & Srisailam Nallamala Hills pack lush broadleaf trees tightly into every roadside & hillside pocket!
      const closeBand = rand() < (isOffroad || isHill ? 0.72 : 0.45);
      dist = closeBand
        ? barrierOffset + (isOffroad || isHill ? 4.4 : 6.5) + rand() * (isOffroad || isHill ? 20 : 20)
        : barrierOffset + (isOffroad || isHill ? 22 : 24) + rand() * (isGoKart ? 95 : isOffroad || isHill ? 140 : 150);
      x = sample.pos.x + sample.right.x * side * dist + (rand() - 0.5) * (isOffroad || isHill ? 14 : 18);
      z = sample.pos.z + sample.right.z * side * dist + (rand() - 0.5) * (isOffroad || isHill ? 14 : 18);
    }

    if (!isClearOfTrack(x, z, barrierOffset + (isCity ? 18 : isStadium ? 22 : isOffroad || isHill ? 4.2 : 5.2))) continue;
    // Keep Area 83 & Srisailam viewpoints, paddock tents & clearings free of trees!
    if (isOffroad && area83ClearZones.some((cz) => (x - cz.x) * (x - cz.x) + (z - cz.z) * (z - cz.z) < cz.r * cz.r)) continue;
    if (isHill && shiradiClearZones.some((cz) => (x - cz.x) * (x - cz.x) + (z - cz.z) * (z - cz.z) < cz.r * cz.r)) continue;
    // Keep the Riverside river channel completely open water (no trees inside the river!)
    if (isRiverside && dist < barrierOffset + 52) {
      const sp = samples[sampleIdx];
      const latCheck = (x - sp.pos.x) * sp.right.x + (z - sp.pos.z) * sp.right.z;
      if (latCheck > 0) continue;
    }
    if (isInsidePond(x, z)) continue;

    const gy = sampleMeshGroundY(x, z);
    // Keep the Srisailam Reservoir, concrete dam footprint, spillway plunge pool, river gorge & bridge completely clear!
    if (isInsideSrisailamWaterOrDam(x, z, gy)) continue;
    const s = isHill ? 0.85 + rand() * 0.92 : isOffroad ? 0.72 + rand() * 0.74 : 0.78 + rand() * 0.62;
    const sy = s * (isHill ? 0.92 + rand() * 0.42 : isOffroad ? 0.86 + rand() * 0.34 : 0.88 + rand() * 0.36);

    // Sink trunk base slightly deeper (-0.42m on steep Nallamala slopes) so trees NEVER float on valley hillsides!
    dummy.position.set(x, gy - (isHill ? 0.42 : 0.14), z);
    dummy.rotation.set((rand() - 0.5) * 0.05, rand() * Math.PI * 2, (rand() - 0.5) * 0.05);
    dummy.scale.set(s, sy, s);
    dummy.updateMatrix();

    const treeWorldMat = dummy.matrix.clone();
    trunkInst.setMatrixAt(tCount, treeWorldMat);
    tier1Inst.setMatrixAt(tCount, treeWorldMat);
    tier2Inst.setMatrixAt(tCount, treeWorldMat);
    tier3Inst.setMatrixAt(tCount, treeWorldMat);

    // Every tree within drivable side-road range is a movable knock-downable object (Area 83 & Shiradi stay safely behind barriers!)
    if (!isOffroad && !isHill && dist < barrierOffset + 42) {
      const breakableId = registerBreakable('tree', x, gy - 0.12, z, gy + 0.08, [
        { mesh: trunkInst, instanceId: tCount, worldMatrix: treeWorldMat },
        { mesh: tier1Inst, instanceId: tCount, worldMatrix: treeWorldMat },
        { mesh: tier2Inst, instanceId: tCount, worldMatrix: treeWorldMat },
        { mesh: tier3Inst, instanceId: tCount, worldMatrix: treeWorldMat },
      ]);
      poleColliders.push({
        x,
        z,
        radius: 0.68 * s,
        sampleIdx,
        breakableId,
      });
    }

    const hueShift = (rand() - 0.5) * (isOffroad || isHill ? 0.06 : 0.045);
    const lightShift = (rand() - 0.5) * 0.08;
    if (isHill) {
      // Rich Western Ghats tropical rainforest canopy (deep emerald shade -> vibrant jungle green -> sunlit chartreuse tips)
      colorTmp.setHSL(0.32 + hueShift, isNight ? 0.42 : 0.62, (isNight ? 0.12 : 0.2) + lightShift);
      tier1Inst.setColorAt(tCount, colorTmp);
      colorTmp.setHSL(0.28 + hueShift, isNight ? 0.44 : 0.66, (isNight ? 0.16 : 0.29) + lightShift);
      tier2Inst.setColorAt(tCount, colorTmp);
      colorTmp.setHSL(0.24 + hueShift, isNight ? 0.46 : 0.7, (isNight ? 0.2 : 0.4) + lightShift);
      tier3Inst.setColorAt(tCount, colorTmp);
    } else if (isOffroad) {
      // Warm golden-sunlit broadleaf woodland foliage (rich olive-emerald shadows to golden-chartreuse sunlit tops)
      colorTmp.setHSL(0.25 + hueShift, isNight ? 0.38 : 0.54, (isNight ? 0.16 : 0.27) + lightShift);
      tier1Inst.setColorAt(tCount, colorTmp);
      colorTmp.setHSL(0.22 + hueShift, isNight ? 0.42 : 0.58, (isNight ? 0.21 : 0.36) + lightShift);
      tier2Inst.setColorAt(tCount, colorTmp);
      colorTmp.setHSL(0.19 + hueShift, isNight ? 0.44 : 0.62, (isNight ? 0.25 : 0.46) + lightShift);
      tier3Inst.setColorAt(tCount, colorTmp);
    } else {
      colorTmp.setHSL(0.32 + hueShift, isNight ? 0.42 : 0.62, (isNight ? 0.18 : 0.34) + lightShift);
      tier1Inst.setColorAt(tCount, colorTmp);
      colorTmp.setHSL(0.30 + hueShift, isNight ? 0.45 : 0.66, (isNight ? 0.23 : 0.44) + lightShift);
      tier2Inst.setColorAt(tCount, colorTmp);
      colorTmp.setHSL(0.28 + hueShift, isNight ? 0.48 : 0.70, (isNight ? 0.28 : 0.52) + lightShift);
      tier3Inst.setColorAt(tCount, colorTmp);
    }
    tCount++;
  }

  for (const inst of [trunkInst, tier1Inst, tier2Inst, tier3Inst]) {
    inst.count = tCount;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = !lowPower;
    inst.computeBoundingSphere();
    group.add(inst);
  }
  disposables.push(trunkGeo, trunkMat, tier1Geo, tier1Mat, tier2Geo, tier2Mat, tier3Geo, tier3Mat);

  // C. Faceted Angular Boulders (dark basalt rocks on Shiradi Hill; warm sandstone on Area 83; alpine grey elsewhere!)
  const rockGeo = new THREE.DodecahedronGeometry(1.5, 0);
  rockGeo.translate(0, 0.72, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x565c68 : isHill ? 0x5b6268 : isOffroad ? 0xa39178 : 0xa5a7ad,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
  });

  // D. Stylized Green Meadow Bush / Jungle Shrub Tufts (clustering near rocks, logs, guardrails & tree bases!)
  const bushGeo = new THREE.IcosahedronGeometry(0.85, 0);
  bushGeo.translate(0, 0.45, 0);
  const bushMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x1b421f : isHill ? 0x2f7d2a : 0x4dbe2e,
    roughness: 0.84,
    metalness: 0.01,
    flatShading: true,
  });

  const maxRocks = isHill ? 170 : 130;
  const maxBushes = isHill ? (lowPower ? 280 : 460) : 260;
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, maxRocks);
  const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, maxBushes);

  let rCount = 0;
  let bCount = 0;

  const addBushCluster = (cx: number, _cy: number, cz: number, count: number, overrideY?: number) => {
    for (let k = 0; k < count && bCount < maxBushes; k++) {
      const ang = rand() * Math.PI * 2;
      const rad = 0.6 + rand() * 1.4;
      const bx = cx + Math.cos(ang) * rad;
      const bz = cz + Math.sin(ang) * rad;
      const s = 0.65 + rand() * 0.75;
      const by = overrideY !== undefined ? overrideY : sampleMeshGroundY(bx, bz);
      dummy.position.set(bx, by - 0.14 * s, bz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s * 1.15, s * 0.75, s);
      dummy.updateMatrix();
      bushInst.setMatrixAt(bCount, dummy.matrix);
      colorTmp.setHSL(0.28 + (rand() - 0.5) * 0.05, isNight ? 0.46 : 0.68, (isNight ? 0.22 : 0.45) + rand() * 0.12);
      bushInst.setColorAt(bCount, colorTmp);
      bCount++;
    }
  };

  // Ring pond shorelines with stylized boulders & green reeds/bushes
  for (const p of pondCenters) {
    for (let k = 0; k < 8 && rCount < maxRocks; k++) {
      const ang = (k / 8) * Math.PI * 2 + rand() * 0.4;
      const bx = p.x + Math.cos(ang) * (p.rx - 1.2);
      const bz = p.z + Math.sin(ang) * (p.rz - 1.2);
      if (!isClearOfTrack(bx, bz, barrierOffset + 2.5)) continue;
      const sx = 0.9 + rand() * 1.3;
      const sy = 0.6 + rand() * 0.85;
      const sz = 0.9 + rand() * 1.3;
      const bankY = Math.min(p.y, sampleMeshGroundY(bx, bz) + 0.12);
      dummy.position.set(bx, bankY - 0.28 * sy, bz);
      dummy.rotation.set(rand() * 0.25, rand() * Math.PI * 2, rand() * 0.25);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(rCount, dummy.matrix);
      colorTmp.setHSL(0.6, 0.05, (isNight ? 0.28 : 0.56) + rand() * 0.14);
      rockInst.setColorAt(rCount, colorTmp);
      rCount++;
      addBushCluster(bx, bankY, bz, 2, bankY);
    }
  }

  // Roadside & meadow faceted boulders paired with green bush tufts (strict radius clearance so ZERO stones intrude onto road!)
  for (let tries = 0; tries < 700 && rCount < maxRocks; tries++) {
    const sampleIdx = Math.floor(rand() * samples.length);
    const sample = samples[sampleIdx];
    const side = rand() > 0.5 ? 1 : -1;
    const dist = barrierOffset + (isHill ? 10.5 : 3.8) + rand() * (isGoKart ? 55 : isHill ? 86 : 92);
    const x = sample.pos.x + sample.right.x * side * dist;
    const z = sample.pos.z + sample.right.z * side * dist;
    const isNearRoad = dist < barrierOffset + (isHill ? 20 : 14);
    const sx = isHill
      ? isNearRoad
        ? 0.75 + rand() * 0.8
        : 1.1 + rand() * 1.7
      : isNearRoad
      ? 0.9 + rand() * 1.4
      : 1.4 + rand() * 3.0;
    const sy = isHill
      ? isNearRoad
        ? 0.55 + rand() * 0.65
        : 0.85 + rand() * 1.4
      : isNearRoad
      ? 0.65 + rand() * 1.05
      : 1.0 + rand() * 2.6;
    const sz = isHill
      ? isNearRoad
        ? 0.75 + rand() * 0.8
        : 1.1 + rand() * 1.7
      : isNearRoad
      ? 0.9 + rand() * 1.4
      : 1.4 + rand() * 3.0;
    const rockRadius = Math.max(sx, sz) * 1.55;
    if (!isClearOfTrack(x, z, barrierOffset + rockRadius + (isHill ? 6.5 : 2.8))) continue;
    if (isInsidePond(x, z)) continue;
    const gy = sampleMeshGroundY(x, z);
    if (isHill) {
      if (isInsideSrisailamWaterOrDam(x, z, gy)) continue;
      if (
        shiradiClearZones.some(
          (cz) => (x - cz.x) * (x - cz.x) + (z - cz.z) * (z - cz.z) < (cz.r + rockRadius) * (cz.r + rockRadius)
        )
      ) {
        continue;
      }
    }

    dummy.position.set(x, gy - 0.35 * sy, z);
    dummy.rotation.set(rand() * 0.25, rand() * Math.PI * 2, rand() * 0.25);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(rCount, dummy.matrix);
    colorTmp.setHSL(0.08, 0.06, (isNight ? 0.26 : 0.54) + rand() * 0.16);
    rockInst.setColorAt(rCount, colorTmp);
    rCount++;

    if (dist < barrierOffset + 36) {
      poleColliders.push({
        x,
        z,
        radius: Math.max(sx, sz) * 1.12,
        sampleIdx,
      });
    }

    if (isNearRoad && bCount < maxBushes - 2) {
      addBushCluster(x, gy, z, 2);
    }
  }

  // Additional roadside bush tufts along the grassy verge
  for (let tries = 0; tries < 500 && bCount < maxBushes; tries++) {
    const sample = samples[Math.floor(rand() * samples.length)];
    const side = rand() > 0.5 ? 1 : -1;
    const dist = barrierOffset + 2.5 + rand() * 28;
    const x = sample.pos.x + sample.right.x * side * dist;
    const z = sample.pos.z + sample.right.z * side * dist;
    if (!isClearOfTrack(x, z, barrierOffset + 2.1)) continue;
    if (isInsidePond(x, z)) continue;
    const gy = sampleMeshGroundY(x, z);
    if (isInsideSrisailamWaterOrDam(x, z, gy)) continue;
    addBushCluster(x, gy, z, 1);
  }

  rockInst.count = rCount;
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.castShadow = !lowPower;
  rockInst.computeBoundingSphere();

  bushInst.count = bCount;
  bushInst.instanceMatrix.needsUpdate = true;
  if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
  bushInst.computeBoundingSphere();

  group.add(rockInst, bushInst);
  disposables.push(rockGeo, rockMat, bushGeo, bushMat);

  // E. Fallen Timber Logs with Tan Cut Ends (aligned seamlessly to terrain slope so neither end ever hovers!)
  const logBarkGeo = new THREE.CylinderGeometry(0.42, 0.48, 3.6, 8);
  logBarkGeo.rotateZ(Math.PI / 2);
  logBarkGeo.translate(0, 0.42, 0);
  const logBarkMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x452714 : 0x8a4d22,
    roughness: 0.92,
    flatShading: true,
  });

  const logCapGeo = new THREE.CylinderGeometry(0.36, 0.36, 3.66, 8);
  logCapGeo.rotateZ(Math.PI / 2);
  logCapGeo.translate(0, 0.42, 0);
  const logCapMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x6a5036 : 0xdcb072,
    roughness: 0.85,
    flatShading: true,
  });

  const maxLogs = 52;
  const logBarkInst = new THREE.InstancedMesh(logBarkGeo, logBarkMat, maxLogs);
  const logCapInst = new THREE.InstancedMesh(logCapGeo, logCapMat, maxLogs);
  let lCount = 0;
  for (let tries = 0; tries < 360 && lCount < maxLogs; tries++) {
    const sampleIdx = Math.floor(rand() * samples.length);
    const sample = samples[sampleIdx];
    const side = rand() > 0.5 ? 1 : -1;
    const dist = barrierOffset + (isHill ? 7.5 : 5.5) + rand() * 24;
    const x = sample.pos.x + sample.right.x * side * dist;
    const z = sample.pos.z + sample.right.z * side * dist;
    if (!isClearOfTrack(x, z, barrierOffset + (isHill ? 6.5 : 4.5))) continue;
    if (isInsidePond(x, z)) continue;
    if (isHill) {
      if (isInsideSrisailamWaterOrDam(x, z, sampleMeshGroundY(x, z))) continue;
      if (shiradiClearZones.some((cz) => (x - cz.x) * (x - cz.x) + (z - cz.z) * (z - cz.z) < cz.r * cz.r)) continue;
    }
    const s = 0.8 + rand() * 0.55;
    const logYaw = rand() * Math.PI * 2;
    const cosY = Math.cos(logYaw);
    const sinY = Math.sin(logYaw);
    const halfLen = 1.65 * s;
    const yC = sampleMeshGroundY(x, z);
    const yL = sampleMeshGroundY(x - cosY * halfLen, z + sinY * halfLen);
    const yR = sampleMeshGroundY(x + cosY * halfLen, z - sinY * halfLen);
    const baseY = Math.min(yC, (yL + yR) * 0.5) - 0.14 * s;
    const slopeRoll = Math.atan2(yR - yL, halfLen * 2);
    dummy.position.set(x, baseY, z);
    dummy.rotation.set(0, logYaw, THREE.MathUtils.clamp(slopeRoll, -0.35, 0.35), 'YXZ');
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    logBarkInst.setMatrixAt(lCount, dummy.matrix);
    logCapInst.setMatrixAt(lCount, dummy.matrix);
    boxColliders.push({
      x,
      z,
      halfW: 1.85 * s,
      halfD: 0.48 * s,
      cosYaw: cosY,
      sinYaw: sinY,
      sampleIdx,
    });
    lCount++;
  }
  logBarkInst.count = lCount;
  logCapInst.count = lCount;
  logBarkInst.instanceMatrix.needsUpdate = true;
  logCapInst.instanceMatrix.needsUpdate = true;
  logBarkInst.castShadow = !lowPower;
  logBarkInst.computeBoundingSphere();
  logCapInst.computeBoundingSphere();
  group.add(logBarkInst, logCapInst);
  disposables.push(logBarkGeo, logBarkMat, logCapGeo, logCapMat);
  } else {
    disposables.push(trunkGeo, trunkMat, tier1Geo, tier1Mat, tier2Geo, tier2Mat, tier3Geo, tier3Mat);
  }

  // =========================================================================
  // 11. DISTANT SNOW-CAPPED ALPINE MOUNTAIN RANGE + FLUFFY LOW-POLY CLOUDS
  // =========================================================================
  if (!isCity) {
  const mtBodyGeo = new THREE.ConeGeometry(1, 1, 6);
  mtBodyGeo.translate(0, 0.5, 0);
  const mtBodyMat = new THREE.MeshStandardMaterial({
    color: isHill
      ? isNight
        ? 0x10281c
        : isEvening
        ? 0x2c4a34
        : 0x265434
      : isNight
      ? 0x1e2c45
      : isEvening
      ? 0x7b6c88
      : 0x7aa0c6,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
  });

  const mtSnowGeo = new THREE.ConeGeometry(0.42, 0.42, 6);
  mtSnowGeo.translate(0, 0.8, 0);
  const mtSnowMat = new THREE.MeshStandardMaterial({
    color: isHill
      ? isNight
        ? 0x193824
        : isEvening
        ? 0x3b633c
        : 0x3a7342
      : isNight
      ? 0x8da4c8
      : isEvening
      ? 0xffdfc4
      : 0xf4f9ff,
    roughness: isHill ? 0.92 : 0.72,
    metalness: 0.02,
    flatShading: true,
  });

  const peakCount = isHill ? 38 : 30;
  const mtBodyInst = new THREE.InstancedMesh(mtBodyGeo, mtBodyMat, peakCount);
  const mtSnowInst = new THREE.InstancedMesh(mtSnowGeo, mtSnowMat, peakCount);
  for (let i = 0; i < peakCount; i++) {
    const angle = (i / peakCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    const radius = isHill ? 540 + rand() * 200 : 520 + rand() * 190;
    const mx = centerX + Math.cos(angle) * radius;
    const mz = centerZ + Math.sin(angle) * radius;
    const mWidth = isHill ? 125 + rand() * 100 : 95 + rand() * 85;
    const mHeight = isHill ? 125 + rand() * 135 : 95 + rand() * 115;

    const mtBaseY = Math.min(-18, sampleMeshGroundY(mx, mz) - 12);
    dummy.position.set(mx, mtBaseY, mz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(mWidth, mHeight, mWidth * (0.85 + rand() * 0.3));
    dummy.updateMatrix();
    mtBodyInst.setMatrixAt(i, dummy.matrix);
    mtSnowInst.setMatrixAt(i, dummy.matrix);
  }
  mtBodyInst.instanceMatrix.needsUpdate = true;
  mtSnowInst.instanceMatrix.needsUpdate = true;
  mtBodyInst.computeBoundingSphere();
  mtSnowInst.computeBoundingSphere();
  group.add(mtBodyInst, mtSnowInst);
  disposables.push(mtBodyGeo, mtBodyMat, mtSnowGeo, mtSnowMat);
  }

  // Fluffy Stylized Low-Poly Sky Clouds
  const cloudPuffGeo = new THREE.DodecahedronGeometry(1, 1);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x243454 : isEvening ? 0xffcaa2 : 0xffffff,
    roughness: 0.95,
    metalness: 0.0,
    flatShading: true,
    fog: false,
  });
  const cloudGroups = 24;
  const puffsPerCloud = 3;
  const cloudInst = new THREE.InstancedMesh(cloudPuffGeo, cloudMat, cloudGroups * puffsPerCloud);
  let cIdx = 0;
  for (let c = 0; c < cloudGroups; c++) {
    const ang = (c / cloudGroups) * Math.PI * 2 + rand() * 0.25;
    const rad = 220 + rand() * 440;
    const cx = centerX + Math.cos(ang) * rad;
    const cz = centerZ + Math.sin(ang) * rad;
    const cy = 120 + rand() * 55;
    const baseScale = 14 + rand() * 14;

    const offsets = [
      { ox: 0, oy: 0, oz: 0, sx: 1.5, sy: 0.62, sz: 1.0 },
      { ox: -baseScale * 0.95, oy: -baseScale * 0.14, oz: baseScale * 0.18, sx: 1.05, sy: 0.48, sz: 0.85 },
      { ox: baseScale * 1.0, oy: -baseScale * 0.12, oz: -baseScale * 0.16, sx: 1.1, sy: 0.50, sz: 0.88 },
    ];
    for (const off of offsets) {
      dummy.position.set(cx + off.ox, cy + off.oy, cz + off.oz);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(baseScale * off.sx, baseScale * off.sy, baseScale * off.sz);
      dummy.updateMatrix();
      cloudInst.setMatrixAt(cIdx++, dummy.matrix);
    }
  }
  cloudInst.instanceMatrix.needsUpdate = true;
  cloudInst.computeBoundingSphere();
  group.add(cloudInst);
  disposables.push(cloudPuffGeo, cloudMat);

  // 12. High-Visibility Motorsport Corner Diversion Chevron Boards (<<< / >>>) & Overhead Drift Zone Arches
  const chevVariant = isOffroad ? 'area83' : 'default';
  const chevLeftTex = createCornerChevronTexture(maxAniso, -1, chevVariant);
  const chevRightTex = createCornerChevronTexture(maxAniso, 1, chevVariant);
  // Deeply anchored post extending 1.6m below track datum so chevrons never float above embankments
  const chevPostGeo = new THREE.BoxGeometry(0.18, 3.9, 0.18);
  const chevBoardGeo = new THREE.BoxGeometry(3.2, 1.55, 0.22);
  const chevPostMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.65 });
  const chevLeftMat = new THREE.MeshStandardMaterial({
    map: chevLeftTex,
    roughness: 0.35,
    emissive: 0x3b2c04,
    emissiveIntensity: isNight ? 1.55 : 0.48,
  });
  const chevRightMat = new THREE.MeshStandardMaterial({
    map: chevRightTex,
    roughness: 0.35,
    emissive: 0x3b2c04,
    emissiveIntensity: isNight ? 1.55 : 0.48,
  });

  const leftTurnMats: THREE.Matrix4[] = [];
  const rightTurnMats: THREE.Matrix4[] = [];
  const postTurnMats: THREE.Matrix4[] = [];
  const chevMeta: Array<{
    x: number;
    y: number;
    z: number;
    sampleIdx: number;
    turnDir: -1 | 1;
    boardIdx: number;
    postIdx: number;
  }> = [];

  for (let i = 10; i < samples.length - 8; i += 6) {
    if (samples[i].curvature < 0.105) continue;
    // Skip placing chevron boards directly inside flared diversion aprons
    const insideDiv = diversions.some((d) => i >= d.startIdx - 6 && i <= d.endIdx + 6);
    if (insideDiv) continue;

    const s = samples[i];
    const next = samples[(i + 6) % samples.length];
    const crossY = s.tangent.x * next.tangent.z - s.tangent.z * next.tangent.x;
    // crossY > 0 means track curves left -> outside wall is on the RIGHT (+1) and arrows point LEFT (-1)
    const turnDir: -1 | 1 = crossY > 0 ? -1 : 1;
    const outsideSide = -turnDir;
    const chevLat = barrierOffset + 0.95;
    const px = s.pos.x + s.right.x * outsideSide * chevLat;
    const pz = s.pos.z + s.right.z * outsideSide * chevLat;
    const chevBaseY = sampleRoadsideGroundY(px, pz, s.pos.y, chevLat);
    // Angle the chevron board slightly inward toward oncoming drivers so arrows read crisply from afar
    const boardYaw = Math.atan2(s.tangent.x, s.tangent.z) + outsideSide * 0.42;

    dummy.position.set(px, s.pos.y + 1.95, pz);
    dummy.rotation.set(0, boardYaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    let boardIdx = 0;
    if (turnDir < 0) {
      boardIdx = leftTurnMats.length;
      leftTurnMats.push(dummy.matrix.clone());
    } else {
      boardIdx = rightTurnMats.length;
      rightTurnMats.push(dummy.matrix.clone());
    }

    const postIdx = postTurnMats.length;
    dummy.position.set(px, s.pos.y + 0.35, pz);
    dummy.updateMatrix();
    postTurnMats.push(dummy.matrix.clone());
    chevMeta.push({ x: px, y: chevBaseY, z: pz, sampleIdx: i, turnDir, boardIdx, postIdx });
  }

  let leftBoardInst: THREE.InstancedMesh | null = null;
  let rightBoardInst: THREE.InstancedMesh | null = null;
  let chevPostInst: THREE.InstancedMesh | null = null;
  if (leftTurnMats.length > 0) {
    leftBoardInst = new THREE.InstancedMesh(chevBoardGeo, chevLeftMat, leftTurnMats.length);
    leftTurnMats.forEach((m, idx) => leftBoardInst!.setMatrixAt(idx, m));
    leftBoardInst.instanceMatrix.needsUpdate = true;
    leftBoardInst.computeBoundingSphere();
    group.add(leftBoardInst);
  }
  if (rightTurnMats.length > 0) {
    rightBoardInst = new THREE.InstancedMesh(chevBoardGeo, chevRightMat, rightTurnMats.length);
    rightTurnMats.forEach((m, idx) => rightBoardInst!.setMatrixAt(idx, m));
    rightBoardInst.instanceMatrix.needsUpdate = true;
    rightBoardInst.computeBoundingSphere();
    group.add(rightBoardInst);
  }
  if (postTurnMats.length > 0) {
    chevPostInst = new THREE.InstancedMesh(chevPostGeo, chevPostMat, postTurnMats.length);
    postTurnMats.forEach((m, idx) => chevPostInst!.setMatrixAt(idx, m));
    chevPostInst.instanceMatrix.needsUpdate = true;
    chevPostInst.computeBoundingSphere();
    group.add(chevPostInst);
  }
  if (chevPostInst) {
    for (const cm of chevMeta) {
      const boardMesh = cm.turnDir < 0 ? leftBoardInst : rightBoardInst;
      const boardMats = cm.turnDir < 0 ? leftTurnMats : rightTurnMats;
      const parts: Array<{ mesh: THREE.InstancedMesh; instanceId: number; worldMatrix: THREE.Matrix4 }> = [
        { mesh: chevPostInst, instanceId: cm.postIdx, worldMatrix: postTurnMats[cm.postIdx] },
      ];
      if (boardMesh) {
        parts.push({ mesh: boardMesh, instanceId: cm.boardIdx, worldMatrix: boardMats[cm.boardIdx] });
      }
      const breakableId = registerBreakable('sign', cm.x, cm.y, cm.z, cm.y + 0.08, parts);
      poleColliders.push({
        x: cm.x,
        z: cm.z,
        radius: 0.3,
        sampleIdx: cm.sampleIdx,
        breakableId,
      });
    }
  }

  // Overhead Motorsport Sector / Drift Zone Gantries around circuit tracks (skipped on Indian Bazaar City Street!)
  const driftArchTex = createJumpArchTexture(maxAniso, 'DRIFT ZONE');
  const driftArchMat = new THREE.MeshStandardMaterial({
    map: driftArchTex,
    roughness: 0.34,
    emissive: 0x2a1f05,
    emissiveIntensity: isNight ? 1.15 : 0.35,
  });
  const sectorPostGeo = new THREE.BoxGeometry(0.75, 10.4, 0.85);
  const sectorBeamGeo = new THREE.BoxGeometry(roadWidth + 4.8, 1.65, 0.85);
  const sectorIndices = isCity ? [] : [195, 395];
  for (const si of sectorIndices) {
    const insideDiv = diversions.some((d) => si >= d.startIdx - 10 && si <= d.endIdx + 10);
    if (insideDiv) continue;
    const s = samples[si % samples.length];
    const sg = new THREE.Group();
    sg.position.copy(s.pos);
    sg.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(sectorPostGeo, signPostMat);
      p.position.set(side * (halfRoad + 2.2), 2.8, 0);
      sg.add(p);
      poleColliders.push({
        x: s.pos.x + s.right.x * side * (halfRoad + 2.2),
        z: s.pos.z + s.right.z * side * (halfRoad + 2.2),
        radius: 0.56,
        sampleIdx: si % samples.length,
      });
    }
    const beam = new THREE.Mesh(sectorBeamGeo, [
      signPostMat,
      signPostMat,
      signPostMat,
      signPostMat,
      driftArchMat,
      driftArchMat,
    ]);
    beam.position.set(0, 7.6, 0);
    sg.add(beam);
    group.add(sg);
  }

  // =========================================================================
  // 12. DECORATIVE MULTI-PART STREET BENCHES & COLORFUL TERRACOTTA FLOWER POTS
  //     Fills empty sidewalks, piazzas, promenades & roadside verges on ALL tracks
  //     (Every bench & flower pot is a speed-based movable knock-down object!)
  // =========================================================================
  // A. 4-Part Cast-Iron & Cedar Wood Park/Street Bench (2.1m wide, anchored legs extend 0.16m below datum for sloped verges!)
  const benchLegGeo = new THREE.BoxGeometry(0.12, 0.90, 0.62);
  benchLegGeo.translate(0, 0.29, 0);
  const benchSeatGeo = new THREE.BoxGeometry(2.05, 0.09, 0.56);
  benchSeatGeo.translate(0, 0.46, 0.04);
  const benchBackGeo = new THREE.BoxGeometry(2.05, 0.42, 0.08);
  benchBackGeo.rotateX(-0.18);
  benchBackGeo.translate(0, 0.80, -0.24);
  const benchBraceGeo = new THREE.BoxGeometry(1.96, 0.08, 0.08);
  benchBraceGeo.translate(0, 0.24, 0);

  const benchIronMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x1e242d : 0x26313d,
    roughness: 0.42,
    metalness: 0.68,
  });
  const benchWoodMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x5c371d : 0xa15c2c,
    roughness: 0.78,
    metalness: 0.04,
  });

  // B. 4-Part Sculpted Lathe Terracotta Flower Pot + Potting Soil + Foliage + Vibrant Blooms
  const urnProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.27, 0.0),
    new THREE.Vector2(0.32, 0.14),
    new THREE.Vector2(0.41, 0.44),
    new THREE.Vector2(0.46, 0.58),
    new THREE.Vector2(0.49, 0.66),
    new THREE.Vector2(0.43, 0.69),
    new THREE.Vector2(0.38, 0.64),
  ];
  const decoPotGeo = new THREE.LatheGeometry(urnProfile, 10);
  const decoPotMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.74,
    metalness: 0.05,
  });

  const decoSoilGeo = new THREE.CylinderGeometry(0.39, 0.36, 0.08, 8);
  decoSoilGeo.translate(0, 0.62, 0);
  const decoSoilMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x241710 : 0x422a1b,
    roughness: 0.96,
    metalness: 0.0,
  });

  const decoLeafGeo = new THREE.DodecahedronGeometry(0.44, 0);
  decoLeafGeo.scale(1.15, 0.78, 1.15);
  decoLeafGeo.translate(0, 0.88, 0);
  const decoLeafMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x1d4d24 : 0x338a36,
    roughness: 0.82,
    metalness: 0.02,
    flatShading: true,
  });

  const decoBloomGeo = new THREE.DodecahedronGeometry(0.22, 0);
  decoBloomGeo.translate(0, 1.12, 0);
  const decoBloomMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.58,
    metalness: 0.02,
    emissive: isNight ? 0x1e1418 : 0x000000,
    emissiveIntensity: isNight ? 0.35 : 0,
    flatShading: true,
  });

  interface PlacedBench {
    x: number;
    y: number;
    z: number;
    groundY: number;
    yaw: number;
    sampleIdx: number;
  }
  interface PlacedFlowerPot {
    x: number;
    y: number;
    z: number;
    groundY: number;
    scale: number;
    potTint: number;
    bloomTint: number;
    sampleIdx: number;
  }

  const placedBenches: PlacedBench[] = [];
  const placedPots: PlacedFlowerPot[] = [];

  const potTints = isNight
    ? [0x7d3b24, 0x8f4c2f, 0x7a5738, 0x6b3a2c]
    : [0xc95d36, 0xd87444, 0xb84f2e, 0xc89a65, 0xb3643c];
  const bloomPalette = [
    0xef4444, // vibrant geranium red
    0xf59e0b, // sunny marigold gold
    0xec4899, // Mediterranean bougainvillea pink
    0xa855f7, // lavender violet
    0xf97316, // warm coral orange
    0xfef3c7, // cream jasmine white
  ];

  const pushDecorPot = (
    x: number,
    y: number,
    z: number,
    groundY: number,
    sampleIdx: number,
    scale = 1.0
  ) => {
    const idx = placedPots.length;
    placedPots.push({
      x,
      y,
      z,
      groundY,
      scale,
      potTint: potTints[idx % potTints.length],
      bloomTint: bloomPalette[idx % bloomPalette.length],
      sampleIdx,
    });
  };

  if (!isCity && !isOffroad && !isHill) {
    // Non-City Tracks (Racing, Stadium, Riverside, Go-Kart — skipped on Area 83 dirt & Shiradi Ghat forest!):
    // Decorate empty roadside verges, spectator promenades, overlooks & paddock borders with benches & flower pots!
    const step = isStadium || isGoKart ? 11 : 13;
    for (let i = 10; i < samples.length - 10; i += step) {
      const insideDiv = diversions.some((d) => i >= d.startIdx - 10 && i <= d.endIdx + 10);
      if (insideDiv) continue;
      const s = samples[i];
      const side = (Math.floor(i / step) % 2 === 0 ? -1 : 1) as -1 | 1;
      // Keep Riverside's right-hand water channel dry!
      if (isRiverside && side === 1) continue;

      const vergeDist =
        isStadium
          ? barrierOffset + 1.85
          : isOffroad || isRiverside
          ? halfRoad + kerbWidth + 3.2
          : barrierOffset + 2.6;
      const bx = s.pos.x + s.right.x * side * vergeDist;
      const bz = s.pos.z + s.right.z * side * vergeDist;
      if (!isClearOfTrack(bx, bz, halfRoad + kerbWidth + 1.4)) continue;
      if (isInsidePond(bx, bz)) continue;

      const roadYaw = Math.atan2(s.tangent.x, s.tangent.z);
      const faceYaw = side === -1 ? roadYaw + Math.PI * 0.5 : roadYaw - Math.PI * 0.5;
      const cosF = Math.cos(faceYaw);
      const sinF = Math.sin(faceYaw);
      const yCenter = sampleRoadsideGroundY(bx, bz, s.pos.y, vergeDist);
      const yLeftLeg = sampleRoadsideGroundY(bx - cosF * 0.88, bz + sinF * 0.88, s.pos.y, vergeDist);
      const yRightLeg = sampleRoadsideGroundY(bx + cosF * 0.88, bz - sinF * 0.88, s.pos.y, vergeDist);
      const gy = Math.min(yCenter, yLeftLeg, yRightLeg) - 0.02;
      placedBenches.push({
        x: bx,
        y: gy,
        z: bz,
        groundY: gy,
        yaw: faceYaw,
        sampleIdx: i,
      });

      // Flanking flower pots on both ends of each roadside bench!
      for (const endSign of [-1, 1]) {
        const px = bx + s.tangent.x * endSign * 1.52;
        const pz = bz + s.tangent.z * endSign * 1.52;
        if (!isClearOfTrack(px, pz, halfRoad + kerbWidth + 1.2)) continue;
        const pgy = sampleRoadsideGroundY(px, pz, s.pos.y, vergeDist) - 0.04;
        pushDecorPot(px, pgy, pz, pgy, i, 0.95 + ((i + (endSign > 0 ? 1 : 0)) % 3) * 0.1);
      }

      // Opposite roadside colorful flower pot cluster to balance the visual horizon!
      const oppSide = -side;
      if (!(isRiverside && oppSide === 1)) {
        const oppDist =
          isOffroad || isRiverside ? halfRoad + kerbWidth + 2.85 : barrierOffset + 2.35;
        const ox = s.pos.x + s.right.x * oppSide * oppDist;
        const oz = s.pos.z + s.right.z * oppSide * oppDist;
        if (isClearOfTrack(ox, oz, halfRoad + kerbWidth + 1.2) && !isInsidePond(ox, oz)) {
          const ogy = sampleRoadsideGroundY(ox, oz, s.pos.y, oppDist) - 0.04;
          pushDecorPot(ox, ogy, oz, ogy, i, 1.06);
        }
      }
    }
  }

  // Instantiate all 4-part benches as knock-downable BreakableProps!
  if (placedBenches.length > 0) {
    const bCount = placedBenches.length;
    const benchLegInst = new THREE.InstancedMesh(benchLegGeo, benchIronMat, bCount * 2);
    const benchSeatInst = new THREE.InstancedMesh(benchSeatGeo, benchWoodMat, bCount);
    const benchBackInst = new THREE.InstancedMesh(benchBackGeo, benchWoodMat, bCount);
    const benchBraceInst = new THREE.InstancedMesh(benchBraceGeo, benchIronMat, bCount);

    for (let bi = 0; bi < bCount; bi++) {
      const b = placedBenches[bi];
      const cosY = Math.cos(b.yaw);
      const sinY = Math.sin(b.yaw);

      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const baseMat = dummy.matrix.clone();
      benchSeatInst.setMatrixAt(bi, baseMat);
      benchBackInst.setMatrixAt(bi, baseMat);
      benchBraceInst.setMatrixAt(bi, baseMat);

      // Left & right cast-iron leg frames offset ±0.88m along bench local X
      const legMats: THREE.Matrix4[] = [];
      for (let li = 0; li < 2; li++) {
        const lx = li === 0 ? -0.88 : 0.88;
        dummy.position.set(b.x + cosY * lx, b.y, b.z - sinY * lx);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const lm = dummy.matrix.clone();
        benchLegInst.setMatrixAt(bi * 2 + li, lm);
        legMats.push(lm);
      }

      const breakableId = registerBreakable('bench', b.x, b.y, b.z, b.groundY, [
        { mesh: benchLegInst, instanceId: bi * 2, worldMatrix: legMats[0] },
        { mesh: benchLegInst, instanceId: bi * 2 + 1, worldMatrix: legMats[1] },
        { mesh: benchSeatInst, instanceId: bi, worldMatrix: baseMat },
        { mesh: benchBackInst, instanceId: bi, worldMatrix: baseMat },
        { mesh: benchBraceInst, instanceId: bi, worldMatrix: baseMat },
      ]);
      boxColliders.push({
        x: b.x,
        z: b.z,
        halfW: 1.04,
        halfD: 0.34,
        cosYaw: cosY,
        sinYaw: sinY,
        sampleIdx: b.sampleIdx,
        breakableId,
      });
    }

    for (const inst of [benchLegInst, benchSeatInst, benchBackInst, benchBraceInst]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = !lowPower;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  // Instantiate all 4-part terracotta flower pots with vibrant multi-color blossoms (movable!)
  if (placedPots.length > 0) {
    const pCount = placedPots.length;
    const potBodyInst = new THREE.InstancedMesh(decoPotGeo, decoPotMat, pCount);
    const potSoilInst = new THREE.InstancedMesh(decoSoilGeo, decoSoilMat, pCount);
    const potLeafInst = new THREE.InstancedMesh(decoLeafGeo, decoLeafMat, pCount);
    const potBloomInst = new THREE.InstancedMesh(decoBloomGeo, decoBloomMat, pCount * 3);

    const bloomOffsets: Array<[number, number, number]> = [
      [0.0, 0.04, 0.0],
      [0.21, -0.08, 0.14],
      [-0.20, -0.07, -0.15],
    ];

    for (let pi = 0; pi < pCount; pi++) {
      const p = placedPots[pi];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, (pi * 1.17) % (Math.PI * 2), 0);
      dummy.scale.set(p.scale, p.scale, p.scale);
      dummy.updateMatrix();
      const baseMat = dummy.matrix.clone();

      potBodyInst.setMatrixAt(pi, baseMat);
      potSoilInst.setMatrixAt(pi, baseMat);
      potLeafInst.setMatrixAt(pi, baseMat);

      colorTmp.setHex(p.potTint);
      potBodyInst.setColorAt(pi, colorTmp);

      const parts: Array<{ mesh: THREE.InstancedMesh; instanceId: number; worldMatrix: THREE.Matrix4 }> = [
        { mesh: potBodyInst, instanceId: pi, worldMatrix: baseMat },
        { mesh: potSoilInst, instanceId: pi, worldMatrix: baseMat },
        { mesh: potLeafInst, instanceId: pi, worldMatrix: baseMat },
      ];

      for (let k = 0; k < 3; k++) {
        const [ox, oy, oz] = bloomOffsets[k];
        dummy.position.set(p.x + ox * p.scale, p.y + oy * p.scale, p.z + oz * p.scale);
        dummy.rotation.set(0, pi * 0.7 + k * 2.1, 0);
        const bs = p.scale * (k === 0 ? 1.05 : 0.82);
        dummy.scale.set(bs, bs, bs);
        dummy.updateMatrix();
        const bm = dummy.matrix.clone();
        const bloomIdx = pi * 3 + k;
        potBloomInst.setMatrixAt(bloomIdx, bm);
        colorTmp.setHex(k === 0 ? p.bloomTint : bloomPalette[(pi + k * 2) % bloomPalette.length]);
        potBloomInst.setColorAt(bloomIdx, colorTmp);
        parts.push({ mesh: potBloomInst, instanceId: bloomIdx, worldMatrix: bm });
      }

      const breakableId = registerBreakable('pot', p.x, p.y, p.z, p.groundY, parts);
      poleColliders.push({
        x: p.x,
        z: p.z,
        radius: 0.42 * p.scale,
        sampleIdx: p.sampleIdx,
        breakableId,
      });
    }

    for (const inst of [potBodyInst, potSoilInst, potLeafInst, potBloomInst]) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  // =========================================================================
  // RAIN-ACTIVATED WATER POTHOLES & PUDDLES (Visible only during rain!)
  // =========================================================================
  const createPotholeTextures = () => {
    const rimCanvas = document.createElement('canvas');
    rimCanvas.width = 128;
    rimCanvas.height = 128;
    const rCtx = rimCanvas.getContext('2d');
    if (rCtx) {
      rCtx.clearRect(0, 0, 128, 128);
      rCtx.save();
      rCtx.translate(64, 64);
      rCtx.beginPath();
      const steps = 40;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const rad =
          50 +
          Math.sin(a * 3 + 0.4) * 5.2 +
          Math.cos(a * 5 - 0.8) * 3.6 +
          Math.sin(a * 7 + 1.1) * 1.9;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) rCtx.moveTo(px, py);
        else rCtx.lineTo(px, py);
      }
      rCtx.closePath();
      const rimGrad = rCtx.createRadialGradient(0, 0, 18, 0, 0, 58);
      if (isOffroad) {
        rimGrad.addColorStop(0, 'rgba(38, 22, 12, 0.92)');
        rimGrad.addColorStop(0.72, 'rgba(54, 33, 18, 0.84)');
        rimGrad.addColorStop(0.92, 'rgba(72, 46, 26, 0.45)');
        rimGrad.addColorStop(1, 'rgba(72, 46, 26, 0)');
      } else {
        rimGrad.addColorStop(0, 'rgba(15, 22, 32, 0.88)');
        rimGrad.addColorStop(0.72, 'rgba(22, 32, 44, 0.78)');
        rimGrad.addColorStop(0.92, 'rgba(34, 46, 62, 0.38)');
        rimGrad.addColorStop(1, 'rgba(34, 46, 62, 0)');
      }
      rCtx.fillStyle = rimGrad;
      rCtx.fill();
      rCtx.restore();
    }

    const waterCanvas = document.createElement('canvas');
    waterCanvas.width = 128;
    waterCanvas.height = 128;
    const wCtx = waterCanvas.getContext('2d');
    if (wCtx) {
      wCtx.clearRect(0, 0, 128, 128);
      wCtx.save();
      wCtx.translate(64, 64);
      wCtx.beginPath();
      const steps = 40;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const rad =
          44 +
          Math.sin(a * 3 + 0.4) * 4.5 +
          Math.cos(a * 5 - 0.8) * 3.1 +
          Math.sin(a * 7 + 1.1) * 1.5;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) wCtx.moveTo(px, py);
        else wCtx.lineTo(px, py);
      }
      wCtx.closePath();
      const wGrad = wCtx.createRadialGradient(-8, -10, 4, 0, 0, 52);
      if (isOffroad) {
        wGrad.addColorStop(0, 'rgba(148, 178, 198, 0.88)');
        wGrad.addColorStop(0.45, 'rgba(98, 126, 146, 0.84)');
        wGrad.addColorStop(0.82, 'rgba(66, 78, 86, 0.78)');
        wGrad.addColorStop(1, 'rgba(54, 62, 68, 0)');
      } else {
        wGrad.addColorStop(0, 'rgba(176, 212, 240, 0.88)');
        wGrad.addColorStop(0.45, 'rgba(116, 158, 194, 0.84)');
        wGrad.addColorStop(0.82, 'rgba(68, 98, 128, 0.78)');
        wGrad.addColorStop(1, 'rgba(50, 74, 98, 0)');
      }
      wCtx.fillStyle = wGrad;
      wCtx.fill();

      // Crisp concentric raindrop ripple rings inside the puddle
      wCtx.strokeStyle = 'rgba(226, 242, 255, 0.42)';
      wCtx.lineWidth = 1.4;
      const ripples = [
        { x: -12, y: -6, r: 9 },
        { x: -12, y: -6, r: 15 },
        { x: 14, y: 10, r: 7 },
        { x: 14, y: 10, r: 13 },
        { x: 4, y: -15, r: 6 },
      ];
      for (const rp of ripples) {
        wCtx.beginPath();
        wCtx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        wCtx.stroke();
      }
      wCtx.restore();
    }

    const rimTex = new THREE.CanvasTexture(rimCanvas);
    rimTex.colorSpace = THREE.SRGBColorSpace;
    const waterTex = new THREE.CanvasTexture(waterCanvas);
    waterTex.colorSpace = THREE.SRGBColorSpace;
    return { rimTex, waterTex };
  };

  const waterPotholes: TrackWaterPothole[] = [];
  const targetPotholeCount = isGoKart ? 12 : 16;
  const usableStart = 24;
  const usableEnd = samples.length - 44;
  const potholeSpacing = Math.max(18, Math.floor((usableEnd - usableStart) / targetPotholeCount));
  const latPattern = [-0.42, 0.36, -0.14, 0.48, -0.5, 0.18, -0.34, 0.44];

  for (let slot = 0; slot < targetPotholeCount; slot++) {
    let idx = usableStart + Math.floor((slot + 0.45) * potholeSpacing);
    if (idx >= usableEnd) break;

    // Shift slightly if landing on a sculpted ramp
    let onAnyRamp = ramps.some((r) => idx >= r.startIdx - 6 && idx <= r.endIdx + 6);
    if (onAnyRamp) {
      idx = Math.min(usableEnd - 4, idx + 14);
      onAnyRamp = ramps.some((r) => idx >= r.startIdx - 6 && idx <= r.endIdx + 6);
    }
    if (onAnyRamp) continue;

    const s = samples[idx];
    const cityTight = isCity ? getCityStreetTightness(idx, samples.length) : 0;
    const localHalfRoad = halfRoad - cityTight * 0.65;
    let latOffset = latPattern[slot % latPattern.length] * (localHalfRoad - 1.45);

    // If inside a split diversion, bias cleanly into an open lane away from the center island
    const div = diversions.find((d) => idx >= d.startIdx - 8 && idx <= d.endIdx + 8);
    if (div) {
      const side = slot % 2 === 0 ? -1 : 1;
      latOffset = div.centerOffset + side * (div.islandHalfWidth + 3.2);
    }

    const sizeScale = isGoKart ? 0.78 : isOffroad ? 1.12 : 1.0;
    const rx = (1.65 + ((slot * 37) % 10) * 0.095) * sizeScale;
    const rz = (2.45 + ((slot * 53) % 10) * 0.17) * sizeScale;
    const px = s.pos.x + s.right.x * latOffset;
    const pz = s.pos.z + s.right.z * latOffset;
    const roadYaw = Math.atan2(s.tangent.x, s.tangent.z);

    waterPotholes.push({
      x: px,
      y: s.pos.y + 0.098,
      z: pz,
      rx,
      rz,
      cosYaw: Math.cos(roadYaw),
      sinYaw: Math.sin(roadYaw),
      sampleIdx: idx,
    });
  }

  const { rimTex: potholeRimTex, waterTex: potholeWaterTex } = createPotholeTextures();
  const potholePlaneGeo = new THREE.PlaneGeometry(2, 2);
  potholePlaneGeo.rotateX(-Math.PI / 2);

  const potholeRimMat = new THREE.MeshStandardMaterial({
    map: potholeRimTex,
    transparent: true,
    opacity: 0,
    roughness: 0.78,
    metalness: 0.04,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const potholeWaterMat = new THREE.MeshStandardMaterial({
    map: potholeWaterTex,
    transparent: true,
    opacity: 0,
    roughness: 0.07,
    metalness: 0.34,
    envMapIntensity: 1.35,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  const potholeGroup = new THREE.Group();
  potholeGroup.name = 'RainWaterPotholes';
  potholeGroup.visible = false;

  if (waterPotholes.length > 0) {
    const potholeRimInst = new THREE.InstancedMesh(potholePlaneGeo, potholeRimMat, waterPotholes.length);
    const potholeWaterInst = new THREE.InstancedMesh(potholePlaneGeo, potholeWaterMat, waterPotholes.length);
    potholeRimInst.receiveShadow = true;
    potholeWaterInst.receiveShadow = true;

    const pDummy = new THREE.Object3D();
    for (let i = 0; i < waterPotholes.length; i++) {
      const p = waterPotholes[i];
      const prevS = samples[(p.sampleIdx - 2 + samples.length) % samples.length];
      const nextS = samples[(p.sampleIdx + 2) % samples.length];
      const spanXZ = Math.max(0.5, Math.hypot(nextS.pos.x - prevS.pos.x, nextS.pos.z - prevS.pos.z));
      const slopePitch = -Math.atan(THREE.MathUtils.clamp((nextS.pos.y - prevS.pos.y) / spanXZ, -0.35, 0.35));
      const yaw = Math.atan2(p.sinYaw, p.cosYaw);

      pDummy.rotation.order = 'YXZ';
      pDummy.position.set(p.x, p.y - 0.005, p.z);
      pDummy.rotation.set(slopePitch, yaw, 0);
      pDummy.scale.set(p.rx * 1.12, 1, p.rz * 1.12);
      pDummy.updateMatrix();
      potholeRimInst.setMatrixAt(i, pDummy.matrix);

      pDummy.position.set(p.x, p.y + 0.004, p.z);
      pDummy.scale.set(p.rx, 1, p.rz);
      pDummy.updateMatrix();
      potholeWaterInst.setMatrixAt(i, pDummy.matrix);
    }
    potholeRimInst.instanceMatrix.needsUpdate = true;
    potholeWaterInst.instanceMatrix.needsUpdate = true;
    potholeRimInst.computeBoundingSphere();
    potholeWaterInst.computeBoundingSphere();
    potholeGroup.add(potholeRimInst, potholeWaterInst);
  }
  group.add(potholeGroup);

  const setRainPuddlesWeight = (rainWeight: number) => {
    const w = THREE.MathUtils.clamp(rainWeight, 0, 1);
    potholeGroup.visible = w > 0.03;
    if (potholeGroup.visible) {
      potholeRimMat.opacity = w * (isOffroad ? 0.88 : 0.74);
      potholeWaterMat.opacity = w * 0.88;
    }
  };

  disposables.push(
    chevLeftTex,
    chevRightTex,
    chevPostGeo,
    chevBoardGeo,
    chevPostMat,
    chevLeftMat,
    chevRightMat,
    driftArchTex,
    driftArchMat,
    sectorPostGeo,
    sectorBeamGeo,
    benchLegGeo,
    benchSeatGeo,
    benchBackGeo,
    benchBraceGeo,
    benchIronMat,
    benchWoodMat,
    decoPotGeo,
    decoPotMat,
    decoSoilGeo,
    decoSoilMat,
    decoLeafGeo,
    decoLeafMat,
    decoBloomGeo,
    decoBloomMat,
    potholeRimTex,
    potholeWaterTex,
    potholePlaneGeo,
    potholeRimMat,
    potholeWaterMat
  );

  return {
    id: trackId,
    timeOfDay,
    group,
    curve,
    samples,
    ramps,
    diversions,
    waterPotholes,
    setRainPuddlesWeight,
    poleColliders,
    boxColliders,
    breakables,
    roadWidth,
    kerbWidth,
    barrierOffset,
    length,
    skyColor,
    fogColor,
    fogDensity,
    sunColor,
    sunIntensity,
    sunPos,
    hemiSky,
    hemiGround,
    hemiIntensity,
    minimapPoints,
    bounds,
    getGroundY: sampleMeshGroundY,
    roadMaterial: roadMat,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
