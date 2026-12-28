import type { BiomeId, CollectibleCoin, TrackChain, TrackData, TrackSegment, Vec2 } from './types';

class TrackBuilder {
  private chains: TrackChain[] = [];
  private current: Vec2[] = [];
  private currentIsLoop = false;
  private coins: Vec2[] = [];
  private nextChainId = 1;
  private x = 0;
  private y = 420;

  constructor(startX = 0, startY = 420) {
    this.x = startX;
    this.y = startY;
    this.current.push({ x: startX, y: startY });
  }

  private pushPoint(px: number, py: number) {
    const prev = this.current[this.current.length - 1];
    if (!prev || Math.hypot(px - prev.x, py - prev.y) >= 2.5) {
      this.current.push({ x: px, y: py });
    }
    this.x = px;
    this.y = py;
  }

  public finishChain() {
    if (this.current.length >= 2) {
      this.chains.push({
        id: this.nextChainId++,
        points: this.current,
        isLoop: this.currentIsLoop,
      });
    }
    this.current = [];
    this.currentIsLoop = false;
  }

  public jumpTo(nx: number, ny: number, isLoop = false) {
    this.finishChain();
    this.x = nx;
    this.y = ny;
    this.currentIsLoop = isLoop;
    this.current = [{ x: nx, y: ny }];
  }

  public flat(length: number, step = 28) {
    const n = Math.max(1, Math.round(length / step));
    const sx = this.x;
    const sy = this.y;
    for (let i = 1; i <= n; i++) {
      this.pushPoint(sx + (length * i) / n, sy);
    }
    return this;
  }

