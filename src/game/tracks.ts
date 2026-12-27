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

  public slope(dx: number, dy: number, steps = 20) {
    const sx = this.x;
    const sy = this.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = t * t * (3 - 2 * t);
      this.pushPoint(sx + dx * t, sy + dy * ease);
    }
    return this;
  }

  public linear(dx: number, dy: number, steps = 12) {
    const sx = this.x;
    const sy = this.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.pushPoint(sx + dx * t, sy + dy * t);
    }
    return this;
  }

  public hill(length: number, height: number, steps = 32) {
    // height > 0 goes UP (negative Y in canvas)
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

  public ramp(length: number, height: number, steps = 24) {
    // Smooth upward launch curve (concave up)
    const sx = this.x;
    const sy = this.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.pushPoint(sx + length * t, sy - height * Math.pow(t, 1.85));
    }
    return this;
  }

  public wave(length: number, amplitude: number, cycles: number, stepsPerCycle = 24) {
    const sx = this.x;
    const sy = this.y;
    const total = Math.max(8, Math.round(cycles * stepsPerCycle));
    for (let i = 1; i <= total; i++) {
      const t = i / total;
      const waveVal = (1 - Math.cos(t * cycles * Math.PI * 2)) * 0.5;
      this.pushPoint(sx + length * t, sy - amplitude * waveVal);
    }
    return this;
  }

  public coin(x: number, y: number) {
    this.coins.push({ x, y });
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
   * Adds a smooth circular counter-clockwise stunt loop.
   * Because the chain continues smoothly into/out of the circle, the bike
   * glides right up the wall, upside down along the top, and shoots out!
   */
  public fullLoop(radius: number, steps = 72) {
    // Entry flat tangent meets bottom of circle at (this.x, this.y)
    const cx = this.x;
    const cy = this.y - radius;
    // Finish lead-in chain at bottom of circle
    this.finishChain();

    // Create dedicated loop chain from angle +PI/2 counter-clockwise to -3*PI/2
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

    // Place reward coins around the inside crown of the loop
    const coinAngles = [Math.PI * 0.1, -Math.PI * 0.2, -Math.PI * 0.5, -Math.PI * 0.8, -Math.PI * 1.1];
    for (const a of coinAngles) {
      const cr = radius - 34;
      this.coins.push({
        x: cx + cr * Math.cos(a),
        y: cy + cr * Math.sin(a),
      });
    }

    // Resume exit chain from slightly past the loop bottom so entry/exit don't collide tightly
    this.x = cx;
    this.y = cy + radius;
    this.currentIsLoop = false;
    this.current = [{ x: this.x, y: this.y }];
    return this;
  }

  /**
   * Dramatic signature open-gap circular loop (inspired directly by the screenshot!):
   * Left side sweeps down into a giant upward scoop, leaving a dramatic gap on the
   * upper-right sky that the bike arcs across.
   */
  public openLoopShowcase(cx: number, cy: number, radius: number, startAngleDeg: number, endAngleDeg: number, steps = 56) {
    const startRad = (startAngleDeg * Math.PI) / 180;
    const endRad = (endAngleDeg * Math.PI) / 180;
    const pts: Vec2[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const angle = startRad + (endRad - startRad) * t;
      pts.push({
        x: cx + radius * Math.cos(angle),
        y: cy + radius * Math.sin(angle),
      });
    }
    this.chains.push({
      id: this.nextChainId++,
      points: pts,
      isLoop: true,
    });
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

    const finishX = this.x - (config.finishOffset ?? 140);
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
        x: config.spawnX ?? 150,
        y: config.spawnY ?? 370,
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
    case 'mesa-warmup':
      return buildMesaWarmup();
    case 'sunset-loop':
      return buildSunsetLoop();
    case 'broken-halo':
      return buildBrokenHalo();
    case 'double-vortex':
      return buildDoubleVortex();
    case 'skyline-bridges':
      return buildSkylineBridges();
    case 'canyon-finale':
      return buildCanyonFinale();
    default:
      return buildSunsetLoop();
  }
}

