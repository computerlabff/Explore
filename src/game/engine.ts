import { soundEngine } from './audio';
import { getBikeSkin, BIOMES } from './palettes';
import { createTrackById } from './tracks';
import type {
  BikeSkin,
  BiomePalette,
  GamePhase,
  HudSnapshot,
  InputState,
  TrackData,
  TrackSegment,
} from './types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  gravity: number;
}

interface TrailPoint {
  x: number;
  y: number;
  life: number;
}

interface MesaShape {
  x: number;
  width: number;
  height: number;
  topWidthRatio: number;
  skew: number;
  hasNotch?: boolean;
  notchSide?: 'left' | 'right';
  scrubCount: number;
}

const WHEEL_BASE = 54;
const HALF_WB = WHEEL_BASE / 2;
const WHEEL_RADIUS = 14.5;
const TRACK_RADIUS = 5.5;
const CONTACT_DIST = WHEEL_RADIUS + TRACK_RADIUS;
const GRAVITY = 880;
const SUBSTEPS = 8;
const FIXED_DT = 1 / 60;

export class ExplorarGameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onFinish?: (result: { time: number; flips: number; stars: number; coins: number }) => void;
  private onCrash?: () => void;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private hudTick = 0;
  private worldTime = 0;

  private width = 1280;
  private height = 720;
  private dpr = 1;

  private track: TrackData;
  private palette: BiomePalette;
  private skin: BikeSkin;
  private phase: GamePhase = 'MENU';
  private input: InputState = { gas: false, brake: false, tiltLeft: false, tiltRight: false };

  // Bike rigid-body state
  private x = 100;
  private y = 360;
  private vx = 0;
  private vy = 0;
  private angle = 0;
  private omega = 0;
  private wheelSpin = 0;
  private rearComp = 0;
  private frontComp = 0;
  private grounded = false;
  private rearGrounded = false;
  private frontGrounded = false;
  private groundNormalX = 0;
  private groundNormalY = -1;
  private activeLoopChainId: number | null = null;
  private loopMaxOrder = 0;
  private completedLoopIds = new Set<number>();

  // Airborne flip tracking
  private airborneTime = 0;
  private airAngleAccum = 0;
  private flips = 0;
  private coinsCollected = 0;
  private raceTime = 0;
  private raceStarted = false;
  private earnedStars = 0;
  private bestTime: number | null = null;
  private isNewBest = false;

  // Callout banner inside HUD
  private callout: string | null = null;
  private calloutTimer = 0;
  private calloutKey = 0;

  // Crash visual ragdoll helmet
  private helmetX = 0;
  private helmetY = 0;
  private helmetVx = 0;
  private helmetVy = 0;
  private helmetRot = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;

  // Camera
  private camX = 0;
  private camY = 0;
  private camZoom = 1;

  // Visual trails & particles
  private trail: TrailPoint[] = [];
  private particles: Particle[] = [];

  // Parallax Monument Valley mesas (seeded deterministically)
  private farMesas: MesaShape[] = [];
  private midMesas: MesaShape[] = [];
  private nearMesas: MesaShape[] = [];

  // Loop segment cache by chain
  private chainLengths = new Map<number, number>();
  private chainTypes = new Map<number, { isLoop: boolean; closed: boolean }>();

  // Autopilot timer for menu attract mode
  private demoTimer = 0;

  constructor(options: {
    canvas: HTMLCanvasElement;
    trackId: string;
    skinId: string;
    bestTime: number | null;
    onHudUpdate: (snapshot: HudSnapshot) => void;
    onFinish?: (result: { time: number; flips: number; stars: number; coins: number }) => void;
    onCrash?: () => void;
  }) {
    this.canvas = options.canvas;
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context');
    }
    this.ctx = context;
    this.onHudUpdate = options.onHudUpdate;
    this.onFinish = options.onFinish;
    this.onCrash = options.onCrash;
    this.bestTime = options.bestTime;

    this.skin = getBikeSkin(options.skinId);
    this.track = createTrackById(options.trackId);
    this.palette = BIOMES[this.track.biome];

    this.seedMesas();
    this.indexTrack();
    this.resetBikeState();
    this.handleResize();
    this.snapCamera();
  }

  private seedMesas(): void {
    const makeLayer = (count: number, span: number, minH: number, maxH: number, seedOffset: number): MesaShape[] => {
      const shapes: MesaShape[] = [];
      let s = seedOffset;
      const rand = () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
      };
      for (let i = 0; i < count; i++) {
        shapes.push({
          x: (i / count) * span + (rand() - 0.5) * 90,
          width: 110 + rand() * 210,
          height: minH + rand() * (maxH - minH),
          topWidthRatio: 0.25 + rand() * 0.42,
          skew: (rand() - 0.5) * 28,
          hasNotch: rand() > 0.52,
          notchSide: rand() > 0.5 ? 'left' : 'right',
          scrubCount: Math.floor(rand() * 4),
        });
      }
      return shapes;
    };

    this.farMesas = makeLayer(14, 2400, 120, 290, 41);
    this.midMesas = makeLayer(11, 2200, 100, 265, 137);
    this.nearMesas = makeLayer(9, 2100, 95, 295, 319);
  }

  private indexTrack(): void {
    this.chainLengths.clear();
    this.chainTypes.clear();
    for (const chain of this.track.chains) {
      this.chainTypes.set(chain.id, { isLoop: chain.isLoop, closed: Boolean(chain.closed) });
    }
    for (const seg of this.track.segments) {
      const cur = this.chainLengths.get(seg.chainId) || 0;
      this.chainLengths.set(seg.chainId, Math.max(cur, seg.chainOrder + 1));
    }
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const clampedDt = Math.min(0.05, Math.max(0, rawDt));

      this.worldTime += clampedDt;
      this.accumulator += clampedDt;

      while (this.accumulator >= FIXED_DT) {
        this.step(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }

      this.render();
      this.hudTick += clampedDt;
      if (this.hudTick >= 0.05) {
        this.hudTick = 0;
        this.emitHud();
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    soundEngine.updateEngine(0, false, false);
  }

  public handleResize(): void {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
    this.width = Math.max(320, rect.width);
    this.height = Math.max(240, rect.height);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    // Responsive camera framing so loops fit comfortably on both desktop & mobile
    const minDim = Math.min(this.width / 1080, this.height / 640);
    this.camZoom = Math.max(0.62, Math.min(1.12, minDim * 1.02));
  }

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    if (phase === 'PAUSED' || phase === 'MENU' || phase === 'CRASHED' || phase === 'FINISHED') {
      soundEngine.updateEngine(0, false, false);
    }
    this.emitHud();
  }

  public setInput(next: Partial<InputState>): void {
    Object.assign(this.input, next);
  }

  public setSkin(skinId: string): void {
    this.skin = getBikeSkin(skinId);
  }

  public loadTrack(trackId: string, bestTime: number | null, autoPlay = false): void {
    this.track = createTrackById(trackId);
    this.palette = BIOMES[this.track.biome];
    this.bestTime = bestTime;
    this.indexTrack();
    this.resetBikeState();
    this.snapCamera();
    if (autoPlay) {
      this.phase = 'PLAYING';
    }
    this.emitHud();
  }

  public restart(bestTime?: number | null): void {
    if (bestTime !== undefined) {
      this.bestTime = bestTime;
    }
    this.resetBikeState();
    this.phase = 'PLAYING';
    this.snapCamera();
    this.emitHud();
  }

  private resetBikeState(): void {
    this.x = this.track.spawn.x;
    this.y = this.track.spawn.y;
    this.vx = 0;
    this.vy = 0;
    this.angle = this.track.spawn.angle;
    this.omega = 0;
    this.wheelSpin = 0;
    this.rearComp = 0;
    this.frontComp = 0;
    this.grounded = false;
    this.rearGrounded = false;
    this.frontGrounded = false;
    this.groundNormalX = 0;
    this.groundNormalY = -1;
    this.activeLoopChainId = null;
    this.loopMaxOrder = 0;
    this.completedLoopIds.clear();

    this.airborneTime = 0;
    this.airAngleAccum = 0;
    this.flips = 0;
    this.coinsCollected = 0;
    this.raceTime = 0;
    this.raceStarted = false;
    this.earnedStars = 0;
    this.isNewBest = false;

    this.callout = null;
    this.calloutTimer = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.trail = [];
    this.particles = [];
    this.demoTimer = 0;

    for (const c of this.track.coins) {
      c.collected = false;
    }
  }

  private snapCamera(): void {
    this.camX = this.x + 150;
    this.camY = this.y - 45;
  }

  private showCallout(text: string): void {
    this.callout = text;
    this.calloutTimer = 1.35;
    this.calloutKey++;
    this.emitHud();
  }

  private spawnParticles(
    x: number,
    y: number,
    count: number,
    color: string,
    speedMin: number,
    speedMax: number,
    sizeMin: number,
    sizeMax: number,
    lifeMin: number,
    lifeMax: number,
    gravity = 360
  ): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const life = lifeMin + Math.random() * (lifeMax - lifeMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 45,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        life,
        maxLife: life,
        color,
        gravity,
      });
    }
  }

  private step(dt: number): void {
    if (this.phase === 'PAUSED') return;

    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) {
        this.callout = null;
      }
    }
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    // Update particles regardless of crash/finish for lively atmosphere
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    // Fade motion trail
    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].life -= dt;
      if (this.trail[i].life <= 0) this.trail.splice(i, 1);
    }

    if (this.phase === 'CRASHED') {
      // Animate popped helmet bouncing
      this.helmetVy += GRAVITY * 0.85 * dt;
      this.helmetX += this.helmetVx * dt;
      this.helmetY += this.helmetVy * dt;
      this.helmetRot += 5.5 * dt;
      this.updateCamera(dt);
      return;
    }

    if (this.phase === 'FINISHED') {
      // Gentle coast-down after finish arch
      this.vx *= 0.96;
      this.vy += GRAVITY * dt;
      this.solveTrackStep(dt, { gas: false, brake: true, tiltLeft: false, tiltRight: false }, true);
      this.updateCamera(dt);
      return;
    }

    let activeInput = this.input;
    const isMenuDemo = this.phase === 'MENU';

    if (isMenuDemo) {
      this.demoTimer += dt;
      // Autopilot cleanly cruises Broken Halo & loops over and over!
      activeInput = {
        gas: true,
        brake: false,
        tiltLeft: !this.grounded && this.angle > 0.25,
        tiltRight: !this.grounded && this.angle < -0.45,
      };
      if (this.x > this.track.finish.x - 40 || this.y > this.track.killY - 120 || this.demoTimer > 15) {
        this.resetBikeState();
        this.snapCamera();
      }
    } else if (this.phase === 'PLAYING') {
      if (!this.raceStarted && (activeInput.gas || activeInput.brake || activeInput.tiltLeft || activeInput.tiltRight)) {
        this.raceStarted = true;
      }
      if (this.raceStarted) {
        this.raceTime += dt;
      }
    }

    const wasGrounded = this.grounded;
    const preVy = this.vy;

    // Physics substeps for rock-solid zero-tunneling rail & loop collisions
    const subDt = dt / SUBSTEPS;
    this.rearGrounded = false;
    this.frontGrounded = false;
    this.rearComp *= 0.82;
    this.frontComp *= 0.82;

    for (let s = 0; s < SUBSTEPS; s++) {
      this.solveTrackStep(subDt, activeInput, isMenuDemo);
    }

    this.grounded = this.rearGrounded || this.frontGrounded;

    // Landing feel & dust
    if (!wasGrounded && this.grounded) {
      const impact = Math.abs(preVy) / 520;
      if (impact > 0.18 && !isMenuDemo) {
        soundEngine.playLand(impact);
      }
      if (impact > 0.25) {
        const cos = Math.cos(this.angle);
        const sin = Math.sin(this.angle);
        const rx = this.x - cos * HALF_WB;
        const ry = this.y - sin * HALF_WB + WHEEL_RADIUS;
        this.spawnParticles(rx, ry, Math.min(12, Math.floor(impact * 10)), '#F1C27D', 40, 150, 3, 6.5, 0.25, 0.55, 210);
      }
      if (this.airborneTime > 0.45 && Math.abs(this.airAngleAccum) >= Math.PI * 1.65) {
        // Landed cleanly from a flip -> reward tiny speed surge!
        const dirX = Math.cos(this.angle);
        const dirY = Math.sin(this.angle);
        this.vx += dirX * 95;
        this.vy += dirY * 95;
      }
      this.airborneTime = 0;
      this.airAngleAccum = 0;
    }

    if (!this.grounded) {
      this.airborneTime += dt;
      this.airAngleAccum += this.omega * dt;
      const absAir = Math.abs(this.airAngleAccum);
      if (absAir >= Math.PI * 1.82) {
        const isBackflip = this.airAngleAccum < 0;
        this.airAngleAccum -= Math.sign(this.airAngleAccum) * Math.PI * 2;
        this.flips++;
        if (!isMenuDemo) {
          soundEngine.playFlip();
          this.showCallout(isBackflip ? 'BACKFLIP!' : 'FRONTFLIP!');
          this.spawnParticles(this.x, this.y, 14, this.palette.accent, 60, 180, 3, 6, 0.35, 0.7, 140);
        }
      }
    }

    // Update wheel visual spin & exhaust puffs
    const forwardSpeed = this.vx * Math.cos(this.angle) + this.vy * Math.sin(this.angle);
    this.wheelSpin += (forwardSpeed / WHEEL_RADIUS) * dt;

    if (activeInput.gas && this.grounded && Math.random() < 0.42) {
      const cos = Math.cos(this.angle);
      const sin = Math.sin(this.angle);
      this.particles.push({
        x: this.x - cos * 34 + sin * 6,
        y: this.y - sin * 34 - cos * 6,
        vx: -cos * 55 + (Math.random() - 0.5) * 30,
        vy: -sin * 55 - 25 + (Math.random() - 0.5) * 20,
        size: 3 + Math.random() * 4,
        life: 0.28,
        maxLife: 0.28,
        color: 'rgba(255, 240, 210, 0.55)',
        gravity: -40,
      });
    }

    // Glowing curved speed ribbon trail (matches the screenshot!)
    const speed = Math.hypot(this.vx, this.vy);
    if (speed > 210 || !this.grounded) {
      this.trail.push({ x: this.x, y: this.y - 6, life: 0.46 });
      if (this.trail.length > 44) {
        this.trail.shift();
      }
    }

    // Engine synth
    soundEngine.updateEngine(speed / 650, activeInput.gas, this.phase === 'PLAYING');

    // Coin collection
    for (const c of this.track.coins) {
      if (c.collected) continue;
      if (Math.hypot(this.x - c.x, this.y - c.y) < 42) {
        c.collected = true;
        this.coinsCollected++;
        if (!isMenuDemo) {
          soundEngine.playCoin();
        }
        this.spawnParticles(c.x, c.y, 8, '#FFE169', 50, 140, 2.5, 5, 0.22, 0.45, 90);
      }
    }

    // Finish line check
    if (!isMenuDemo && this.x >= this.track.finish.x && Math.abs(this.y - this.track.finish.y) < 260) {
      this.triggerFinish();
    }

    // Fall out of canyon check
    if (!isMenuDemo && this.y > this.track.killY) {
      this.triggerCrash();
    }

    this.updateCamera(dt);
  }

  private solveTrackStep(dt: number, input: InputState, safeMode: boolean): void {
    // Apply gravity
    this.vy += GRAVITY * dt;

    // Gentle airborne tilt control for snappy flips
    const airTorque = !this.grounded ? 14.5 : 8.5;
    if (input.tiltLeft) {
      this.omega -= airTorque * dt;
    } else if (input.tiltRight) {
      this.omega += airTorque * dt;
    }

    // Mild angular damping
    this.omega *= Math.pow(this.grounded ? 0.08 : 0.45, dt);
    this.omega = Math.max(-10.5, Math.min(10.5, this.omega));

    // Integrate chassis
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.angle += this.omega * dt;

    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);

    // Wheel centers relative to bike center
    const rearOffsetX = -cos * HALF_WB;
    const rearOffsetY = -sin * HALF_WB;
    const frontOffsetX = cos * HALF_WB;
    const frontOffsetY = sin * HALF_WB;

    const rearHit = this.resolveWheel(this.x + rearOffsetX, this.y + rearOffsetY, rearOffsetX, rearOffsetY, true, input, dt);
    const frontHit = this.resolveWheel(this.x + frontOffsetX, this.y + frontOffsetY, frontOffsetX, frontOffsetY, false, input, dt);

    if (rearHit || frontHit) {
      const seg = rearHit || frontHit!;
      this.groundNormalX = seg.nx;
      this.groundNormalY = seg.ny;

      // Smoothly align chassis when BOTH wheels contact track
      if (rearHit && frontHit) {
        const targetAngle = Math.atan2(frontHit.ty, frontHit.tx);
        let diff = targetAngle - this.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.omega += diff * 28 * dt;
      }

      // Centripetal loop-de-loop grip so riding upside-down feels smooth and never stalls
      if (seg.isLoop || seg.ny < 0.35) {
        const speed = Math.hypot(this.vx, this.vy);
        if (speed > 140) {
          const grip = input.gas ? 760 : 380;
          this.vx -= seg.nx * grip * dt;
          this.vy -= seg.ny * grip * dt;
        }
        // Helpful speed assist inside loops while holding gas so players glide cleanly around
        if (input.gas && speed < 720 && seg.isLoop) {
          this.vx += seg.tx * 700 * dt;
          this.vy += seg.ty * 700 * dt;
        }
      }
    }

    // Forgiving head/helmet collision so gentle bump landings never kill your run unfairly
    if (!safeMode && this.phase === 'PLAYING') {
      const headX = this.x + sin * 39 - cos * 3;
      const headY = this.y - cos * 39 - sin * 3;
      const headSeg = this.findClosestSegment(headX, headY, 13, true);
      if (headSeg) {
        const relDot = (headX - headSeg.ax) * headSeg.nx + (headY - headSeg.ay) * headSeg.ny;
        const velInto = this.vx * headSeg.nx + this.vy * headSeg.ny;
        if (relDot < 10 && relDot > -9 && velInto < -185) {
          this.triggerCrash();
        }
      }
    }

    // Hard speed cap for clean camera feel
    const spd = Math.hypot(this.vx, this.vy);
    if (spd > 1080) {
      const k = 1080 / spd;
      this.vx *= k;
      this.vy *= k;
    }
  }

  private findClosestSegment(
    px: number,
    py: number,
    maxDist: number,
    forHead = false
  ): TrackSegment | null {
    let bestSeg: TrackSegment | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.track.segments.length; i++) {
      const seg = this.track.segments[i];

      // Skip already-completed full loops so bike exits cleanly to the straightaway
      if (seg.isLoop && this.completedLoopIds.has(seg.chainId)) {
        continue;
      }

      // If currently committed to a loop chain, ignore flat segments near its entry/exit overlap
      if (this.activeLoopChainId !== null) {
        const chainInfo = this.chainTypes.get(this.activeLoopChainId);
        const total = this.chainLengths.get(this.activeLoopChainId) || 1;
        if (seg.chainId === this.activeLoopChainId) {
          // Only allow nearby forward progress around the loop
          if (seg.chainOrder < this.loopMaxOrder - 14 && this.loopMaxOrder > 12) continue;
          if (seg.chainOrder > this.loopMaxOrder + 20) continue;
        } else if (chainInfo?.closed && this.loopMaxOrder < total * 0.84) {
          // Stay locked onto loop until past ~84% around
          continue;
        }
      }

      // Fast bounding box reject
      const minX = Math.min(seg.ax, seg.bx) - maxDist - 8;
      const maxX = Math.max(seg.ax, seg.bx) + maxDist + 8;
      if (px < minX || px > maxX) continue;
      const minY = Math.min(seg.ay, seg.by) - maxDist - 8;
      const maxY = Math.max(seg.ay, seg.by) + maxDist + 8;
      if (py < minY || py > maxY) continue;

      const dx = seg.bx - seg.ax;
      const dy = seg.by - seg.ay;
      const lenSq = seg.length * seg.length;
      if (lenSq < 0.0001) continue;
      const t = Math.max(0, Math.min(1, ((px - seg.ax) * dx + (py - seg.ay) * dy) / lenSq));
      const cx = seg.ax + t * dx;
      const cy = seg.ay + t * dy;

      const distX = px - cx;
      const distY = py - cy;
      const dist = Math.hypot(distX, distY);
      if (dist > maxDist) continue;

      // Signed distance to the rideable (normal) side
      const signed = distX * seg.nx + distY * seg.ny;
      if (signed < -16) continue; // Behind the track rail

      // Slight preference to stick to active loop chain
      let score = dist;
      if (!forHead && seg.isLoop && this.activeLoopChainId === seg.chainId) {
        score -= 4;
      } else if (!forHead && seg.isLoop && this.chainTypes.get(seg.chainId)?.closed && this.vx > 200 && seg.chainOrder < 14) {
        // Gently invite entering an upcoming closed loop when moving fast right
        score -= 3;
      }

      if (score < bestScore) {
        bestScore = score;
        bestSeg = seg;
      }
    }

    return bestSeg;
  }

  private resolveWheel(
    wx: number,
    wy: number,
    rx: number,
    ry: number,
    isRear: boolean,
    input: InputState,
    dt: number
  ): TrackSegment | null {
    const seg = this.findClosestSegment(wx, wy, CONTACT_DIST + 4);
    if (!seg) return null;

    const dx = seg.bx - seg.ax;
    const dy = seg.by - seg.ay;
    const t = Math.max(0, Math.min(1, ((wx - seg.ax) * dx + (wy - seg.ay) * dy) / (seg.length * seg.length)));
    const cx = seg.ax + t * dx;
    const cy = seg.ay + t * dy;

    const signedDist = (wx - cx) * seg.nx + (wy - cy) * seg.ny;
    const pen = CONTACT_DIST - signedDist;
    if (pen <= 0) return null;

    // Update loop state tracking
    if (seg.isLoop && this.chainTypes.get(seg.chainId)?.closed) {
      const total = this.chainLengths.get(seg.chainId) || 1;
      if (this.activeLoopChainId === seg.chainId) {
        if (seg.chainOrder > this.loopMaxOrder) {
          this.loopMaxOrder = seg.chainOrder;
        }
        if (this.loopMaxOrder >= total * 0.88) {
          this.completedLoopIds.add(seg.chainId);
          this.activeLoopChainId = null;
          this.loopMaxOrder = 0;
        }
      } else if (!this.completedLoopIds.has(seg.chainId) && seg.chainOrder < 18 && this.vx > 90) {
        this.activeLoopChainId = seg.chainId;
        this.loopMaxOrder = seg.chainOrder;
      }
    }

    if (isRear) {
      this.rearGrounded = true;
      this.rearComp = Math.min(9, Math.max(this.rearComp, pen * 0.9));
    } else {
      this.frontGrounded = true;
      this.frontComp = Math.min(9, Math.max(this.frontComp, pen * 0.9));
    }

    // Positional correction
    const corr = Math.min(pen, 14) * 0.65;
    this.x += seg.nx * corr;
    this.y += seg.ny * corr;

    // Velocity at wheel contact point
    const vwx = this.vx - this.omega * ry;
    const vwy = this.vy + this.omega * rx;
    const vn = vwx * seg.nx + vwy * seg.ny;

    // Normal impulse (soft, planted suspension so the bike never bounces backward on smooth curves)
    if (vn < 0) {
      const rCrossN = rx * seg.ny - ry * seg.nx;
      const effMass = 1 + (rCrossN * rCrossN) / 1080;
      const restitution = vn < -380 ? 0.08 : 0.0;
      const j = (-(1 + restitution) * vn) / effMass;
      this.vx += j * seg.nx;
      this.vy += j * seg.ny;
      this.omega += (rCrossN * j) / 1080;
    }

    // Tangential drive & friction (strong, smooth forward power on hills & loops)
    const vt = vwx * seg.tx + vwy * seg.ty;
    const accelForce = isRear ? 1220 : 560;
    if (input.gas) {
      if (vt < 830) {
        this.vx += seg.tx * accelForce * dt;
        this.vy += seg.ty * accelForce * dt;
      }
    } else if (input.brake) {
      if (vt > 20) {
        this.vx -= seg.tx * 780 * dt;
        this.vy -= seg.ty * 780 * dt;
      } else if (vt > -260 && isRear) {
        this.vx -= seg.tx * 460 * dt;
        this.vy -= seg.ty * 460 * dt;
      }
    } else {
      // Gentle rolling drag
      this.vx -= seg.tx * vt * 0.35 * dt;
      this.vy -= seg.ty * vt * 0.35 * dt;
    }

    return seg;
  }

  private triggerCrash(): void {
    if (this.phase === 'CRASHED' || this.phase === 'FINISHED') return;
    this.phase = 'CRASHED';
    soundEngine.playCrash();
    soundEngine.updateEngine(0, false, false);

    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);
    this.helmetX = this.x + sin * 36;
    this.helmetY = this.y - cos * 36;
    this.helmetVx = this.vx * 0.55 + (Math.random() - 0.5) * 140;
    this.helmetVy = -260;
    this.helmetRot = this.angle;

    this.shakeTimer = 0.35;
    this.shakeIntensity = 9;

    this.spawnParticles(this.x, this.y - 12, 22, '#F5C431', 70, 260, 2.5, 6, 0.3, 0.75, 420);
    this.spawnParticles(this.x, this.y - 6, 16, '#E8733A', 50, 190, 3, 7, 0.35, 0.85, 280);

    this.onCrash?.();
    this.emitHud();
  }

  private triggerFinish(): void {
    if (this.phase === 'FINISHED' || this.phase === 'CRASHED') return;
    this.phase = 'FINISHED';
    soundEngine.playFinish();
    soundEngine.updateEngine(0, false, false);

    const [oneStar, twoStar, threeStar] = this.track.parTimes;
    let stars = 1;
    if (this.raceTime <= threeStar) stars = 3;
    else if (this.raceTime <= twoStar) stars = 2;
    else if (this.raceTime <= oneStar) stars = 1;
    this.earnedStars = stars;

    this.isNewBest = this.bestTime === null || this.raceTime < this.bestTime;
    if (this.isNewBest) {
      this.bestTime = Number(this.raceTime.toFixed(2));
    }

    // Victory confetti bursts
    const confettiColors = ['#F5C431', '#DC3232', '#FFF8EC', '#38BDF8', '#FB923C'];
    for (let i = 0; i < 48; i++) {
      this.particles.push({
        x: this.track.finish.x,
        y: this.track.finish.y - 80,
        vx: (Math.random() - 0.5) * 440,
        vy: -160 - Math.random() * 290,
        size: 4 + Math.random() * 5,
        life: 1.4 + Math.random() * 0.9,
        maxLife: 2.3,
        color: confettiColors[i % confettiColors.length],
        gravity: 340,
      });
    }

    this.onFinish?.({
      time: Number(this.raceTime.toFixed(2)),
      flips: this.flips,
      stars: this.earnedStars,
      coins: this.coinsCollected,
    });
    this.emitHud();
  }

  private updateCamera(dt: number): void {
    const lookAheadX = Math.max(95, Math.min(250, this.vx * 0.28 + 110));
    const lookAheadY = Math.max(-90, Math.min(80, this.vy * 0.14 - 45));
    const targetX = this.x + lookAheadX;
    const targetY = this.y + lookAheadY;

    const smooth = 1 - Math.exp(-5.8 * dt);
    this.camX += (targetX - this.camX) * smooth;
    this.camY += (targetY - this.camY) * smooth;
  }

  private emitHud(): void {
    const totalDist = Math.max(1, this.track.finish.x - this.track.spawn.x);
    const progress = Math.max(0, Math.min(1, (this.x - this.track.spawn.x) / totalDist));
    this.onHudUpdate({
      phase: this.phase,
      time: this.raceTime,
      speedKmh: Math.round(Math.hypot(this.vx, this.vy) * 0.18),
      flips: this.flips,
      coinsCollected: this.coinsCollected,
      totalCoins: this.track.coins.length,
      progress,
      earnedStars: this.earnedStars,
      isNewBest: this.isNewBest,
      bestTime: this.bestTime,
      callout: this.calloutTimer > 0 ? this.callout : null,
      calloutKey: this.calloutKey,
    });
  }

  // ==================== RENDERING ====================

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Desert Canyon Sunset Sky
    this.renderSky(ctx);

    // 2. Parallax Monument Valley Mesas
    const horizonY = this.height * 0.72;
    this.renderMesaLayer(ctx, this.farMesas, 2400, 0.08, horizonY + 12, this.palette.farMesa, this.palette.farMesa, false);
    this.renderSunHaze(ctx, horizonY);
    this.renderMesaLayer(ctx, this.midMesas, 2200, 0.16, horizonY + 46, this.palette.midMesa, this.palette.midMesaShadow, false);
    this.renderMesaLayer(ctx, this.nearMesas, 2100, 0.28, horizonY + 95, this.palette.nearMesa, this.palette.nearMesaShadow, true);

    // Subtle ground fog band separating mesas from crisp stunt rails
    const mistGrad = ctx.createLinearGradient(0, horizonY - 40, 0, this.height);
    mistGrad.addColorStop(0, 'rgba(255, 245, 200, 0)');
    mistGrad.addColorStop(0.55, this.palette.haze);
    mistGrad.addColorStop(1, 'rgba(218, 152, 118, 0.25)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, horizonY - 40, this.width, this.height - horizonY + 40);

    // 3. World-space Camera Transform
    let sx = 0;
    let sy = 0;
    if (this.shakeTimer > 0) {
      const m = this.shakeIntensity * (this.shakeTimer / 0.35);
      sx = (Math.random() - 0.5) * 2 * m;
      sy = (Math.random() - 0.5) * 2 * m;
    }

    ctx.save();
    ctx.translate(this.width * 0.5 + sx, this.height * 0.54 + sy);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    // 4. Stunt Track Rails & Loops
    this.renderTrack(ctx);

    // 5. Finish Line Checkered Archway
    this.renderFinishGate(ctx);

    // 6. Collectible Coins/Stars
    this.renderCoins(ctx);

    // 7. Curved Translucent Speed Trail Ribbon
    this.renderTrail(ctx);

    // 8. Dirt Bike & Rider (or crashed helmet)
    this.renderBike(ctx);

    // 9. Dust, Spark, Exhaust & Confetti Particles
    this.renderParticles(ctx);

    ctx.restore();
    ctx.restore();
  }

  private renderSky(ctx: CanvasRenderingContext2D): void {
    const grad = ctx.createLinearGradient(0, 0, 0, this.height * 0.85);
    grad.addColorStop(0, this.palette.skyStops[0]);
    grad.addColorStop(0.38, this.palette.skyStops[1]);
    grad.addColorStop(0.74, this.palette.skyStops[2]);
    grad.addColorStop(1, this.palette.skyStops[3]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Soft glowing sun disc behind the canyon horizon
    const sunX = this.width * 0.36;
    const sunY = this.height * 0.64;
    const glow = ctx.createRadialGradient(sunX, sunY, 16, sunX, sunY, this.width * 0.34);
    glow.addColorStop(0, this.palette.sunColor);
    glow.addColorStop(0.3, this.palette.sunGlow);
    glow.addColorStop(1, 'rgba(255, 240, 170, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  private renderSunHaze(ctx: CanvasRenderingContext2D, horizonY: number): void {
    const grad = ctx.createLinearGradient(0, horizonY - 110, 0, horizonY + 80);
    grad.addColorStop(0, 'rgba(255, 250, 210, 0)');
    grad.addColorStop(0.55, this.palette.haze);
    grad.addColorStop(1, 'rgba(255, 250, 210, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, horizonY - 110, this.width, 190);
  }

  private renderMesaLayer(
    ctx: CanvasRenderingContext2D,
    shapes: MesaShape[],
    span: number,
    parallax: number,
    baseY: number,
    litColor: string,
    shadowColor: string,
    withScrub: boolean
  ): void {
    const scroll = this.camX * parallax;
    const startTile = Math.floor(scroll / span) - 1;
    const endTile = Math.ceil((scroll + this.width) / span) + 1;

    for (let tile = startTile; tile <= endTile; tile++) {
      const tileOffset = tile * span - scroll;
      for (const m of shapes) {
        const x = tileOffset + m.x;
        if (x + m.width < -120 || x - m.width > this.width + 120) continue;

        const w = m.width;
        const h = m.height;
        const topW = w * m.topWidthRatio;
        const topX = x + (w - topW) * 0.5 + m.skew;
        const topY = baseY - h;

        // Sunlit mesa silhouette
        ctx.beginPath();
        ctx.moveTo(x - 18, this.height + 20);
        ctx.lineTo(x + 12, baseY - h * 0.25);
        ctx.lineTo(topX - 8, baseY - h * 0.62);
        ctx.lineTo(topX, topY + 6);
        ctx.lineTo(topX + topW * 0.14, topY);
        ctx.lineTo(topX + topW * 0.9, topY + 4);
        if (m.hasNotch && m.notchSide === 'right') {
          ctx.lineTo(topX + topW + 8, baseY - h * 0.58);
          ctx.lineTo(x + w * 0.88, baseY - h * 0.42);
        } else {
          ctx.lineTo(topX + topW + 10, baseY - h * 0.52);
        }
        ctx.lineTo(x + w + 24, this.height + 20);
        ctx.closePath();
        ctx.fillStyle = litColor;
        ctx.fill();

        // Warm canyon right-side shadow facet
        ctx.beginPath();
        ctx.moveTo(topX + topW * 0.62, topY + 2);
        ctx.lineTo(topX + topW * 0.9, topY + 4);
        ctx.lineTo(topX + topW + 10, baseY - h * 0.52);
        ctx.lineTo(x + w + 24, this.height + 20);
        ctx.lineTo(x + w * 0.58, this.height + 20);
        ctx.lineTo(topX + topW * 0.52, baseY - h * 0.46);
        ctx.closePath();
        ctx.fillStyle = shadowColor;
        ctx.globalAlpha = 0.62;
        ctx.fill();
        ctx.globalAlpha = 1;

        // Desert scrub tufts near base (just like screenshot)
        if (withScrub && m.scrubCount > 0) {
          ctx.fillStyle = this.palette.scrub;
          for (let k = 0; k < m.scrubCount; k++) {
            const sx = x + w * (0.2 + k * 0.22);
            const sy = baseY - 26 + (k % 2) * 14;
            ctx.beginPath();
            ctx.ellipse(sx, sy, 12, 4.5, -0.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Solid desert floor strip
    ctx.fillStyle = litColor;
    ctx.fillRect(0, baseY + 6, this.width, this.height - baseY);
  }

  private renderTrack(ctx: CanvasRenderingContext2D): void {
    const viewHalfW = this.width / this.camZoom * 0.72;
    const minVisX = this.camX - viewHalfW;
    const maxVisX = this.camX + viewHalfW;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const chain of this.track.chains) {
      if (chain.points.length < 2) continue;

      // Quick chain horizontal visibility check
      let cMinX = Infinity;
      let cMaxX = -Infinity;
      for (const p of chain.points) {
        if (p.x < cMinX) cMinX = p.x;
        if (p.x > cMaxX) cMaxX = p.x;
      }
      if (cMaxX < minVisX || cMinX > maxVisX) continue;

      const tracePath = () => {
        ctx.beginPath();
        ctx.moveTo(chain.points[0].x, chain.points[0].y);
        for (let i = 1; i < chain.points.length; i++) {
          ctx.lineTo(chain.points[i].x, chain.points[i].y);
        }
      };

      // Subtle atmospheric soft shadow below rail
      ctx.save();
      ctx.translate(0, 6);
      tracePath();
      ctx.strokeStyle = 'rgba(65, 22, 18, 0.22)';
      ctx.lineWidth = 14;
      ctx.stroke();
      ctx.restore();

      // Layer 1: Dark espresso/maroon outer contour
      tracePath();
      ctx.strokeStyle = this.palette.railOuter;
      ctx.lineWidth = 13.5;
      ctx.stroke();

      // Layer 2: Rich crimson metallic core
      tracePath();
      ctx.strokeStyle = this.palette.railCore;
      ctx.lineWidth = 8.2;
      ctx.stroke();

      // Layer 3: Glossy coral specular highlight stripe along top center
      ctx.save();
      ctx.translate(0, -1.5);
      tracePath();
      ctx.strokeStyle = this.palette.railHighlight;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderFinishGate(ctx: CanvasRenderingContext2D): void {
    const fx = this.track.finish.x;
    const fy = this.track.finish.y;
    const gateH = 148;

    ctx.save();
    // Wooden/metal canyon posts
    ctx.strokeStyle = '#3C0E11';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fx, fy + 2);
    ctx.lineTo(fx, fy - gateH);
    ctx.stroke();

    ctx.strokeStyle = '#F5C431';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(fx, fy + 2);
    ctx.lineTo(fx, fy - gateH);
    ctx.stroke();

    // Fluttering checkered banner flag
    const wave = Math.sin(this.worldTime * 5) * 4;
    const bw = 72;
    const bh = 38;
    const topY = fy - gateH;

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#231410';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, topY);
    ctx.quadraticCurveTo(fx + bw * 0.5, topY + wave, fx + bw, topY - wave * 0.5);
    ctx.lineTo(fx + bw, topY + bh - wave * 0.5);
    ctx.quadraticCurveTo(fx + bw * 0.5, topY + bh + wave, fx, topY + bh);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Checkerboard squares
    const cols = 4;
    const rows = 2;
    ctx.fillStyle = '#231410';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if ((r + c) % 2 === 0) {
          const sx = fx + (c * bw) / cols;
          const sy = topY + (r * bh) / rows + Math.sin(this.worldTime * 5 + c * 0.6) * 2;
          ctx.fillRect(sx + 1, sy + 1, bw / cols - 2, bh / rows - 2);
        }
      }
    }

    // Gold finial orb
    ctx.fillStyle = '#F5C431';
    ctx.strokeStyle = '#3C0E11';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(fx, topY - 4, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private renderCoins(ctx: CanvasRenderingContext2D): void {
    const bob = Math.sin(this.worldTime * 4.5) * 4;
    for (const c of this.track.coins) {
      if (c.collected) continue;
      if (Math.abs(c.x - this.camX) > (this.width / this.camZoom) * 0.72) continue;

      const spinScale = 0.72 + Math.abs(Math.cos(this.worldTime * 3.4 + c.id * 0.5)) * 0.28;
      ctx.save();
      ctx.translate(c.x, c.y + bob);
      ctx.scale(spinScale, 1);

      // Soft warm glow
      ctx.fillStyle = 'rgba(255, 220, 90, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, 17, 0, Math.PI * 2);
      ctx.fill();

      // Coin disc
      ctx.fillStyle = '#F5C431';
      ctx.strokeStyle = '#7C3E0E';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner star highlight
      ctx.fillStyle = '#FFF7CC';
      ctx.beginPath();
      ctx.arc(-2.5, -2.5, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  private renderTrail(ctx: CanvasRenderingContext2D): void {
    if (this.trail.length < 3) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < this.trail.length; i++) {
      const p0 = this.trail[i - 1];
      const p1 = this.trail[i];
      const ratio = i / this.trail.length;
      const alpha = Math.max(0, p1.life / 0.46) * ratio * 0.58;
      ctx.strokeStyle = `rgba(255, 250, 232, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 4 + ratio * 18;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderBike(ctx: CanvasRenderingContext2D): void {
    const skin = this.skin;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);

    const rearY = 4 - this.rearComp;
    const frontY = 4 - this.frontComp;

    // 1. Wheels (spoked black dirt-bike tires)
    const drawWheel = (wx: number, wy: number) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(this.wheelSpin);

      // Outer rubber tire
      ctx.fillStyle = '#1D1A19';
      ctx.beginPath();
      ctx.arc(0, 0, WHEEL_RADIUS, 0, Math.PI * 2);
      ctx.fill();

      // Inner desert sky cutout rim
      ctx.fillStyle = 'rgba(255, 235, 190, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, WHEEL_RADIUS - 5.2, 0, Math.PI * 2);
      ctx.fill();

      // Crisp metal rim outline
      ctx.strokeStyle = '#332C2A';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, WHEEL_RADIUS - 4.8, 0, Math.PI * 2);
      ctx.stroke();

      // Spokes
      ctx.strokeStyle = '#2B2423';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(a) * (WHEEL_RADIUS - 5), -Math.sin(a) * (WHEEL_RADIUS - 5));
        ctx.lineTo(Math.cos(a) * (WHEEL_RADIUS - 5), Math.sin(a) * (WHEEL_RADIUS - 5));
        ctx.stroke();
      }

      // Axle hub
      ctx.fillStyle = '#E5E0DC';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    drawWheel(-HALF_WB, rearY);
    drawWheel(HALF_WB, frontY);

    // 2. Swingarm & telescopic forks
    ctx.strokeStyle = '#231816';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Rear swingarm
    ctx.beginPath();
    ctx.moveTo(-HALF_WB, rearY);
    ctx.lineTo(-4, -2);
    ctx.stroke();
    // Front fork
    ctx.beginPath();
    ctx.moveTo(HALF_WB, frontY);
    ctx.lineTo(13, -21);
    ctx.stroke();

    // Inner bright metallic fork highlight
    ctx.strokeStyle = '#D9D2CC';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(HALF_WB - 2, frontY - 3);
    ctx.lineTo(15, -18);
    ctx.stroke();

    // 3. Engine block & exhaust pipe
    ctx.fillStyle = '#3B3432';
    ctx.strokeStyle = '#1D1412';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-9, -9, 20, 13, 3);
    ctx.fill();
    ctx.stroke();

    // Exhaust muffler curving toward rear fender
    ctx.strokeStyle = '#2B2322';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-6, -3);
    ctx.lineTo(-28, -14);
    ctx.stroke();

    // 4. Sculpted Dirt Bike Body (Tank, Seat, High Rear & Front Fenders)
    ctx.fillStyle = skin.bikePrimary;
    ctx.strokeStyle = '#231410';
    ctx.lineWidth = 2.6;

    // Swept-up rear fender (iconic motocross silhouette!)
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.quadraticCurveTo(-24, -18, -36, -32);
    ctx.quadraticCurveTo(-24, -26, -15, -19);
    ctx.lineTo(-3, -12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Front fender
    ctx.beginPath();
    ctx.moveTo(11, -18);
    ctx.quadraticCurveTo(28, -17, 36, -7);
    ctx.quadraticCurveTo(24, -12, 13, -13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gas tank & fairing
    ctx.beginPath();
    ctx.moveTo(-8, -14);
    ctx.quadraticCurveTo(6, -24, 17, -19);
    ctx.lineTo(11, -4);
    ctx.lineTo(-7, -5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Shaded lower fairing accent
    ctx.fillStyle = skin.bikeShade;
    ctx.beginPath();
    ctx.moveTo(-4, -8);
    ctx.lineTo(12, -11);
    ctx.lineTo(9, -4);
    ctx.lineTo(-6, -5);
    ctx.closePath();
    ctx.fill();

    // Handlebars
    ctx.strokeStyle = '#231410';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(13, -21);
    ctx.lineTo(9, -26);
    ctx.lineTo(18, -24);
    ctx.stroke();

    // 5. Rider (hidden on crash since helmet pops off!)
    if (this.phase !== 'CRASHED') {
      const lean = this.input.tiltLeft ? -0.14 : this.input.tiltRight ? 0.16 : 0;
      ctx.save();
      ctx.rotate(lean);

      // Leg & boot resting on peg
      ctx.strokeStyle = '#231410';
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      ctx.moveTo(-10, -20);
      ctx.lineTo(0, -11);
      ctx.lineTo(-3, -1);
      ctx.stroke();
      ctx.strokeStyle = skin.riderShade;
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(-10, -20);
      ctx.lineTo(0, -11);
      ctx.lineTo(-3, -1);
      ctx.stroke();

      // Torso in blue racing jumpsuit leaning forward over tank
      ctx.strokeStyle = '#231410';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(-10, -21);
      ctx.lineTo(4, -31);
      ctx.stroke();
      ctx.strokeStyle = skin.riderSuit;
      ctx.lineWidth = 7.6;
      ctx.beginPath();
      ctx.moveTo(-10, -21);
      ctx.lineTo(4, -31);
      ctx.stroke();

      // Arm reaching to handlebars
      ctx.strokeStyle = '#231410';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(4, -30);
      ctx.lineTo(14, -24);
      ctx.stroke();
      ctx.strokeStyle = skin.riderSuit;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(4, -30);
      ctx.lineTo(14, -24);
      ctx.stroke();

      // Helmet (iconic yellow with red racing stripe & visor!)
      ctx.save();
      ctx.translate(14, -37);
      ctx.rotate(0.18);

      ctx.fillStyle = skin.helmet;
      ctx.strokeStyle = '#231410';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Helmet racing stripe
      ctx.fillStyle = skin.helmetStripe;
      ctx.beginPath();
      ctx.arc(0, 0, 9, -Math.PI * 0.72, -Math.PI * 0.12);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();

      // Helmet peak & glossy visor
      ctx.fillStyle = '#332C2A';
      ctx.beginPath();
      ctx.ellipse(5.5, 1, 4.5, 3, 0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFF9DC';
      ctx.beginPath();
      ctx.ellipse(4.8, -0.3, 2.2, 1.1, -0.2, 0, Math.PI * 2);
      ctx.fill();

      // Chin guard
      ctx.fillStyle = skin.helmet;
      ctx.strokeStyle = '#231410';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(3, 5);
      ctx.lineTo(11, 4);
      ctx.lineTo(8, 8);
      ctx.lineTo(1, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      ctx.restore();
    }

    ctx.restore();

    // Popped helmet when crashed
    if (this.phase === 'CRASHED') {
      ctx.save();
      ctx.translate(this.helmetX, this.helmetY);
      ctx.rotate(this.helmetRot);
      ctx.fillStyle = skin.helmet;
      ctx.strokeStyle = '#231410';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = skin.helmetStripe;
      ctx.beginPath();
      ctx.arc(0, 0, 9, -Math.PI * 0.7, -Math.PI * 0.15);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private renderParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