  public slope(dx: number, dy: number, steps = 22) {
    const sx = this.x;
    const sy = this.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = t * t * (3 - 2 * t);
      this.pushPoint(sx + dx * t, sy + dy * ease);
    }
    return this;
  }

  public hill(length: number, height: number, steps = 34) {
    const sx = this.x;
    const sy = this.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const bump = Math.sin(Math.PI * t);
      this.pushPoint(sx + length * t, sy - height * bump * bump);
    }
    return this;
  }

  public valley(length: number, depth: number, steps = 34) {
    const sx = this.x;
    const sy = this.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const dip = Math.sin(Math.PI * t);
      this.pushPoint(sx + length * t, sy + depth * dip * dip);
    }
    return this;
  }

  public gentleRamp(length: number, height: number, steps = 24) {
    // Smooth cosine-eased ramp so front wheel never slams into a steep corner
    const sx = this.x;
    const sy = this.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = Math.pow(t, 1.45);
      this.pushPoint(sx + length * t, sy - height * ease);
    }
    return this;
  }

  public wave(length: number, amplitude: number, cycles: number, stepsPerCycle = 28) {
    const sx = this.x;
    const sy = this.y;
    const total = Math.max(10, Math.round(cycles * stepsPerCycle));
    for (let i = 1; i <= total; i++) {
      const t = i / total;
      const waveVal = (1 - Math.cos(t * cycles * Math.PI * 2)) * 0.5;
      this.pushPoint(sx + length * t, sy - amplitude * waveVal);
    }
    return this;
  }

  public coinLine(count: number, length: number, heightAboveRoad = 44) {
    const sx = this.x - length;
    const sy = this.y - heightAboveRoad;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      this.coins.push({ x: sx + length * t, y: sy });
    }
    return this;
  }

  public coinArc(count: number, startX: number, startY: number, endX: number, endY: number, arcHeight: number) {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const cx = startX + (endX - startX) * t;
      const cy = startY + (endY - startY) * t - Math.sin(Math.PI * t) * arcHeight;
      this.coins.push({ x: cx, y: cy });
    }
    return this;
  }

  /**
   * Adds a smooth circular counter-clockwise stunt loop with generous radius
   * and clean entry/exit tangent so holding gas carries the bike smoothly around.
   */
  public fullLoop(radius: number, steps = 76) {
    const cx = this.x;
    const cy = this.y - radius;
    this.finishChain();

    const pts: Vec2[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const angle = Math.PI / 2 - t * Math.PI * 2;
      pts.push({
        x: cx + radius * Math.cos(angle),
        y: cy + radius * Math.sin(angle),
      });
    }
    this.chains.push({
      id: this.nextChainId++,
      points: pts,
      isLoop: true,
      closed: true,
    });

    const coinAngles = [Math.PI * 0.12, -Math.PI * 0.2, -Math.PI * 0.5, -Math.PI * 0.8, -Math.PI * 1.12];
    for (const a of coinAngles) {
      const cr = radius - 36;
      this.coins.push({
        x: cx + cr * Math.cos(a),
        y: cy + cr * Math.sin(a),
      });
    }

    this.x = cx;
    this.y = cy + radius;
    this.currentIsLoop = false;
    this.current = [{ x: this.x, y: this.y }];
    return this;
  }

  public getCursor(): Vec2 {
    return { x: this.x, y: this.y };
  }

  public build(config: {
    id: string;
    index: number;
    name: string;
    difficulty: TrackData['difficulty'];
    biome: BiomeId;
    description: string;
    parTimes: [number, number, number];
    spawnX?: number;
    spawnY?: number;
    finishOffset?: number;
  }): TrackData {
    this.finishChain();

    const segments: TrackSegment[] = [];
    let segId = 1;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const chain of this.chains) {
      for (let i = 0; i < chain.points.length - 1; i++) {
        const a = chain.points[i];
        const b = chain.points[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        if (length < 0.001) continue;
        const tx = dx / length;
        const ty = dy / length;
        // Normal points upward on left-to-right ground & inward on CCW loops
        const nx = ty;
        const ny = -tx;

        segments.push({
          id: segId++,
          chainId: chain.id,
          chainOrder: i,
          ax: a.x,
          ay: a.y,
          bx: b.x,
          by: b.y,
          tx,
          ty,
          nx,
          ny,
          length,
          isLoop: chain.isLoop,
        });

        minX = Math.min(minX, a.x, b.x);
        maxX = Math.max(maxX, a.x, b.x);
        minY = Math.min(minY, a.y, b.y);
        maxY = Math.max(maxY, a.y, b.y);
      }
    }

    const coins: CollectibleCoin[] = this.coins.map((c, idx) => ({
      id: idx + 1,
      x: c.x,
      y: c.y,
      collected: false,
    }));

    const finishX = this.x - (config.finishOffset ?? 180);
    const finishY = this.y;

    return {
      id: config.id,
      index: config.index,
      name: config.name,
      difficulty: config.difficulty,
      biome: config.biome,
      description: config.description,
      parTimes: config.parTimes,
      spawn: {
        x: config.spawnX ?? 110,
        y: config.spawnY ?? 392,
        angle: 0,
      },
      finish: { x: finishX, y: finishY },
      killY: maxY + 560,
      chains: this.chains,
      segments,
      coins,
      bounds: { minX, maxX, minY, maxY },
    };
  }
}

export function createTrackById(id: string): TrackData {
  switch (id) {
    case 'level-1':
      return buildLevel1();
    case 'level-2':
      return buildLevel2();
    case 'level-3':
      return buildLevel3();
    case 'level-4':
      return buildLevel4();
    case 'level-5':
      return buildLevel5();
    default:
      return buildLevel1();
  }
}

// Level 1: Easiest! Wide continuous road, zero gaps, gentle rolling bumps.
function buildLevel1(): TrackData {
  const b = new TrackBuilder(-140, 440);
  b.flat(480);
  b.coinLine(3, 240, 42);

  // Super smooth gentle dip & rise
  b.valley(480, 48);
  b.flat(220);

  // Easy rolling bump
  const h1 = b.getCursor();
  b.hill(520, 58);
  b.coinArc(3, h1.x + 150, h1.y - 68, h1.x + 370, h1.y - 68, 34);

  b.flat(260);
  b.slope(420, 45);
  b.flat(240);
  b.hill(460, 46);
  b.coinLine(3, 220, 42);
  b.flat(520);

  return b.build({
    id: 'level-1',
    index: 1,
    name: 'Level 1 · Sunny Trail',
    difficulty: 'Easy',
    biome: 'golden_canyon',
    description: 'Smooth continuous road with gentle hills. Great for your first ride.',
    parTimes: [12, 8.0, 5.2],
    spawnX: 90,
    spawnY: 396,
    finishOffset: 200,
  });
}