function buildMesaWarmup(): TrackData {
  const b = new TrackBuilder(-120, 440);
  b.flat(420);
  b.coinArc(3, 410, 390, 620, 390, 42);
  b.valley(420, 120);
  b.flat(160);
  b.hill(440, 145);
  b.coinArc(4, 1020, 315, 1260, 315, 70);
  b.flat(180);
  b.ramp(260, 95);
  const gapStart = b.getCursor();
  b.coinArc(4, gapStart.x + 30, gapStart.y - 45, gapStart.x + 250, gapStart.y - 20, 72);
  b.jumpTo(gapStart.x + 210, gapStart.y + 40);
  b.slope(280, 90);
  b.wave(760, 82, 2);
  b.coinArc(3, gapStart.x + 760, 345, gapStart.x + 1000, 345, 50);
  b.valley(380, 95);
  b.flat(520);

  return b.build({
    id: 'mesa-warmup',
    index: 1,
    name: 'Mesa Warmup',
    difficulty: 'Easy',
    biome: 'golden_canyon',
    description: 'Rolling desert dunes and your first sunset jump.',
    parTimes: [24, 16, 11.5],
    spawnX: 110,
    spawnY: 392,
    finishOffset: 170,
  });
}

function buildSunsetLoop(): TrackData {
  const b = new TrackBuilder(-140, 460);
  // Sweeping start drop for exciting entry speed
  b.flat(360);
  b.slope(460, 150, 26);
  b.flat(220);

  // Signature giant 360 circular loop right in Golden Canyon!
  b.fullLoop(195, 78);

  b.flat(210);
  b.ramp(250, 105);
  const g1 = b.getCursor();
  b.coinArc(4, g1.x + 30, g1.y - 50, g1.x + 260, g1.y - 10, 85);
  b.jumpTo(g1.x + 225, g1.y + 65);
  b.slope(340, 115, 24);
  b.valley(420, 110);
  b.hill(460, 130);
  b.coinArc(3, g1.x + 980, g1.y + 40, g1.x + 1240, g1.y + 40, 62);
  b.flat(520);

  return b.build({
    id: 'sunset-loop',
    index: 2,
    name: 'Sunset Loop',
    difficulty: 'Medium',
    biome: 'golden_canyon',
    description: 'Build speed down the mesa drop and soar through the golden loop.',
    parTimes: [26, 17.5, 12.2],
    spawnX: 90,
    spawnY: 412,
    finishOffset: 180,
  });
}

function buildBrokenHalo(): TrackData {
  // Directly inspired by the user's screenshot: sweeping downward curve,
  // dramatic suspended open-gap circular loop, bright canyon sunset!
  const b = new TrackBuilder(-160, 410);
  b.flat(360);
  b.slope(480, 185, 28);
  b.valley(380, 110);
  b.flat(180);

  // Signature sweeping open-gap loop jump
  const entry = b.getCursor();
  b.ramp(290, 155, 26);
  const launch = b.getCursor();

  // Giant open circular halo curve hovering over the canyon (decorative & rideable!)
  b.openLoopShowcase(launch.x + 265, launch.y - 165, 195, 135, -38, 60);
  b.coinArc(5, launch.x + 80, launch.y - 80, launch.x + 410, launch.y - 125, 105);

  // Catch arc curving smoothly back down
  b.jumpTo(launch.x + 280, launch.y + 70);
  b.slope(420, 125, 28);
  b.flat(200);

  // Follow-up complete loop!
  b.fullLoop(178, 72);

  b.flat(200);
  b.wave(720, 78, 2);
  b.flat(460);

  // Extra scenic halo ring soaring cleanly above the canyon behind the ramp
  b.openLoopShowcase(entry.x + 290, entry.y - 335, 215, 168, -22, 52);

  return b.build({
    id: 'broken-halo',
    index: 3,
    name: 'Broken Halo',
    difficulty: 'Medium',
    biome: 'golden_canyon',
    description: 'Leap across the suspended canyon halo and land the follow-up loop.',
    parTimes: [29, 19.5, 13.8],
    spawnX: 80,
    spawnY: 362,
    finishOffset: 170,
  });
}

function buildDoubleVortex(): TrackData {
  const b = new TrackBuilder(-140, 440);
  b.flat(320);
  b.slope(500, 190, 28);
  b.flat(200);

  // First giant loop
  b.fullLoop(185, 74);

  b.flat(160);
  b.slope(320, 125, 22);
  b.flat(180);

  // Second slightly larger loop
  b.fullLoop(205, 80);

  b.flat(180);
  b.ramp(280, 120, 24);
  const g = b.getCursor();
  b.coinArc(5, g.x + 40, g.y - 60, g.x + 310, g.y - 10, 95);
  b.jumpTo(g.x + 250, g.y + 80);
  b.slope(420, 130, 26);
  b.hill(440, 110);
  b.flat(480);

  return b.build({
    id: 'double-vortex',
    index: 4,
    name: 'Double Vortex',
    difficulty: 'Hard',
    biome: 'crimson_mesa',
    description: 'Chain two back-to-back crimson loops and fly the canyon gap.',
    parTimes: [30, 20.5, 14.5],
    spawnX: 85,
    spawnY: 392,
    finishOffset: 170,
  });
}