// Level 2: Slightly harder than Level 1. Taller smooth hills + one easy mini jump.
function buildLevel2(): TrackData {
  const b = new TrackBuilder(-140, 440);
  b.flat(420);
  b.slope(420, 65);
  b.flat(200);

  // Smooth tall hill
  const h1 = b.getCursor();
  b.hill(520, 92);
  b.coinArc(4, h1.x + 120, h1.y - 98, h1.x + 400, h1.y - 98, 42);

  b.flat(220);
  b.valley(460, 72);

  // Easy mini ramp with wide forgiving landing slightly below launch
  b.gentleRamp(280, 68);
  const g1 = b.getCursor();
  b.coinArc(3, g1.x + 20, g1.y - 44, g1.x + 150, g1.y - 26, 40);
  b.jumpTo(g1.x + 125, g1.y + 34);
  b.slope(340, 56);

  b.flat(240);
  b.wave(720, 64, 2);
  b.coinLine(3, 260, 44);
  b.flat(480);

  return b.build({
    id: 'level-2',
    index: 2,
    name: 'Level 2 · Canyon Hills',
    difficulty: 'Easy+',
    biome: 'golden_canyon',
    description: 'Taller rolling hills and one easy sunset hop.',
    parTimes: [15, 10.0, 6.8],
    spawnX: 90,
    spawnY: 396,
    finishOffset: 190,
  });
}

// Level 3: A bit harder. Bigger rhythm waves, faster drop, two forgiving jumps.
function buildLevel3(): TrackData {
  const b = new TrackBuilder(-140, 420);
  b.flat(380);
  b.slope(460, 110);
  b.valley(440, 82);

  // Jump 1 (gentle launch, broad landing)
  b.gentleRamp(260, 78);
  const g1 = b.getCursor();
  b.coinArc(4, g1.x + 25, g1.y - 48, g1.x + 185, g1.y - 20, 54);
  b.jumpTo(g1.x + 155, g1.y + 42);
  b.slope(320, 72);

  // Rhythm waves
  b.wave(820, 76, 2.5);
  b.flat(190);

  // Jump 2
  b.gentleRamp(270, 82);
  const g2 = b.getCursor();
  b.coinArc(3, g2.x + 30, g2.y - 46, g2.x + 180, g2.y - 16, 52);
  b.jumpTo(g2.x + 160, g2.y + 46);
  b.slope(340, 68);

  b.hill(480, 95);
  b.flat(500);

  return b.build({
    id: 'level-3',
    index: 3,
    name: 'Level 3 · Desert Wave',
    difficulty: 'Medium',
    biome: 'crimson_mesa',
    description: 'Faster canyon waves and two smooth desert jumps.',
    parTimes: [19, 13.5, 9.6],
    spawnX: 90,
    spawnY: 376,
    finishOffset: 190,
  });
}

// Level 4: Harder. Fast speed drop into a smooth full circular loop + rolling climb.
function buildLevel4(): TrackData {
  const b = new TrackBuilder(-140, 420);
  b.flat(360);
  // Generous smooth downhill builds plenty of speed for the loop
  b.slope(500, 145);
  b.flat(240);

  // Smooth full circular canyon loop
  b.fullLoop(175, 76);

  b.flat(260);
  b.hill(500, 96);
  b.valley(420, 75);

  // Clean canyon jump
  b.gentleRamp(270, 82);
  const g1 = b.getCursor();
  b.coinArc(4, g1.x + 25, g1.y - 48, g1.x + 205, g1.y - 16, 62);
  b.jumpTo(g1.x + 175, g1.y + 52);
  b.slope(360, 82);

  b.wave(680, 72, 2);
  b.flat(480);

  return b.build({
    id: 'level-4',
    index: 4,
    name: 'Level 4 · Sunset Loop',
    difficulty: 'Hard',
    biome: 'high_noon',
    description: 'Build speed on the drop and glide cleanly through a full loop.',
    parTimes: [18, 12.0, 8.4],
    spawnX: 90,
    spawnY: 376,
    finishOffset: 190,
  });
}

// Level 5: Hardest of the 5. Speed drop, loop, rollers, twin jumps & dusk finale!
function buildLevel5(): TrackData {
  const b = new TrackBuilder(-140, 400);
  b.flat(340);
  b.slope(520, 165);
  b.flat(220);

  // First full loop
  b.fullLoop(182, 78);

  b.flat(220);
  b.gentleRamp(280, 88);
  const g1 = b.getCursor();
  b.coinArc(4, g1.x + 25, g1.y - 50, g1.x + 220, g1.y - 14, 68);
  b.jumpTo(g1.x + 185, g1.y + 58);
  b.slope(380, 92);

  b.wave(780, 82, 2.5);
  b.flat(210);

  // Second thrilling loop after a fast run-in
  b.slope(380, 105);
  b.flat(180);
  b.fullLoop(170, 76);

  b.flat(220);
  b.gentleRamp(260, 82);
  const g2 = b.getCursor();
  b.coinArc(3, g2.x + 25, g2.y - 46, g2.x + 190, g2.y - 14, 58);
  b.jumpTo(g2.x + 170, g2.y + 54);
  b.slope(340, 74);

  b.hill(460, 90);
  b.flat(500);

  return b.build({
    id: 'level-5',
    index: 5,
    name: 'Level 5 · Ridge Finale',
    difficulty: 'Expert',
    biome: 'dusk_ridge',
    description: 'Twin loops, big rollers, and sky jumps to the dusk finish.',
    parTimes: [24, 17.0, 12.8],
    spawnX: 90,
    spawnY: 356,
    finishOffset: 190,
  });
}

export const TRACK_LIST: Array<{
  id: string;
  index: number;
  name: string;
  difficulty: TrackData['difficulty'];
  biome: BiomeId;
  description: string;
  parTimes: [number, number, number];
}> = [
  {
    id: 'level-1',
    index: 1,
    name: 'Level 1 · Sunny Trail',
    difficulty: 'Easy',
    biome: 'golden_canyon',
    description: 'Smooth continuous road with gentle hills. Great for your first ride.',
    parTimes: [12, 8.0, 5.2],
  },
  {
    id: 'level-2',
    index: 2,
    name: 'Level 2 · Canyon Hills',
    difficulty: 'Easy+',
    biome: 'golden_canyon',
    description: 'Taller rolling hills and one easy sunset hop.',
    parTimes: [15, 10.0, 6.8],
  },
  {
    id: 'level-3',
    index: 3,
    name: 'Level 3 · Desert Wave',
    difficulty: 'Medium',
    biome: 'crimson_mesa',
    description: 'Faster canyon waves and two smooth desert jumps.',
    parTimes: [19, 13.5, 9.6],
  },
  {
    id: 'level-4',
    index: 4,
    name: 'Level 4 · Sunset Loop',
    difficulty: 'Hard',
    biome: 'high_noon',
    description: 'Build speed on the drop and glide cleanly through a full loop.',
    parTimes: [18, 12.0, 8.4],
  },
  {
    id: 'level-5',
    index: 5,
    name: 'Level 5 · Ridge Finale',
    difficulty: 'Expert',
    biome: 'dusk_ridge',
    description: 'Twin loops, big rollers, and sky jumps to the dusk finish.',
    parTimes: [24, 17.0, 12.8],
  },
];