function buildSkylineBridges(): TrackData {
  const b = new TrackBuilder(-140, 420);
  b.flat(340);
  b.ramp(240, 100);
  const g1 = b.getCursor();
  b.coinArc(4, g1.x + 30, g1.y - 48, g1.x + 230, g1.y - 48, 65);
  b.jumpTo(g1.x + 210, g1.y + 10);
  b.flat(360);
  b.ramp(230, 110);

  const g2 = b.getCursor();
  b.coinArc(4, g2.x + 40, g2.y - 65, g2.x + 260, g2.y - 30, 78);
  b.jumpTo(g2.x + 240, g2.y + 55);
  b.slope(340, 135, 22);
  b.flat(180);

  b.fullLoop(170, 70);

  b.flat(180);
  b.wave(840, 92, 2.5, 22);
  const g3 = b.getCursor();
  b.coinArc(4, g3.x + 40, g3.y - 50, g3.x + 260, g3.y + 10, 82);
  b.jumpTo(g3.x + 220, g3.y + 90);
  b.slope(360, 80, 22);
  b.flat(480);

  return b.build({
    id: 'skyline-bridges',
    index: 5,
    name: 'Skyline Bridges',
    difficulty: 'Hard',
    biome: 'high_noon',
    description: 'Leap between floating sandstone ribbons high above the desert floor.',
    parTimes: [31, 21, 14.8],
    spawnX: 90,
    spawnY: 372,
    finishOffset: 170,
  });
}

function buildCanyonFinale(): TrackData {
  const b = new TrackBuilder(-140, 380);
  b.flat(300);
  b.slope(560, 235, 30);
  b.flat(200);

  // First speed loop
  b.fullLoop(200, 78);

  b.flat(140);
  b.ramp(280, 130, 24);
  const g1 = b.getCursor();
  b.openLoopShowcase(g1.x + 250, g1.y - 160, 185, 145, -28, 56);
  b.coinArc(5, g1.x + 70, g1.y - 80, g1.x + 360, g1.y - 60, 110);
  b.jumpTo(g1.x + 260, g1.y + 75);
  b.slope(440, 165, 26);
  b.flat(200);

  // Final giant dusk loop
  b.fullLoop(210, 82);

  b.flat(180);
  b.valley(420, 115);
  b.hill(460, 150);
  b.coinArc(4, g1.x + 1780, g1.y + 60, g1.x + 2040, g1.y + 60, 76);
  b.flat(500);

  return b.build({
    id: 'canyon-finale',
    index: 6,
    name: 'Canyon Finale',
    difficulty: 'Expert',
    biome: 'dusk_ridge',
    description: 'Every drop, gap, and giant loop combined beneath the twilight ridge.',
    parTimes: [35, 24, 16.8],
    spawnX: 85,
    spawnY: 332,
    finishOffset: 170,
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
    id: 'mesa-warmup',
    index: 1,
    name: 'Mesa Warmup',
    difficulty: 'Easy',
    biome: 'golden_canyon',
    description: 'Rolling desert dunes and your first sunset jump.',
    parTimes: [24, 16, 11.5],
  },
  {
    id: 'sunset-loop',
    index: 2,
    name: 'Sunset Loop',
    difficulty: 'Medium',
    biome: 'golden_canyon',
    description: 'Build speed down the mesa drop and soar through the golden loop.',
    parTimes: [26, 17.5, 12.2],
  },
  {
    id: 'broken-halo',
    index: 3,
    name: 'Broken Halo',
    difficulty: 'Medium',
    biome: 'golden_canyon',
    description: 'Leap across the suspended canyon halo and land the follow-up loop.',
    parTimes: [29, 19.5, 13.8],
  },
  {
    id: 'double-vortex',
    index: 4,
    name: 'Double Vortex',
    difficulty: 'Hard',
    biome: 'crimson_mesa',
    description: 'Chain two back-to-back crimson loops and fly the canyon gap.',
    parTimes: [30, 20.5, 14.5],
  },
  {
    id: 'skyline-bridges',
    index: 5,
    name: 'Skyline Bridges',
    difficulty: 'Hard',
    biome: 'high_noon',
    description: 'Leap between floating sandstone ribbons high above the desert floor.',
    parTimes: [31, 21, 14.8],
  },
  {
    id: 'canyon-finale',
    index: 6,
    name: 'Canyon Finale',
    difficulty: 'Expert',
    biome: 'dusk_ridge',
    description: 'Every drop, gap, and giant loop combined beneath the twilight ridge.',
    parTimes: [35, 24, 16.8],
  },
];
