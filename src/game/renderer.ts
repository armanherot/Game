import { KingdomEngine } from './simulation';
import { Biome, BuildingInstance, CityBarrier, EnemyEntity, MagicPattern, NpcEntity, SpellBolt, TILE_PX, TileData } from './types';

const BIOME_COLORS: Record<Biome, [string, string]> = {
  deep_water: ['#26536b', '#20485e'],
  water: ['#36748e', '#2f6880'],
  sand: ['#dec78d', '#d4bb7f'],
  plains: ['#7ea857', '#739c4e'],
  forest: ['#5d8b46', '#54803e'],
  pine: ['#4d7448', '#456940'],
  desert: ['#d9b675', '#ceaa68'],
  swamp: ['#577550', '#4f6b48'],
  mountain: ['#7d8285', '#707578'],
  snow: ['#e5ecf0', '#d8e2e8'],
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

let cachedVigW = 0;
let cachedVigH = 0;
let cachedVig: CanvasGradient | null = null;

function getVignette(ctx: CanvasRenderingContext2D, width: number, height: number): CanvasGradient {
  if (!cachedVig || cachedVigW !== width || cachedVigH !== height) {
    cachedVigW = width;
    cachedVigH = height;
    const g = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.38,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72,
    );
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(18, 22, 16, 0.24)');
    cachedVig = g;
  }
  return cachedVig;
}

let darkMaskCanvas: HTMLCanvasElement | null = null;
let darkMaskCtx: CanvasRenderingContext2D | null = null;

function getDarkMask(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const mw = Math.max(1, Math.floor(w * 0.5));
  const mh = Math.max(1, Math.floor(h * 0.5));
  if (!darkMaskCanvas) {
    darkMaskCanvas = document.createElement('canvas');
    darkMaskCtx = darkMaskCanvas.getContext('2d');
  }
  if (!darkMaskCtx) return null;
  if (darkMaskCanvas.width !== mw || darkMaskCanvas.height !== mh) {
    darkMaskCanvas.width = mw;
    darkMaskCanvas.height = mh;
  }
  return { canvas: darkMaskCanvas, ctx: darkMaskCtx };
}

export function clearRendererCache() {
  cachedVig = null;
  cachedVigW = 0;
  cachedVigH = 0;
  if (darkMaskCanvas) {
    darkMaskCanvas.width = 0;
    darkMaskCanvas.height = 0;
    darkMaskCanvas = null;
    darkMaskCtx = null;
  }
}

export function renderKingdom(
  ctx: CanvasRenderingContext2D,
  engine: KingdomEngine,
  width: number,
  height: number,
  lowQuality = false,
) {
  const scale = TILE_PX * engine.zoom;
  const t = engine.time;

  const shakeX = engine.shakeAmount > 0 ? (Math.random() - 0.5) * engine.shakeAmount * 2 : 0;
  const shakeY = engine.shakeAmount > 0 ? (Math.random() - 0.5) * engine.shakeAmount * 2 : 0;

  ctx.save();
  ctx.fillStyle = '#26536b';
  ctx.fillRect(0, 0, width, height);

  ctx.translate(width / 2 + shakeX, height / 2 + shakeY);

  const halfTilesW = Math.ceil(width / scale / 2) + 2;
  const halfTilesH = Math.ceil(height / scale / 2) + 2;
  const minX = Math.floor(engine.camX - halfTilesW);
  const maxX = Math.ceil(engine.camX + halfTilesW);
  const minY = Math.floor(engine.camY - halfTilesH);
  const maxY = Math.ceil(engine.camY + halfTilesH);

  // Layer 1: Terrain tiles + roads (player cobblestone vs NPC wild dirt path) + bridges
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const tile = engine.getTile(tx, ty);
      const sx = (tx - engine.camX) * scale;
      const sy = (ty - engine.camY) * scale;
      const size = scale + 0.8;

      const pair = BIOME_COLORS[tile.biome];
      ctx.fillStyle = tile.variant > 0.5 ? pair[0] : pair[1];
      ctx.fillRect(sx, sy, size, size);

      if (tile.biome === 'water' || tile.biome === 'deep_water') {
        const wave = Math.sin(t * 2.2 + tx * 0.9 + ty * 0.6);
        if (wave > 0.35) {
          ctx.fillStyle = 'rgba(220, 244, 255, 0.16)';
          ctx.fillRect(sx + scale * 0.2, sy + scale * (0.38 + wave * 0.08), scale * 0.45, Math.max(1.5, scale * 0.055));
        }
        const north = engine.getTile(tx, ty - 1);
        if (north.biome !== 'water' && north.biome !== 'deep_water') {
          ctx.fillStyle = 'rgba(235, 248, 252, 0.38)';
          ctx.fillRect(sx, sy, size, Math.max(2, scale * 0.08));
        }
      } else if (tile.biome === 'plains' || tile.biome === 'forest') {
        if (tile.variant > 0.72) {
          ctx.fillStyle = 'rgba(42, 74, 30, 0.18)';
          ctx.fillRect(sx + scale * 0.28, sy + scale * 0.35, 2, scale * 0.12);
          ctx.fillRect(sx + scale * 0.64, sy + scale * 0.68, 2, scale * 0.10);
        }
      } else if (tile.biome === 'mountain') {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.fillRect(sx, sy, size, Math.max(1.5, scale * 0.07));
      } else if (tile.biome === 'desert') {
        if (tile.variant > 0.65) {
          ctx.fillStyle = 'rgba(180, 128, 54, 0.2)';
          ctx.fillRect(sx + scale * 0.15, sy + scale * 0.6, scale * 0.55, Math.max(1.5, scale * 0.05));
        }
      }

      if (tile.floor && tile.floor !== 'none') {
        drawRoyalFloor(ctx, engine, tile, tx, ty, sx, sy, scale, t);
      }

      if (tile.road) {
        if (tile.roadType === 'player') {
          drawRoad(ctx, engine, tx, ty, sx, sy, scale);
        } else {
          drawNpcTieredPath(ctx, engine, tile, tx, ty, sx, sy, scale);
        }
      }

      if (tile.bridge) {
        ctx.fillStyle = '#8c5d32';
        ctx.fillRect(sx, sy + scale * 0.12, size, scale * 0.76);
        ctx.fillStyle = '#6b4422';
        for (let i = 0; i < 4; i++) {
          ctx.fillRect(sx + (i + 0.15) * scale * 0.25, sy + scale * 0.12, Math.max(1.5, scale * 0.04), scale * 0.76);
        }
        ctx.fillStyle = '#b8834d';
        ctx.fillRect(sx, sy + scale * 0.08, size, Math.max(2, scale * 0.07));
        ctx.fillRect(sx, sy + scale * 0.85, size, Math.max(2, scale * 0.07));
      }
    }
  }

  // Layer 1.2: Alun-Alun central royal compass medallion & live ceremonial floor markers
  drawPlazaCenterpiece(ctx, engine, scale, t);

  // Hover highlight / demolish / rotated build ghost preview
  if (engine.mode === 'PLAYING') {
    const hx = engine.hoverTile.x;
    const hy = engine.hoverTile.y;
    const hsx = (hx - engine.camX) * scale;
    const hsy = (hy - engine.camY) * scale;

    if (engine.activeToolMode === 'demolish') {
      const can = engine.canDemolishAt(hx, hy);
      ctx.fillStyle = can ? 'rgba(218, 60, 52, 0.36)' : 'rgba(180, 180, 180, 0.16)';
      ctx.strokeStyle = can ? 'rgba(255, 190, 180, 0.95)' : 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 2.2;
      ctx.fillRect(hsx + 1, hsy + 1, scale - 2, scale - 2);
      ctx.strokeRect(hsx + 1, hsy + 1, scale - 2, scale - 2);
      if (can) {
        ctx.beginPath();
        ctx.moveTo(hsx + scale * 0.24, hsy + scale * 0.24);
        ctx.lineTo(hsx + scale * 0.76, hsy + scale * 0.76);
        ctx.moveTo(hsx + scale * 0.76, hsy + scale * 0.24);
        ctx.lineTo(hsx + scale * 0.24, hsy + scale * 0.76);
        ctx.stroke();
      }
    } else if (engine.activeToolMode === 'build' || engine.activeToolMode === 'road' || engine.activeToolMode === 'wall' || engine.activeToolMode === 'bridge' || engine.activeToolMode === 'torch') {
      const targetKind = engine.activeToolMode === 'build' ? engine.activeBuildKind : engine.activeToolMode;
      const valid = engine.canBuildAt(hx, hy, targetKind);
      const willCombine = engine.activeToolMode === 'build' && valid && Boolean(engine.findAdjacentPlayerBuilding(hx, hy));

      ctx.fillStyle = valid
        ? willCombine ? 'rgba(235, 190, 62, 0.32)' : 'rgba(110, 224, 128, 0.28)'
        : 'rgba(232, 82, 74, 0.34)';
      ctx.strokeStyle = valid
        ? willCombine ? 'rgba(255, 238, 150, 0.95)' : 'rgba(220, 255, 224, 0.9)'
        : 'rgba(255, 180, 170, 0.9)';
      ctx.lineWidth = 2;
      ctx.fillRect(hsx + 1, hsy + 1, scale - 2, scale - 2);
      ctx.strokeRect(hsx + 1, hsy + 1, scale - 2, scale - 2);

      if (engine.activeToolMode === 'torch') {
        ctx.save();
        ctx.globalAlpha = 0.72;
        drawTorch(ctx, hsx, hsy, scale, t);
        ctx.restore();
      } else if (engine.activeToolMode === 'build') {
        const bp = engine.blueprints[engine.activeBuildKind];
        ctx.save();
        ctx.globalAlpha = 0.6;
        drawBuilding(
          ctx,
          {
            id: 'ghost',
            kind: engine.activeBuildKind,
            name: bp.name,
            tx: hx,
            ty: hy,
            level: 1,
            rotation: engine.buildRotation,
            builtBy: 'player',
            roofColor: bp.roofColor,
            trimColor: bp.trimColor,
            bannerColor: bp.bannerColor,
            bonusStat: bp.bonusStat,
            bonusLabel: bp.bonusLabel,
            popScale: 1,
            prodTimer: 0,
            builtDay: engine.day,
          },
          hsx,
          hsy,
          scale,
          t,
          false,
        );
        ctx.restore();
      }
    } else {
      ctx.strokeStyle = 'rgba(255, 245, 205, 0.6)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(hsx + 1, hsy + 1, scale - 2, scale - 2);
    }
  }

  // Draw connecting archways / courtyards between fused adjacent player buildings
  for (const b of engine.buildings) {
    if (!b.isCombined || !b.mergedWithId) continue;
    const neighbor = engine.buildings.find((n) => n.id === b.mergedWithId);
    if (!neighbor) continue;
    const x1 = (b.tx + 0.5 - engine.camX) * scale;
    const y1 = (b.ty + 0.55 - engine.camY) * scale;
    const x2 = (neighbor.tx + 0.5 - engine.camX) * scale;
    const y2 = (neighbor.ty + 0.55 - engine.camY) * scale;
    ctx.strokeStyle = '#c9baa0';
    ctx.lineWidth = Math.max(6, scale * 0.28);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.strokeStyle = b.bannerColor;
    ctx.lineWidth = Math.max(2, scale * 0.06);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Layer 2: Depth-sorted props, walls, buildings, NPCs, and low-threat Enemies
  type DrawItem = { sortY: number; draw: () => void };
  const drawList: DrawItem[] = [];

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const tile = engine.getTile(tx, ty);
      const sx = (tx - engine.camX) * scale;
      const sy = (ty - engine.camY) * scale;
      if (tile.wall) {
        drawList.push({ sortY: ty + 0.72, draw: () => drawWall(ctx, sx, sy, scale) });
      }
      if (tile.torch) {
        drawList.push({ sortY: ty + 0.78, draw: () => drawTorch(ctx, sx, sy, scale, t) });
      }
      if (tile.prop !== 'none') {
        drawList.push({ sortY: ty + 0.75, draw: () => drawProp(ctx, tile, sx, sy, scale, t) });
      }
    }
  }

  // Layer 1.5: Massive Grand City Magic Barrier ground circle (under buildings & NPCs!)
  if (engine.cityBarrier) {
    drawCityBarrierGround(ctx, engine.cityBarrier, engine.camX, engine.camY, scale, t);
  }

  for (const b of engine.buildings) {
    if (b.tx < minX - 2 || b.tx > maxX + 2 || b.ty < minY - 2 || b.ty > maxY + 2) continue;
    const sx = (b.tx - engine.camX) * scale;
    const sy = (b.ty - engine.camY) * scale;
    drawList.push({
      sortY: b.ty + 0.85,
      draw: () => drawBuilding(ctx, b, sx, sy, scale, t, isNight(engine.dayTime)),
    });
  }

  const indoorCounts = new Map<string, number>();
  for (const npc of engine.npcs) {
    if (npc.insideBuildingId) {
      indoorCounts.set(npc.insideBuildingId, (indoorCounts.get(npc.insideBuildingId) ?? 0) + 1);
      continue;
    }
    if (npc.carriedByNpcId) continue;
    if (npc.x < minX - 2 || npc.x > maxX + 2 || npc.y < minY - 2 || npc.y > maxY + 2) continue;
    const sx = (npc.x - engine.camX) * scale;
    const sy = (npc.y - engine.camY) * scale;
    const selected = engine.selectedNpcId === npc.id;
    const carriedNpc = npc.carryingNpcId
      ? engine.npcs.find((x) => x.id === npc.carryingNpcId)
      : undefined;
    drawList.push({
      sortY: npc.isDowned ? npc.y - 0.05 : npc.y + 0.08,
      draw: () => drawNpc(ctx, npc, sx, sy, scale, t, selected, carriedNpc),
    });
  }

  // Draw crisp occupancy indicator dots on buildings that currently shelter NPCs
  if (indoorCounts.size > 0) {
    for (const b of engine.buildings) {
      const cnt = indoorCounts.get(b.id);
      if (!cnt) continue;
      if (b.tx < minX - 2 || b.tx > maxX + 2 || b.ty < minY - 2 || b.ty > maxY + 2) continue;
      const bx = (b.tx + 0.5 - engine.camX) * scale;
      const by = (b.ty + 0.04 - engine.camY) * scale;
      drawList.push({
        sortY: b.ty + 1.2,
        draw: () => {
          const shown = Math.min(4, cnt);
          const gap = Math.max(5, scale * 0.16);
          const startX = bx - ((shown - 1) * gap) * 0.5;
          ctx.save();
          for (let i = 0; i < shown; i++) {
            const dx = startX + i * gap;
            ctx.fillStyle = 'rgba(14, 18, 28, 0.72)';
            ctx.beginPath();
            ctx.arc(dx, by, Math.max(3, scale * 0.085), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(dx, by, Math.max(1.8, scale * 0.05), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        },
      });
    }
  }

  for (const enemy of engine.enemies) {
    if (enemy.x < minX - 2 || enemy.x > maxX + 2 || enemy.y < minY - 2 || enemy.y > maxY + 2) continue;
    const sx = (enemy.x - engine.camX) * scale;
    const sy = (enemy.y - engine.camY) * scale;
    drawList.push({
      sortY: enemy.y + 0.1,
      draw: () => drawEnemy(ctx, enemy, sx, sy, scale),
    });
  }

  drawList.sort((a, b) => a.sortY - b.sortY);
  for (const item of drawList) item.draw();

  // Layer 3: Particles
  for (const p of engine.particles) {
    const sx = (p.x - engine.camX) * scale;
    const sy = (p.y - engine.camY - p.z * 0.65) * scale;
    const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    const sz = p.size * engine.zoom;
    if (p.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(0.5, sz * 0.5), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.shape === 'spark') {
      ctx.fillRect(sx - sz * 0.5, sy - sz * 0.25, sz, sz * 0.5);
    } else {
      ctx.fillRect(sx - sz * 0.5, sy - sz * 0.5, sz, sz);
    }
  }
  ctx.globalAlpha = 1;

  // Layer 3.2: Pooled procedural magic attack projectiles
  if (engine.spellBolts.length > 0) {
    for (const sb of engine.spellBolts) {
      drawSpellBolt(ctx, sb, engine.camX, engine.camY, scale);
    }
  }

  // Layer 3.5: Grand City Magic Barrier outer glowing dome rim (subtle so buildings stay crisp!)
  if (engine.cityBarrier) {
    drawCityBarrierDomeRim(ctx, engine.cityBarrier, engine.camX, engine.camY, scale, t);
  }

  // Layer 4: Drifting soft cloud shadows (skipped in lowQuality mode to save GPU overdraw on mobile)
  if (!lowQuality) {
    ctx.fillStyle = 'rgba(18, 34, 24, 0.065)';
    for (let i = 0; i < 3; i++) {
      const cx = ((t * 14 + i * 440) % (width + 520)) - width / 2 - 260;
      const cy = Math.sin(i * 2.1 + t * 0.05) * (height * 0.34);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 120 * engine.zoom, 48 * engine.zoom, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Layer 5: Floating feedback texts
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(12.5 * Math.max(0.85, engine.zoom))}px system-ui, -apple-system, sans-serif`;
  for (const f of engine.floatingTexts) {
    const sx = (f.x - engine.camX) * scale;
    const sy = (f.y - engine.camY) * scale;
    const alpha = Math.max(0, Math.min(1, f.life / (f.maxLife * 0.65)));
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(30, 20, 12, 0.85)';
    ctx.strokeText(f.text, sx, sy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, sx, sy);
  }
  ctx.globalAlpha = 1;

  // Layer 6: Unified neutral white-clarity night & eclipse cutout veil
  // Uses destination-out so lights genuinely erase darkness & reveal true colors (no yellow/white paint wash!)
  const nightAmt = getNightFactor(engine.dayTime);
  const eclipseAmt = engine.darknessOverlay;
  const combinedDark = Math.min(0.9, Math.max(nightAmt * 0.62, eclipseAmt * 0.9));

  if (combinedDark > 0.02) {
    const mask = getDarkMask(width, height);
    if (mask) {
      const { canvas: mCanvas, ctx: mCtx } = mask;
      const mw = mCanvas.width;
      const mh = mCanvas.height;
      mCtx.globalCompositeOperation = 'source-over';
      mCtx.clearRect(0, 0, mw, mh);
      // Cool neutral slate-black veil for night/eclipse (no muddy yellow tint)
      const veilAlpha = eclipseAmt > 0.1 ? combinedDark : nightAmt * 0.6;
      mCtx.fillStyle = `rgba(6, 10, 20, ${veilAlpha.toFixed(3)})`;
      mCtx.fillRect(0, 0, mw, mh);

      mCtx.globalCompositeOperation = 'destination-out';
      const cutLight = (wx: number, wy: number, radiusTiles: number, strength = 1) => {
        const lx = ((wx - engine.camX) * scale + width * 0.5) * 0.5;
        const ly = ((wy - engine.camY) * scale + height * 0.5) * 0.5;
        const r = Math.max(6, radiusTiles * scale * 0.5);
        if (lx + r < 0 || lx - r > mw || ly + r < 0 || ly - r > mh) return;
        const g = mCtx.createRadialGradient(lx, ly, r * 0.22, lx, ly, r);
        g.addColorStop(0, `rgba(0,0,0,${strength})`);
        g.addColorStop(0.62, `rgba(0,0,0,${(strength * 0.68).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        mCtx.fillStyle = g;
        mCtx.beginPath();
        mCtx.arc(lx, ly, r, 0, Math.PI * 2);
        mCtx.fill();
      };

      // Clear neutral sight cone around camera center so surroundings stay readable
      cutLight(engine.camX, engine.camY, eclipseAmt > 0.2 ? 3.2 : 4.2, eclipseAmt > 0.2 ? 0.72 : 0.64);

      // Torches reveal a crisp wide white-clarity pool of true world colors
      for (const tk of engine.torchKeys) {
        const tile = engine.tiles.get(tk);
        if (!tile || !tile.torch) continue;
        const flick = 1 + Math.sin(t * 6.5 + tile.x * 2.1 + tile.y * 1.7) * 0.03;
        cutLight(tile.x + 0.5, tile.y + 0.4, (eclipseAmt > 0.2 ? 3.1 : 3.6) * flick, 1);
      }

      // Buildings cast clean neutral visibility circles so architecture stays crisp
      for (const b of engine.buildings) {
        if (b.kind === 'garden') continue;
        const isBig = b.kind === 'palace' || b.kind === 'hall' || b.kind === 'temple' || b.kind === 'tower' || b.kind === 'bastion';
        const isShack = b.kind === 'wild_shack' || b.kind === 'npc_house_poor';
        const rad = isBig ? 3.6 : isShack ? 1.85 : 2.65;
        const str = isBig ? 0.98 : isShack ? 0.68 : 0.9;
        cutLight(b.tx + 0.5, b.ty + 0.5, rad, str);
      }

      // Soft clarity halo around outdoor NPCs so moving villagers are never lost in darkness
      for (const npc of engine.npcs) {
        if (npc.insideBuildingId) continue;
        cutLight(npc.x, npc.y - 0.15, npc.titleTier === 'hero' || npc.titleTier === 'legend' ? 2.1 : 1.35, 0.78);
      }

      // Grand City Barrier illuminates the entire city clearly
      if (engine.cityBarrier) {
        cutLight(engine.cityBarrier.centerX, engine.cityBarrier.centerY, engine.cityBarrier.radius + 1.2, 0.9);
      }

      // Warm clarity illumination across the Alun-Alun Event Plaza & Grand Castle Floor
      cutLight(engine.plazaCenter.x + 0.5, engine.plazaCenter.y + 0.5, 4.4, eclipseAmt > 0.2 ? 0.6 : 0.85);
      cutLight(engine.plazaCenter.x + 0.5, engine.plazaCenter.y - 3.6, 3.8, eclipseAmt > 0.2 ? 0.58 : 0.82);

      ctx.drawImage(mCanvas, -width / 2, -height / 2, width, height);

      // Tiny crisp white specular sparkle ONLY on torch flame centers (never washes ground colors!)
      for (const tk of engine.torchKeys) {
        const tile = engine.tiles.get(tk);
        if (!tile || !tile.torch) continue;
        if (tile.x < minX - 1 || tile.x > maxX + 1 || tile.y < minY - 1 || tile.y > maxY + 1) continue;
        const sx = (tile.x + 0.5 - engine.camX) * scale;
        const sy = (tile.y + 0.34 - engine.camY) * scale;
        ctx.fillStyle = `rgba(255, 255, 255, ${0.42 * combinedDark})`;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2, scale * 0.14), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = `rgba(6, 10, 20, ${combinedDark})`;
      ctx.fillRect(-width / 2 - 20, -height / 2 - 20, width + 40, height + 40);
    }
  } else if (engine.dayTime > 0.66 && engine.dayTime <= 0.82) {
    ctx.fillStyle = 'rgba(205, 132, 72, 0.08)';
    ctx.fillRect(-width / 2 - 20, -height / 2 - 20, width + 40, height + 40);
  }

  // Layer 7: Weather visuals driven by active procedural event
  const weather = engine.activeEvent?.weather;
  if (weather === 'rain') {
    const drops = lowQuality ? 28 : 56;
    ctx.strokeStyle = 'rgba(204, 232, 250, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < drops; i++) {
      const rx = ((i * 97 + t * 240) % (width + 120)) - width / 2 - 60;
      const ry = ((i * 173 + t * 560) % (height + 100)) - height / 2 - 50;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 8, ry + 18);
    }
    ctx.stroke();
  } else if (weather === 'blood_moon') {
    const pulse = 0.14 + Math.sin(t * 2.1) * 0.04;
    ctx.fillStyle = `rgba(130, 22, 28, ${pulse})`;
    ctx.fillRect(-width / 2 - 20, -height / 2 - 20, width + 40, height + 40);
  } else if (weather === 'fog') {
    ctx.fillStyle = 'rgba(46, 60, 50, 0.34)';
    ctx.fillRect(-width / 2 - 20, -height / 2 - 20, width + 40, height + 40);
    if (!lowQuality) {
      ctx.fillStyle = 'rgba(130, 152, 134, 0.11)';
      for (let i = 0; i < 6; i++) {
        const fx = ((i * 210 + t * 18) % (width + 320)) - width / 2 - 160;
        const fy = ((i * 130) % height) - height / 2;
        ctx.beginPath();
        ctx.ellipse(fx, fy, 130, 48, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (weather === 'eclipse') {
    // Subtle violet floating embers during eclipse/ritual
    ctx.fillStyle = 'rgba(182, 128, 255, 0.42)';
    const embers = lowQuality ? 8 : 16;
    for (let i = 0; i < embers; i++) {
      const gx = ((i * 119 + Math.sin(t * 0.9 + i) * 32) % width) - width / 2;
      const gy = height / 2 - ((i * 97 + t * 24) % height);
      ctx.beginPath();
      ctx.arc(gx, gy, 1.8 + (i % 2), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (weather === 'golden') {
    ctx.fillStyle = 'rgba(255, 224, 118, 0.55)';
    for (let i = 0; i < 28; i++) {
      const gx = ((i * 131 + Math.sin(t + i) * 40) % width) - width / 2;
      const gy = ((i * 89 + t * 28) % height) - height / 2;
      ctx.beginPath();
      ctx.arc(gx, gy, 2.2 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (weather === 'dust') {
    ctx.fillStyle = 'rgba(218, 174, 108, 0.16)';
    ctx.fillRect(-width / 2 - 20, -height / 2 - 20, width + 40, height + 40);
  } else if (weather === 'meteor') {
    ctx.strokeStyle = 'rgba(255, 198, 92, 0.65)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      const prog = ((t * 0.6 + i * 0.37) % 1);
      const mx = -width * 0.3 + i * width * 0.28 + prog * 180;
      const my = -height * 0.5 + prog * height * 0.9;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx - 24, my - 38);
      ctx.stroke();
    }
  }

  // Layer 8: Speech bubbles (NPCs & playful enemies)
  const usedBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const npc of engine.npcs) {
    if (!npc.bubble || npc.insideBuildingId) continue;
    const sx = (npc.x - engine.camX) * scale;
    const sy = (npc.y - engine.camY) * scale;
    if (sx < -width / 2 - 80 || sx > width / 2 + 80 || sy < -height / 2 - 80 || sy > height / 2 + 80) continue;
    drawSpeechBubble(ctx, npc.bubble, sx, sy - scale * 0.94, usedBoxes);
  }
  for (const e of engine.enemies) {
    if (!e.bubble) continue;
    const sx = (e.x - engine.camX) * scale;
    const sy = (e.y - engine.camY) * scale;
    drawSpeechBubble(ctx, e.bubble, sx, sy - scale * 0.72, usedBoxes);
  }

  ctx.restore();

  if (!lowQuality) {
    ctx.fillStyle = getVignette(ctx, width, height);
    ctx.fillRect(0, 0, width, height);
  }
}

function isNight(dayTime: number): boolean {
  return dayTime < 0.2 || dayTime > 0.8;
}

function getNightFactor(dayTime: number): number {
  if (dayTime >= 0.24 && dayTime <= 0.74) return 0;
  if (dayTime > 0.74 && dayTime < 0.86) return (dayTime - 0.74) / 0.12;
  if (dayTime >= 0.86 || dayTime <= 0.14) return 1;
  return (0.24 - dayTime) / 0.1;
}

// Crisp player cobblestone road (connects seamlessly to any adjacent road, bridge, or building)
function drawRoad(
  ctx: CanvasRenderingContext2D,
  engine: KingdomEngine,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  scale: number,
) {
  const isConn = (nx: number, ny: number) => {
    const nt = engine.getTile(nx, ny);
    return nt.road || Boolean(nt.buildingId) || nt.bridge || Boolean(nt.floor && nt.floor !== 'none');
  };
  const n = isConn(tx, ty - 1);
  const s = isConn(tx, ty + 1);
  const w = isConn(tx - 1, ty);
  const e = isConn(tx + 1, ty);

  ctx.fillStyle = '#cfc0a0';
  const p = scale * 0.2;
  ctx.fillRect(sx + p, sy + p, scale - p * 2, scale - p * 2);
  if (n) ctx.fillRect(sx + p, sy - 0.5, scale - p * 2, p + 1.5);
  if (s) ctx.fillRect(sx + p, sy + scale - p - 1, scale - p * 2, p + 1.5);
  if (w) ctx.fillRect(sx - 0.5, sy + p, p + 1.5, scale - p * 2);
  if (e) ctx.fillRect(sx + scale - p - 1, sy + p, p + 1.5, scale - p * 2);

  // Neat paved border stones
  ctx.fillStyle = 'rgba(110, 92, 68, 0.28)';
  ctx.fillRect(sx + scale * 0.3, sy + scale * 0.32, scale * 0.16, scale * 0.1);
  ctx.fillRect(sx + scale * 0.54, sy + scale * 0.54, scale * 0.16, scale * 0.1);
}

// Tiered autonomous NPC paths reflecting citizen wealth — seamlessly connected with zero gaps!
function drawNpcTieredPath(
  ctx: CanvasRenderingContext2D,
  engine: KingdomEngine,
  tile: TileData,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  scale: number,
) {
  const isConn = (nx: number, ny: number) => {
    const nt = engine.getTile(nx, ny);
    return nt.road || Boolean(nt.buildingId) || nt.bridge || Boolean(nt.floor && nt.floor !== 'none');
  };
  const n = isConn(tx, ty - 1);
  const s = isConn(tx, ty + 1);
  const w = isConn(tx - 1, ty);
  const e = isConn(tx + 1, ty);

  if (tile.roadType === 'npc_rich') {
    // Rich citizen: continuous warm light stone & gold-trimmed brick lane
    const p = scale * 0.2;
    ctx.fillStyle = '#ddd4be';
    ctx.fillRect(sx + p, sy + p, scale - p * 2, scale - p * 2);
    if (n) ctx.fillRect(sx + p, sy - 0.5, scale - p * 2, p + 1.5);
    if (s) ctx.fillRect(sx + p, sy + scale - p - 1, scale - p * 2, p + 1.5);
    if (w) ctx.fillRect(sx - 0.5, sy + p, p + 1.5, scale - p * 2);
    if (e) ctx.fillRect(sx + scale - p - 1, sy + p, p + 1.5, scale - p * 2);
    // Subtle gold inner edge stripes
    ctx.fillStyle = 'rgba(176, 140, 62, 0.5)';
    ctx.fillRect(sx + scale * 0.26, sy + scale * 0.28, scale * 0.18, scale * 0.12);
    ctx.fillRect(sx + scale * 0.56, sy + scale * 0.58, scale * 0.18, scale * 0.12);
    return;
  }

  if (tile.roadType === 'npc_normal') {
    // Normal citizen: continuous packed warm gravel/earth trail
    const p = scale * 0.22;
    ctx.fillStyle = '#b59465';
    ctx.fillRect(sx + p, sy + p, scale - p * 2, scale - p * 2);
    if (n) ctx.fillRect(sx + p, sy - 0.5, scale - p * 2, p + 1.5);
    if (s) ctx.fillRect(sx + p, sy + scale - p - 1, scale - p * 2, p + 1.5);
    if (w) ctx.fillRect(sx - 0.5, sy + p, p + 1.5, scale - p * 2);
    if (e) ctx.fillRect(sx + scale - p - 1, sy + p, p + 1.5, scale - p * 2);
    ctx.fillStyle = 'rgba(130, 102, 66, 0.35)';
    ctx.fillRect(sx + scale * 0.34, sy + scale * 0.36, Math.max(2, scale * 0.1), Math.max(2, scale * 0.08));
    ctx.fillRect(sx + scale * 0.56, sy + scale * 0.58, Math.max(2, scale * 0.09), Math.max(2, scale * 0.08));
    return;
  }

  // Poor citizen ('npc_poor' / 'npc'): continuous rustic dirt footpath (connected end-to-end!)
  const p = scale * 0.26;
  ctx.fillStyle = '#927046';
  ctx.fillRect(sx + p, sy + p, scale - p * 2, scale - p * 2);
  if (n) ctx.fillRect(sx + p, sy - 0.5, scale - p * 2, p + 1.5);
  if (s) ctx.fillRect(sx + p, sy + scale - p - 1, scale - p * 2, p + 1.5);
  if (w) ctx.fillRect(sx - 0.5, sy + p, p + 1.5, scale - p * 2);
  if (e) ctx.fillRect(sx + scale - p - 1, sy + p, p + 1.5, scale - p * 2);
  ctx.fillStyle = 'rgba(72, 52, 30, 0.35)';
  const ox = (tile.variant - 0.5) * scale * 0.1;
  ctx.fillRect(sx + scale * 0.36 + ox, sy + scale * 0.4, Math.max(2, scale * 0.08), Math.max(2, scale * 0.06));
  ctx.fillRect(sx + scale * 0.54 - ox, sy + scale * 0.6, Math.max(2, scale * 0.07), Math.max(2, scale * 0.05));
}

function drawRoyalFloor(
  ctx: CanvasRenderingContext2D,
  engine: KingdomEngine,
  tile: TileData,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  scale: number,
  _t: number,
) {
  const size = scale + 0.8;
  const hasFloor = (nx: number, ny: number) => {
    const f = engine.getTile(nx, ny).floor;
    return Boolean(f && f !== 'none');
  };
  const checker = (tx + ty) % 2 === 0;

  if (tile.floor === 'castle_floor' || tile.floor === 'carpet') {
    // Raised polished ivory-marble Grand Castle Floor
    ctx.fillStyle = checker ? '#ebe3cf' : '#dcd2b8';
    ctx.fillRect(sx, sy, size, size);

    // Subtle carved mortar grid lines
    ctx.strokeStyle = 'rgba(130, 114, 86, 0.24)';
    ctx.lineWidth = Math.max(1, scale * 0.025);
    ctx.strokeRect(sx + 0.5, sy + 0.5, scale - 1, scale - 1);

    // Small diamond corner inlay on alternating slabs
    if (checker) {
      ctx.fillStyle = 'rgba(186, 152, 76, 0.28)';
      ctx.beginPath();
      ctx.moveTo(sx + scale * 0.5, sy + scale * 0.36);
      ctx.lineTo(sx + scale * 0.62, sy + scale * 0.5);
      ctx.lineTo(sx + scale * 0.5, sy + scale * 0.64);
      ctx.lineTo(sx + scale * 0.38, sy + scale * 0.5);
      ctx.closePath();
      ctx.fill();
    }

    // Bevelled stone outer parapet border with golden corner studs
    const nF = hasFloor(tx, ty - 1);
    const sF = hasFloor(tx, ty + 1);
    const wF = hasFloor(tx - 1, ty);
    const eF = hasFloor(tx + 1, ty);
    const edge = Math.max(2.5, scale * 0.09);
    ctx.fillStyle = '#a39376';
    if (!nF) ctx.fillRect(sx, sy, size, edge);
    if (!sF) {
      ctx.fillStyle = '#8b7a5e';
      ctx.fillRect(sx, sy + scale - edge, size, edge + 1);
      // Terrace drop shadow underneath southern edge
      ctx.fillStyle = 'rgba(20, 18, 12, 0.22)';
      ctx.fillRect(sx, sy + scale, size, Math.max(2, scale * 0.08));
    }
    ctx.fillStyle = '#a39376';
    if (!wF) ctx.fillRect(sx, sy, edge, size);
    if (!eF) ctx.fillRect(sx + scale - edge, sy, edge + 1, size);

    // Subtle gold trim strip inside outer border
    ctx.fillStyle = 'rgba(218, 178, 72, 0.6)';
    if (!nF) ctx.fillRect(sx + edge * 0.5, sy + edge, scale - edge, Math.max(1.2, scale * 0.03));
    if (!sF) ctx.fillRect(sx + edge * 0.5, sy + scale - edge - scale * 0.03, scale - edge, Math.max(1.2, scale * 0.03));
    if (!wF) ctx.fillRect(sx + edge, sy + edge * 0.5, Math.max(1.2, scale * 0.03), scale - edge);
    if (!eF) ctx.fillRect(sx + scale - edge - scale * 0.03, sy + edge * 0.5, Math.max(1.2, scale * 0.03), scale - edge);

    if (tile.floor === 'carpet') {
      // Deep royal crimson velvet carpet runner with gold embroidery
      const pad = scale * 0.14;
      ctx.fillStyle = '#99242d';
      ctx.fillRect(sx + pad, sy - 0.5, scale - pad * 2, size + 0.5);
      ctx.fillStyle = '#7d1b23';
      ctx.fillRect(sx + pad + scale * 0.06, sy - 0.5, scale - (pad + scale * 0.06) * 2, size + 0.5);
      ctx.fillStyle = '#ecc24d';
      ctx.fillRect(sx + pad + scale * 0.02, sy - 0.5, Math.max(1.5, scale * 0.04), size + 0.5);
      ctx.fillRect(sx + scale - pad - scale * 0.06, sy - 0.5, Math.max(1.5, scale * 0.04), size + 0.5);

      // Gold heraldic diamond stitch along center of carpet
      ctx.fillStyle = 'rgba(242, 206, 102, 0.62)';
      ctx.beginPath();
      ctx.moveTo(sx + scale * 0.5, sy + scale * 0.25);
      ctx.lineTo(sx + scale * 0.62, sy + scale * 0.5);
      ctx.lineTo(sx + scale * 0.5, sy + scale * 0.75);
      ctx.lineTo(sx + scale * 0.38, sy + scale * 0.5);
      ctx.closePath();
      ctx.fill();

      // Fringed gold tassel end at southern termination of the carpet
      const sCarpet = engine.getTile(tx, ty + 1).floor === 'carpet';
      if (!sCarpet) {
        ctx.fillStyle = '#f0cc5c';
        for (let i = 0; i < 6; i++) {
          ctx.fillRect(sx + pad + scale * 0.04 + i * scale * 0.11, sy + scale - scale * 0.08, scale * 0.06, scale * 0.11);
        }
      }
    }
    return;
  }

  // Alun-Alun Event Plaza: warm sunlit mosaic sandstone courtyard
  ctx.fillStyle = checker ? '#e5d6b5' : '#d8c69f';
  ctx.fillRect(sx, sy, size, size);

  ctx.strokeStyle = 'rgba(138, 110, 68, 0.22)';
  ctx.lineWidth = Math.max(1, scale * 0.022);
  ctx.strokeRect(sx + 0.5, sy + 0.5, scale - 1, scale - 1);

  // Subtle decorative brick inlay
  ctx.fillStyle = checker ? 'rgba(196, 166, 112, 0.24)' : 'rgba(168, 134, 86, 0.2)';
  ctx.fillRect(sx + scale * 0.12, sy + scale * 0.12, scale * 0.32, scale * 0.32);
  ctx.fillRect(sx + scale * 0.56, sy + scale * 0.56, scale * 0.32, scale * 0.32);

  // Border frame along outer edges of the Alun-Alun
  const nF = hasFloor(tx, ty - 1);
  const sF = hasFloor(tx, ty + 1);
  const wF = hasFloor(tx - 1, ty);
  const eF = hasFloor(tx + 1, ty);
  const edge = Math.max(2.2, scale * 0.085);
  ctx.fillStyle = '#9e845c';
  if (!nF) ctx.fillRect(sx, sy, size, edge);
  if (!sF) {
    ctx.fillRect(sx, sy + scale - edge, size, edge + 1);
    ctx.fillStyle = 'rgba(20, 18, 12, 0.18)';
    ctx.fillRect(sx, sy + scale, size, Math.max(1.8, scale * 0.06));
  }
  ctx.fillStyle = '#9e845c';
  if (!wF) ctx.fillRect(sx, sy, edge, size);
  if (!eF) ctx.fillRect(sx + scale - edge, sy, edge + 1, size);
}

function drawPlazaCenterpiece(
  ctx: CanvasRenderingContext2D,
  engine: KingdomEngine,
  scale: number,
  t: number,
) {
  const pcx = (engine.plazaCenter.x + 0.5 - engine.camX) * scale;
  const pcy = (engine.plazaCenter.y + 0.5 - engine.camY) * scale;
  const evtKind = engine.activeEvent?.kind;
  const isPlazaEvent =
    evtKind === 'festival' ||
    evtKind === 'plaza_feast' ||
    evtKind === 'royal_tribute' ||
    evtKind === 'royal_parade' ||
    evtKind === 'royal_assembly' ||
    evtKind === 'bard_troupe' ||
    evtKind === 'royal_tournament' ||
    evtKind === 'sacred_blessing' ||
    evtKind === 'heroic_awakening';

  ctx.save();
  // Carved royal sun/compass medallion inset into the Alun-Alun floor
  const rOuter = scale * 1.48;
  ctx.strokeStyle = isPlazaEvent ? 'rgba(218, 165, 32, 0.72)' : 'rgba(156, 122, 62, 0.45)';
  ctx.lineWidth = Math.max(2, scale * 0.07);
  ctx.beginPath();
  ctx.arc(pcx, pcy, rOuter, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(232, 206, 146, 0.35)';
  ctx.beginPath();
  ctx.arc(pcx, pcy, rOuter * 0.88, 0, Math.PI * 2);
  ctx.fill();

  // 8-point compass star etched in stone & muted gold
  ctx.fillStyle = isPlazaEvent ? 'rgba(220, 174, 52, 0.58)' : 'rgba(164, 128, 64, 0.32)';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8 + (isPlazaEvent ? Math.sin(t * 0.6) * 0.03 : 0);
    const rad = i % 2 === 0 ? rOuter * 0.82 : rOuter * 0.32;
    const px = pcx + Math.cos(a) * rad;
    const py = pcy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#c89b32';
  ctx.lineWidth = Math.max(1.4, scale * 0.04);
  ctx.beginPath();
  ctx.arc(pcx, pcy, scale * 0.28, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle celebratory golden glow ring during active public events
  if (isPlazaEvent) {
    const pulse = 0.55 + Math.sin(t * 3.2) * 0.25;
    const accent = engine.activeEvent?.accentColor ?? '#e5a922';
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.36 * pulse;
    ctx.lineWidth = Math.max(2, scale * 0.08);
    ctx.beginPath();
    ctx.arc(pcx, pcy, rOuter + scale * (0.15 + Math.sin(t * 2.4) * 0.08), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Faint ceremonial golden lineup guide dots during royal tribute / parade / salute
  const isCeremony =
    evtKind === 'royal_tribute' ||
    evtKind === 'royal_parade' ||
    engine.npcs.some((n) => n.intent === 'salute_line' && (n.saluteTimer ?? 0) > 0);
  if (isCeremony) {
    const palace = engine.buildings.find((b) => b.kind === 'palace') ?? engine.buildings.find((b) => b.kind === 'hall');
    const centerX = (palace ? palace.tx : 0) + 0.5;
    const startY = (palace ? palace.ty : -5) + 1.5;
    const rows = Math.max(6, Math.min(10, Math.ceil(engine.npcs.filter((n) => !n.isVisitor).length / 2)));
    const pulse = 0.45 + 0.3 * Math.sin(t * 3.6);
    ctx.fillStyle = `rgba(224, 178, 56, ${pulse.toFixed(2)})`;
    for (let r = 0; r < rows; r++) {
      for (const side of [-1, 1]) {
        const dx = (centerX + side * 1.22 - engine.camX) * scale;
        const dy = (startY + r * 0.72 - engine.camY) * scale;
        ctx.beginPath();
        ctx.ellipse(dx, dy + scale * 0.04, scale * 0.16, scale * 0.075, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

function drawWall(ctx: CanvasRenderingContext2D, sx: number, sy: number, scale: number) {
  ctx.fillStyle = 'rgba(20, 22, 18, 0.28)';
  ctx.fillRect(sx + 2, sy + scale * 0.72, scale - 4, scale * 0.22);
  ctx.fillStyle = '#8b9094';
  ctx.fillRect(sx + 1, sy + scale * 0.22, scale - 2, scale * 0.6);
  ctx.fillStyle = '#adb3b8';
  ctx.fillRect(sx + 1, sy + scale * 0.14, scale * 0.26, scale * 0.16);
  ctx.fillRect(sx + scale * 0.37, sy + scale * 0.14, scale * 0.26, scale * 0.16);
  ctx.fillRect(sx + scale * 0.73, sy + scale * 0.14, scale * 0.26, scale * 0.16);
  ctx.fillStyle = '#62676b';
  ctx.fillRect(sx + 1, sy + scale * 0.7, scale - 2, scale * 0.12);
}

function drawTorch(ctx: CanvasRenderingContext2D, sx: number, sy: number, scale: number, t: number) {
  const cx = sx + scale * 0.5;
  const baseY = sy + scale * 0.78;
  const flick = Math.sin(t * 9.5 + sx * 0.13 + sy * 0.11);

  // Soft ground shadow
  ctx.fillStyle = 'rgba(20, 18, 12, 0.26)';
  ctx.beginPath();
  ctx.ellipse(cx, baseY + scale * 0.02, Math.max(1, scale * 0.14), Math.max(0.8, scale * 0.06), 0, 0, Math.PI * 2);
  ctx.fill();

  // Wrought-iron lantern post & stone base
  ctx.fillStyle = '#696e73';
  ctx.fillRect(cx - scale * 0.11, baseY - scale * 0.1, scale * 0.22, scale * 0.1);
  ctx.fillStyle = '#3b332c';
  ctx.fillRect(cx - scale * 0.045, baseY - scale * 0.58, scale * 0.09, scale * 0.5);
  ctx.fillStyle = '#5c4b37';
  ctx.fillRect(cx - scale * 0.12, baseY - scale * 0.56, scale * 0.24, scale * 0.06);

  // Crisp white lantern glow (no yellow wash)
  const glowR = Math.max(2, scale * (0.24 + flick * 0.025));
  const glow = ctx.createRadialGradient(cx, baseY - scale * 0.65, 1, cx, baseY - scale * 0.65, glowR);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, baseY - scale * 0.65, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Animated flame tongue
  ctx.fillStyle = '#ff8a24';
  ctx.beginPath();
  ctx.moveTo(cx - scale * 0.08, baseY - scale * 0.56);
  ctx.quadraticCurveTo(cx + flick * scale * 0.05, baseY - scale * 0.84, cx + scale * 0.08, baseY - scale * 0.56);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fff08a';
  ctx.beginPath();
  ctx.arc(cx, baseY - scale * 0.61, Math.max(1, scale * 0.05), 0, Math.PI * 2);
  ctx.fill();
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  tile: TileData,
  sx: number,
  sy: number,
  scale: number,
  t: number,
) {
  const cx = sx + scale * 0.5;
  const baseY = sy + scale * 0.76;
  const sway = Math.sin(t * 1.9 + tile.x * 1.3 + tile.y * 0.8) * scale * 0.035;

  switch (tile.prop) {
    case 'tree_oak':
    case 'tree_swamp': {
      ctx.fillStyle = 'rgba(20, 30, 14, 0.26)';
      ctx.beginPath();
      ctx.ellipse(cx + scale * 0.06, baseY + scale * 0.04, scale * 0.3, scale * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#6e492a';
      ctx.fillRect(cx - scale * 0.07, baseY - scale * 0.28, scale * 0.14, scale * 0.3);
      ctx.fillStyle = tile.prop === 'tree_swamp' ? '#3f6944' : '#3d7033';
      ctx.beginPath();
      ctx.arc(cx + sway, baseY - scale * 0.44, scale * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = tile.prop === 'tree_swamp' ? '#588a59' : '#589444';
      ctx.beginPath();
      ctx.arc(cx - scale * 0.07 + sway, baseY - scale * 0.51, scale * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'tree_pine': {
      ctx.fillStyle = 'rgba(18, 28, 14, 0.25)';
      ctx.beginPath();
      ctx.ellipse(cx + 2, baseY + 2, scale * 0.25, scale * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5e3d24';
      ctx.fillRect(cx - scale * 0.06, baseY - scale * 0.2, scale * 0.12, scale * 0.22);
      ctx.fillStyle = '#2d5736';
      ctx.beginPath();
      ctx.moveTo(cx + sway, baseY - scale * 0.86);
      ctx.lineTo(cx - scale * 0.28, baseY - scale * 0.16);
      ctx.lineTo(cx + scale * 0.28, baseY - scale * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#3f7349';
      ctx.beginPath();
      ctx.moveTo(cx + sway, baseY - scale * 0.88);
      ctx.lineTo(cx - scale * 0.2, baseY - scale * 0.42);
      ctx.lineTo(cx + scale * 0.2, baseY - scale * 0.42);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'tree_palm': {
      ctx.fillStyle = 'rgba(50, 40, 18, 0.22)';
      ctx.beginPath();
      ctx.ellipse(cx + 4, baseY + 2, scale * 0.24, scale * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#8a6239';
      ctx.lineWidth = Math.max(3, scale * 0.1);
      ctx.beginPath();
      ctx.moveTo(cx, baseY);
      ctx.quadraticCurveTo(cx + scale * 0.14, baseY - scale * 0.38, cx + sway + scale * 0.08, baseY - scale * 0.62);
      ctx.stroke();
      ctx.fillStyle = '#5b9440';
      const topX = cx + sway + scale * 0.08;
      const topY = baseY - scale * 0.62;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + 0.4;
        ctx.beginPath();
        ctx.ellipse(topX + Math.cos(a) * scale * 0.18, topY + Math.sin(a) * scale * 0.11, scale * 0.22, scale * 0.07, a, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'rock':
    case 'ore_gold': {
      ctx.fillStyle = 'rgba(20, 20, 20, 0.24)';
      ctx.beginPath();
      ctx.ellipse(cx, baseY, scale * 0.28, scale * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7c8287';
      drawRoundRect(ctx, cx - scale * 0.26, baseY - scale * 0.38, scale * 0.52, scale * 0.38, scale * 0.12);
      ctx.fill();
      ctx.fillStyle = '#a2a8ad';
      drawRoundRect(ctx, cx - scale * 0.2, baseY - scale * 0.34, scale * 0.3, scale * 0.16, scale * 0.08);
      ctx.fill();
      if (tile.prop === 'ore_gold') {
        const shine = 0.75 + Math.sin(t * 4 + tile.x) * 0.25;
        ctx.fillStyle = `rgba(245, 198, 56, ${shine})`;
        ctx.fillRect(cx - scale * 0.12, baseY - scale * 0.2, scale * 0.11, scale * 0.09);
        ctx.fillRect(cx + scale * 0.04, baseY - scale * 0.3, scale * 0.1, scale * 0.09);
        ctx.fillRect(cx + scale * 0.02, baseY - scale * 0.14, scale * 0.08, scale * 0.08);
      }
      break;
    }
    case 'ruin': {
      ctx.fillStyle = '#8b8373';
      ctx.fillRect(cx - scale * 0.24, baseY - scale * 0.42, scale * 0.48, scale * 0.42);
      ctx.fillStyle = '#b5ab98';
      ctx.fillRect(cx - scale * 0.24, baseY - scale * 0.48, scale * 0.2, scale * 0.14);
      ctx.fillRect(cx + scale * 0.04, baseY - scale * 0.34, scale * 0.18, scale * 0.08);
      ctx.fillStyle = '#e8b938';
      ctx.fillRect(cx - scale * 0.07, baseY - scale * 0.2, scale * 0.14, scale * 0.12);
      break;
    }
    case 'berry': {
      ctx.fillStyle = '#3f6e33';
      ctx.beginPath();
      ctx.arc(cx, baseY - scale * 0.14, scale * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d94545';
      ctx.beginPath();
      ctx.arc(cx - scale * 0.08, baseY - scale * 0.18, scale * 0.055, 0, Math.PI * 2);
      ctx.arc(cx + scale * 0.07, baseY - scale * 0.14, scale * 0.055, 0, Math.PI * 2);
      ctx.arc(cx, baseY - scale * 0.07, scale * 0.05, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'wheat_wild': {
      ctx.strokeStyle = '#d9b54a';
      ctx.lineWidth = Math.max(2, scale * 0.055);
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * scale * 0.13, baseY);
        ctx.lineTo(cx + i * scale * 0.13 + sway, baseY - scale * 0.34);
        ctx.stroke();
      }
      break;
    }
    case 'flower': {
      ctx.fillStyle = tile.variant > 0.5 ? '#f5df78' : '#e8958a';
      ctx.beginPath();
      ctx.arc(cx - scale * 0.1, baseY - scale * 0.1, scale * 0.065, 0, Math.PI * 2);
      ctx.arc(cx + scale * 0.12, baseY - scale * 0.16, scale * 0.055, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'cactus': {
      ctx.fillStyle = '#4c8044';
      drawRoundRect(ctx, cx - scale * 0.09, baseY - scale * 0.46, scale * 0.18, scale * 0.46, scale * 0.08);
      ctx.fill();
      drawRoundRect(ctx, cx - scale * 0.22, baseY - scale * 0.32, scale * 0.14, scale * 0.09, scale * 0.04);
      ctx.fill();
      break;
    }
    case 'reeds': {
      ctx.strokeStyle = '#8b9950';
      ctx.lineWidth = Math.max(1.8, scale * 0.045);
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * scale * 0.12, baseY);
        ctx.lineTo(cx + i * scale * 0.1 + sway * 1.2, baseY - scale * 0.32);
        ctx.stroke();
      }
      break;
    }
  }
}

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  sx: number,
  sy: number,
  scale: number,
  t: number,
  night: boolean,
) {
  ctx.save();
  const cx = sx + scale * 0.5;
  const cy = sy + scale * 0.85;
  ctx.translate(cx, cy);
  const pop = b.popScale < 1 ? 0.85 + Math.sin(b.popScale * Math.PI) * 0.25 : 1;
  ctx.scale(pop * b.popScale, pop * b.popScale);
  ctx.translate(-cx, -cy);

  // Poor NPC house / wild shack: intentionally crooked, patchy thatch
  if (b.kind === 'wild_shack' || b.kind === 'npc_house_poor') {
    ctx.save();
    ctx.translate(cx, sy + scale * 0.56);
    ctx.rotate(b.rotation % 2 === 0 ? -0.055 : 0.06);
    ctx.translate(-cx, -(sy + scale * 0.56));

    ctx.fillStyle = 'rgba(20, 18, 12, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx + 2, sy + scale * 0.78, scale * 0.36, scale * 0.16, 0.08, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#997a54';
    ctx.fillRect(sx + scale * 0.2, sy + scale * 0.42, scale * 0.6, scale * 0.38);
    ctx.fillStyle = '#7d603e';
    ctx.fillRect(sx + scale * 0.32, sy + scale * 0.46, scale * 0.18, scale * 0.34);
    ctx.fillRect(sx + scale * 0.58, sy + scale * 0.44, scale * 0.14, scale * 0.36);

    ctx.fillStyle = '#3d2c1b';
    ctx.fillRect(sx + scale * 0.44, sy + scale * 0.57, scale * 0.16, scale * 0.23);

    ctx.fillStyle = '#735a38';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.12, sy + scale * 0.46);
    ctx.lineTo(sx + scale * 0.46, sy + scale * 0.16);
    ctx.lineTo(sx + scale * 0.9, sy + scale * 0.48);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#8f7349';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.45, sy + scale * 0.22);
    ctx.lineTo(sx + scale * 0.78, sy + scale * 0.44);
    ctx.lineTo(sx + scale * 0.54, sy + scale * 0.44);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#4f3a24';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.2, sy + scale * 0.5);
    ctx.lineTo(sx + scale * 0.1, sy + scale * 0.72);
    ctx.stroke();

    ctx.restore();
    ctx.restore();
    return;
  }

  // Player-built crisp kingdom buildings — support 4 rotations!
  const rot = b.rotation ?? 0;
  const flipX = rot === 1 || rot === 2 ? -1 : 1;
  const sideMode = rot === 1 || rot === 3;

  // Drop shadow
  ctx.fillStyle = 'rgba(20, 22, 16, 0.28)';
  drawRoundRect(ctx, sx + scale * 0.08, sy + scale * 0.56, scale * 0.88, scale * 0.36, scale * 0.1);
  ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(flipX, 1);
  ctx.translate(-cx, -cy);

  const winColor = night ? '#ffd87a' : '#4a3d31';

  if (b.kind === 'hall') {
    ctx.fillStyle = '#ddd3be';
    ctx.fillRect(sx + scale * 0.04, sy + scale * 0.22, scale * 0.92, scale * 0.62);
    ctx.fillStyle = '#634329';
    ctx.fillRect(sx + scale * 0.04, sy + scale * 0.22, scale * 0.08, scale * 0.62);
    ctx.fillRect(sx + scale * 0.88, sy + scale * 0.22, scale * 0.08, scale * 0.62);
    ctx.fillStyle = b.roofColor;
    ctx.beginPath();
    ctx.moveTo(sx - scale * 0.06, sy + scale * 0.28);
    ctx.lineTo(cx, sy - scale * 0.28);
    ctx.lineTo(sx + scale * 1.06, sy + scale * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = b.trimColor;
    ctx.fillRect(sx - scale * 0.04, sy + scale * 0.26, scale * 1.08, scale * 0.06);
    ctx.fillStyle = '#5c4128';
    ctx.fillRect(cx - 1.5, sy - scale * 0.56, 3, scale * 0.32);
    ctx.fillStyle = b.bannerColor;
    ctx.beginPath();
    ctx.moveTo(cx + 1, sy - scale * 0.55);
    ctx.lineTo(cx + scale * 0.26 + Math.sin(t * 4) * 2, sy - scale * 0.46);
    ctx.lineTo(cx + 1, sy - scale * 0.37);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4f331d';
    drawRoundRect(ctx, cx - scale * 0.13, sy + scale * 0.54, scale * 0.26, scale * 0.3, scale * 0.1);
    ctx.fill();
    ctx.fillStyle = winColor;
    ctx.fillRect(sx + scale * 0.18, sy + scale * 0.44, scale * 0.14, scale * 0.16);
    ctx.fillRect(sx + scale * 0.68, sy + scale * 0.44, scale * 0.14, scale * 0.16);
  } else if (b.kind === 'market') {
    ctx.fillStyle = '#d4c3a3';
    ctx.fillRect(sx + scale * 0.1, sy + scale * 0.46, scale * 0.8, scale * 0.38);
    ctx.fillStyle = '#734b2a';
    ctx.fillRect(sx + scale * 0.1, sy + scale * 0.18, scale * 0.08, scale * 0.64);
    ctx.fillRect(sx + scale * 0.82, sy + scale * 0.18, scale * 0.08, scale * 0.64);
    const stripes = 5;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? b.roofColor : '#f5ebd3';
      ctx.fillRect(sx + scale * (0.04 + (i * 0.92) / stripes), sy + scale * (sideMode ? 0.08 : 0.12), (scale * 0.92) / stripes + 0.5, scale * 0.22);
    }
    ctx.fillStyle = '#d49a24';
    ctx.fillRect(sx + scale * 0.24, sy + scale * 0.54, scale * 0.16, scale * 0.16);
    ctx.fillStyle = '#6da644';
    ctx.fillRect(sx + scale * 0.48, sy + scale * 0.56, scale * 0.15, scale * 0.14);
    ctx.fillStyle = '#8b9296';
    ctx.fillRect(sx + scale * 0.66, sy + scale * 0.58, scale * 0.13, scale * 0.12);
  } else if (b.kind === 'farm') {
    ctx.fillStyle = '#755331';
    drawRoundRect(ctx, sx + scale * 0.06, sy + scale * 0.14, scale * 0.88, scale * 0.72, scale * 0.08);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#7bb045' : '#e0b94b';
      if (sideMode) {
        ctx.fillRect(sx + scale * (0.18 + i * 0.18), sy + scale * 0.2, scale * 0.08, scale * 0.6);
      } else {
        ctx.fillRect(sx + scale * 0.14, sy + scale * (0.24 + i * 0.15), scale * 0.72, scale * 0.075);
      }
    }
    ctx.fillStyle = '#996e40';
    ctx.fillRect(sx + scale * 0.04, sy + scale * 0.1, scale * 0.08, scale * 0.16);
    ctx.fillRect(sx + scale * 0.88, sy + scale * 0.1, scale * 0.08, scale * 0.16);
  } else if (b.kind === 'palace') {
    // Grand Istana Singgasana: crimson & gold multi-turret castle with red carpet entry
    ctx.fillStyle = '#efe8d5';
    ctx.fillRect(sx - scale * 0.08, sy + scale * 0.08, scale * 1.16, scale * 0.76);
    // Side towers
    ctx.fillStyle = '#ded4bc';
    ctx.fillRect(sx - scale * 0.14, sy - scale * 0.22, scale * 0.28, scale * 1.06);
    ctx.fillRect(sx + scale * 0.86, sy - scale * 0.22, scale * 0.28, scale * 1.06);
    // Side spire roofs
    ctx.fillStyle = b.roofColor;
    ctx.beginPath();
    ctx.moveTo(sx - scale * 0.2, sy - scale * 0.2);
    ctx.lineTo(sx, sy - scale * 0.62);
    ctx.lineTo(sx + scale * 0.2, sy - scale * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.8, sy - scale * 0.2);
    ctx.lineTo(sx + scale, sy - scale * 0.62);
    ctx.lineTo(sx + scale * 1.2, sy - scale * 0.2);
    ctx.closePath();
    ctx.fill();
    // Center royal dome / roof
    ctx.fillStyle = '#9c3232';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.08, sy + scale * 0.12);
    ctx.lineTo(cx, sy - scale * 0.5);
    ctx.lineTo(sx + scale * 0.92, sy + scale * 0.12);
    ctx.closePath();
    ctx.fill();
    // Gold crown finial + fluttering banner
    ctx.fillStyle = '#ebc24b';
    ctx.fillRect(cx - scale * 0.04, sy - scale * 0.74, scale * 0.08, scale * 0.26);
    ctx.beginPath();
    ctx.moveTo(cx + scale * 0.04, sy - scale * 0.72);
    ctx.lineTo(cx + scale * 0.3 + Math.sin(t * 4.2) * 2.5, sy - scale * 0.62);
    ctx.lineTo(cx + scale * 0.04, sy - scale * 0.52);
    ctx.closePath();
    ctx.fill();
    // Arched gold portal + red carpet steps
    ctx.fillStyle = '#4a211d';
    drawRoundRect(ctx, cx - scale * 0.16, sy + scale * 0.44, scale * 0.32, scale * 0.4, scale * 0.14);
    ctx.fill();
    ctx.strokeStyle = '#ebc24b';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#b83232';
    ctx.fillRect(cx - scale * 0.12, sy + scale * 0.78, scale * 0.24, scale * 0.16);
    // Warm sunlit arched windows
    ctx.fillStyle = night ? '#ffe38a' : '#f2d37a';
    ctx.fillRect(sx + scale * 0.2, sy + scale * 0.32, scale * 0.13, scale * 0.2);
    ctx.fillRect(sx + scale * 0.67, sy + scale * 0.32, scale * 0.13, scale * 0.2);
    ctx.fillRect(sx - scale * 0.05, sy + scale * 0.08, scale * 0.1, scale * 0.16);
    ctx.fillRect(sx + scale * 0.95, sy + scale * 0.08, scale * 0.1, scale * 0.16);
  } else if (b.kind === 'temple') {
    // Sacred White & Gold Kuil Suci
    ctx.fillStyle = '#f2ede0';
    ctx.fillRect(sx + scale * 0.1, sy + scale * 0.28, scale * 0.8, scale * 0.56);
    // Columns
    ctx.fillStyle = '#d9cfb6';
    ctx.fillRect(sx + scale * 0.14, sy + scale * 0.28, scale * 0.08, scale * 0.56);
    ctx.fillRect(sx + scale * 0.78, sy + scale * 0.28, scale * 0.08, scale * 0.56);
    // Golden dome
    ctx.fillStyle = '#e0b84b';
    ctx.beginPath();
    ctx.arc(cx, sy + scale * 0.26, Math.max(2, scale * 0.34), Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#b88f28';
    ctx.fillRect(sx + scale * 0.08, sy + scale * 0.24, scale * 0.84, scale * 0.08);
    // Radiant golden spire
    ctx.fillStyle = '#f7dd77';
    ctx.fillRect(cx - scale * 0.025, sy - scale * 0.34, scale * 0.05, scale * 0.28);
    ctx.fillRect(cx - scale * 0.11, sy - scale * 0.22, scale * 0.22, scale * 0.05);
    // Door
    ctx.fillStyle = '#8c6d32';
    drawRoundRect(ctx, cx - scale * 0.12, sy + scale * 0.5, scale * 0.24, scale * 0.34, scale * 0.1);
    ctx.fill();
    if (night) {
      ctx.fillStyle = '#fff0b3';
      ctx.beginPath();
      ctx.arc(cx, sy + scale * 0.42, Math.max(1.5, scale * 0.06), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (b.kind === 'guild') {
    // Serikat Petualang: cobalt timber hall with crossed sword crest
    ctx.fillStyle = '#dfd5c0';
    ctx.fillRect(sx + scale * 0.08, sy + scale * 0.28, scale * 0.84, scale * 0.56);
    ctx.fillStyle = '#2d577a';
    ctx.beginPath();
    ctx.moveTo(sx - scale * 0.02, sy + scale * 0.32);
    ctx.lineTo(cx, sy - scale * 0.16);
    ctx.lineTo(sx + scale * 1.02, sy + scale * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f0b842';
    ctx.fillRect(sx + scale * 0.02, sy + scale * 0.29, scale * 0.96, scale * 0.05);
    // Crossed gold crest medallion
    ctx.fillStyle = '#1b354d';
    ctx.beginPath();
    ctx.arc(cx, sy + scale * 0.12, Math.max(2, scale * 0.12), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f0b842';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - scale * 0.07, sy + scale * 0.05);
    ctx.lineTo(cx + scale * 0.07, sy + scale * 0.19);
    ctx.moveTo(cx + scale * 0.07, sy + scale * 0.05);
    ctx.lineTo(cx - scale * 0.07, sy + scale * 0.19);
    ctx.stroke();
    ctx.fillStyle = '#5c3b21';
    ctx.fillRect(cx - scale * 0.11, sy + scale * 0.54, scale * 0.22, scale * 0.3);
    ctx.fillStyle = winColor;
    ctx.fillRect(sx + scale * 0.18, sy + scale * 0.46, scale * 0.13, scale * 0.15);
    ctx.fillRect(sx + scale * 0.69, sy + scale * 0.46, scale * 0.13, scale * 0.15);
  } else if (b.kind === 'barracks') {
    // Barak Ksatria: fortified stone keep with battlements & crimson banner
    ctx.fillStyle = '#8b8f94';
    ctx.fillRect(sx + scale * 0.06, sy + scale * 0.18, scale * 0.88, scale * 0.66);
    ctx.fillStyle = '#6b6f73';
    ctx.fillRect(sx + scale * 0.06, sy + scale * 0.62, scale * 0.88, scale * 0.22);
    // Battlements
    ctx.fillStyle = '#a7acb0';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(sx + scale * (0.06 + i * 0.24), sy + scale * 0.06, scale * 0.16, scale * 0.14);
    }
    // Crimson shield banner
    ctx.fillStyle = '#8c2d2d';
    ctx.fillRect(sx + scale * 0.16, sy + scale * 0.26, scale * 0.14, scale * 0.28);
    ctx.fillRect(sx + scale * 0.7, sy + scale * 0.26, scale * 0.14, scale * 0.28);
    ctx.fillStyle = '#d4a63a';
    ctx.fillRect(sx + scale * 0.21, sy + scale * 0.32, scale * 0.04, scale * 0.12);
    ctx.fillRect(sx + scale * 0.75, sy + scale * 0.32, scale * 0.04, scale * 0.12);
    // Iron gate
    ctx.fillStyle = '#362e29';
    drawRoundRect(ctx, cx - scale * 0.14, sy + scale * 0.5, scale * 0.28, scale * 0.34, scale * 0.1);
    ctx.fill();
  } else if (b.kind === 'library') {
    // Pustaka Agung: slate domed observatory with glowing scholars window
    ctx.fillStyle = '#dfd8c7';
    ctx.fillRect(sx + scale * 0.1, sy + scale * 0.32, scale * 0.8, scale * 0.52);
    ctx.fillStyle = '#485470';
    ctx.beginPath();
    ctx.arc(cx, sy + scale * 0.32, Math.max(2, scale * 0.4), Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#7eb2d6';
    ctx.beginPath();
    ctx.arc(cx, sy + scale * 0.16, Math.max(1.5, scale * 0.09), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5c4128';
    ctx.fillRect(cx - scale * 0.1, sy + scale * 0.56, scale * 0.2, scale * 0.28);
    ctx.fillStyle = '#d49a24';
    ctx.fillRect(sx + scale * 0.18, sy + scale * 0.46, scale * 0.14, scale * 0.18);
    ctx.fillRect(sx + scale * 0.68, sy + scale * 0.46, scale * 0.14, scale * 0.18);
  } else if (b.kind === 'inn') {
    // Penginapan: cozy lantern-lit tavern with warm amber roof
    ctx.fillStyle = '#e8dcc0';
    ctx.fillRect(sx + scale * 0.08, sy + scale * 0.3, scale * 0.84, scale * 0.54);
    ctx.fillStyle = '#a66530';
    ctx.beginPath();
    ctx.moveTo(sx, sy + scale * 0.34);
    ctx.lineTo(cx, sy - scale * 0.08);
    ctx.lineTo(sx + scale, sy + scale * 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f2ca6b';
    ctx.beginPath();
    ctx.arc(sx + scale * 0.24, sy + scale * 0.52, Math.max(1.5, scale * 0.07), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5c3b21';
    ctx.fillRect(cx - scale * 0.1, sy + scale * 0.54, scale * 0.2, scale * 0.3);
    ctx.fillStyle = '#ffd97a';
    ctx.fillRect(sx + scale * 0.66, sy + scale * 0.48, scale * 0.14, scale * 0.15);
  } else if (b.kind === 'npc_house_rich') {
    // Rich NPC mansion: grand teal-tiled two-story home with gold trim & flower box
    ctx.fillStyle = '#f2ece0';
    ctx.fillRect(sx + scale * 0.06, sy + scale * 0.2, scale * 0.88, scale * 0.64);
    ctx.fillStyle = '#2d6375';
    ctx.beginPath();
    ctx.moveTo(sx - scale * 0.04, sy + scale * 0.24);
    ctx.lineTo(cx, sy - scale * 0.2);
    ctx.lineTo(sx + scale * 1.04, sy + scale * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ebc452';
    ctx.fillRect(sx, sy + scale * 0.22, scale, scale * 0.055);
    ctx.fillRect(cx - scale * 0.05, sy - scale * 0.26, scale * 0.1, scale * 0.08);
    ctx.fillStyle = '#4f331d';
    drawRoundRect(ctx, cx - scale * 0.11, sy + scale * 0.54, scale * 0.22, scale * 0.3, scale * 0.08);
    ctx.fill();
    ctx.fillStyle = night ? '#ffe38a' : '#7398ad';
    ctx.fillRect(sx + scale * 0.16, sy + scale * 0.34, scale * 0.14, scale * 0.15);
    ctx.fillRect(sx + scale * 0.7, sy + scale * 0.34, scale * 0.14, scale * 0.15);
    // Tiny garden hedge
    ctx.fillStyle = '#4e8a42';
    ctx.fillRect(sx + scale * 0.1, sy + scale * 0.76, scale * 0.2, scale * 0.08);
    ctx.fillRect(sx + scale * 0.7, sy + scale * 0.76, scale * 0.2, scale * 0.08);
  } else if (b.kind === 'npc_house_normal') {
    // Normal NPC cottage: neat clay & timber home
    ctx.fillStyle = '#e3d5bc';
    ctx.fillRect(sx + scale * 0.14, sy + scale * 0.36, scale * 0.72, scale * 0.48);
    ctx.fillStyle = '#9c6239';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.06, sy + scale * 0.4);
    ctx.lineTo(cx, sy + scale * 0.02);
    ctx.lineTo(sx + scale * 0.94, sy + scale * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5c381f';
    ctx.fillRect(cx - scale * 0.09, sy + scale * 0.58, scale * 0.18, scale * 0.26);
    ctx.fillStyle = winColor;
    ctx.fillRect(sx + scale * 0.22, sy + scale * 0.5, scale * 0.12, scale * 0.13);
  } else if (b.kind === 'tower') {
    ctx.fillStyle = '#9ca1a4';
    ctx.fillRect(sx + scale * 0.26, sy - scale * 0.04, scale * 0.48, scale * 0.88);
    ctx.fillStyle = '#797e82';
    ctx.fillRect(sx + scale * 0.26, sy + scale * 0.64, scale * 0.48, scale * 0.2);
    ctx.fillStyle = b.roofColor;
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.16, sy - scale * 0.02);
    ctx.lineTo(cx, sy - scale * 0.56);
    ctx.lineTo(sx + scale * 0.84, sy - scale * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe082';
    ctx.fillRect(cx - scale * 0.09, sy + scale * 0.14, scale * 0.18, scale * 0.22);
  } else if (b.kind === 'manor') {
    // Grand two-wing aristocratic manor with dormer roof & gold balcony
    ctx.fillStyle = '#f2e8d2';
    ctx.fillRect(sx + scale * 0.02, sy + scale * 0.18, scale * 0.96, scale * 0.66);
    ctx.fillStyle = '#dfd0b2';
    ctx.fillRect(sx + scale * 0.02, sy + scale * 0.5, scale * 0.96, scale * 0.06);
    ctx.fillStyle = b.roofColor;
    ctx.beginPath();
    ctx.moveTo(sx - scale * 0.06, sy + scale * 0.22);
    ctx.lineTo(cx, sy - scale * 0.22);
    ctx.lineTo(sx + scale * 1.06, sy + scale * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = b.trimColor;
    ctx.fillRect(sx - scale * 0.04, sy + scale * 0.19, scale * 1.08, scale * 0.055);
    // Dormer window
    ctx.fillStyle = '#f2e8d2';
    ctx.fillRect(cx - scale * 0.12, sy - scale * 0.02, scale * 0.24, scale * 0.2);
    ctx.fillStyle = '#d9b24c';
    ctx.fillRect(cx - scale * 0.2, sy + scale * 0.44, scale * 0.4, scale * 0.05);
    ctx.fillStyle = '#52341e';
    drawRoundRect(ctx, cx - scale * 0.12, sy + scale * 0.54, scale * 0.24, scale * 0.3, scale * 0.08);
    ctx.fill();
    ctx.fillStyle = night ? '#ffe38a' : '#648599';
    ctx.fillRect(sx + scale * 0.14, sy + scale * 0.3, scale * 0.14, scale * 0.16);
    ctx.fillRect(sx + scale * 0.72, sy + scale * 0.3, scale * 0.14, scale * 0.16);
    ctx.fillRect(sx + scale * 0.14, sy + scale * 0.58, scale * 0.14, scale * 0.16);
    ctx.fillRect(sx + scale * 0.72, sy + scale * 0.58, scale * 0.14, scale * 0.16);
  } else if (b.kind === 'mine_gold') {
    // Timbered mine entrance dug into dark rocky hill with gleaming gold veins
    ctx.fillStyle = '#6f7378';
    drawRoundRect(ctx, sx + scale * 0.04, sy + scale * 0.08, scale * 0.92, scale * 0.76, scale * 0.24);
    ctx.fill();
    ctx.fillStyle = '#241e1a';
    drawRoundRect(ctx, cx - scale * 0.26, sy + scale * 0.34, scale * 0.52, scale * 0.5, scale * 0.16);
    ctx.fill();
    // Timber frame beams
    ctx.fillStyle = '#855830';
    ctx.fillRect(cx - scale * 0.31, sy + scale * 0.3, scale * 0.09, scale * 0.54);
    ctx.fillRect(cx + scale * 0.22, sy + scale * 0.3, scale * 0.09, scale * 0.54);
    ctx.fillRect(cx - scale * 0.34, sy + scale * 0.26, scale * 0.68, scale * 0.09);
    // Gleaming gold specks
    const gleam = 0.72 + Math.sin(t * 4.5 + b.tx) * 0.28;
    ctx.fillStyle = `rgba(245, 200, 56, ${gleam})`;
    ctx.fillRect(sx + scale * 0.16, sy + scale * 0.24, scale * 0.1, scale * 0.08);
    ctx.fillRect(sx + scale * 0.74, sy + scale * 0.28, scale * 0.1, scale * 0.08);
    // Little mine rail & gold cart
    ctx.fillStyle = '#4e4b48';
    ctx.fillRect(cx - scale * 0.16, sy + scale * 0.64, scale * 0.32, scale * 0.16);
    ctx.fillStyle = '#f2c138';
    ctx.fillRect(cx - scale * 0.12, sy + scale * 0.58, scale * 0.24, scale * 0.08);
  } else if (b.kind === 'windmill') {
    // Tapered cream windmill tower with continuously spinning wooden sails
    ctx.fillStyle = '#e6d8bc';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.22, sy + scale * 0.84);
    ctx.lineTo(sx + scale * 0.3, sy + scale * 0.08);
    ctx.lineTo(sx + scale * 0.7, sy + scale * 0.08);
    ctx.lineTo(sx + scale * 0.78, sy + scale * 0.84);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = b.roofColor;
    ctx.beginPath();
    ctx.arc(cx, sy + scale * 0.12, Math.max(2, scale * 0.22), Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#5c3b21';
    ctx.fillRect(cx - scale * 0.1, sy + scale * 0.6, scale * 0.2, scale * 0.24);
    // Rotating windmill sails
    const hubX = cx;
    const hubY = sy + scale * 0.16;
    ctx.save();
    ctx.translate(hubX, hubY);
    ctx.rotate(t * 1.15 + b.tx * 0.7);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#6e4926';
      ctx.fillRect(-scale * 0.025, 0, scale * 0.05, scale * 0.44);
      ctx.fillStyle = '#f7efda';
      ctx.fillRect(scale * 0.025, scale * 0.1, scale * 0.11, scale * 0.32);
      ctx.strokeStyle = '#b59a6e';
      ctx.lineWidth = 1;
      ctx.strokeRect(scale * 0.025, scale * 0.1, scale * 0.11, scale * 0.32);
    }
    ctx.fillStyle = '#4f351e';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1.5, scale * 0.06), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (b.kind === 'bakery') {
    // Cozy bakery with warm oven dome chimney & fragrant smoke puffs
    ctx.fillStyle = '#f0e2c6';
    ctx.fillRect(sx + scale * 0.1, sy + scale * 0.34, scale * 0.8, scale * 0.5);
    ctx.fillStyle = '#c45b35';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.02, sy + scale * 0.38);
    ctx.lineTo(cx, sy - scale * 0.04);
    ctx.lineTo(sx + scale * 0.98, sy + scale * 0.38);
    ctx.closePath();
    ctx.fill();
    // Brick chimney + positive-modulo puff
    ctx.fillStyle = '#8c4b34';
    ctx.fillRect(sx + scale * 0.68, sy + scale * 0.02, scale * 0.14, scale * 0.24);
    const puff = (((t * 0.7 + b.tx) % 1) + 1) % 1;
    ctx.fillStyle = `rgba(255, 248, 232, ${0.55 * (1 - puff)})`;
    ctx.beginPath();
    ctx.arc(sx + scale * 0.75 + Math.sin(t * 2 + b.tx) * 3, sy - puff * scale * 0.36, Math.max(0.5, scale * (0.065 + puff * 0.08)), 0, Math.PI * 2);
    ctx.fill();
    // Hanging golden loaf sign & glowing hearth window
    ctx.fillStyle = '#e8b64d';
    ctx.beginPath();
    ctx.ellipse(sx + scale * 0.26, sy + scale * 0.54, Math.max(1.5, scale * 0.09), Math.max(1, scale * 0.055), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffbc5e';
    ctx.fillRect(sx + scale * 0.62, sy + scale * 0.52, scale * 0.18, scale * 0.14);
    ctx.fillStyle = '#5c381f';
    drawRoundRect(ctx, cx - scale * 0.11, sy + scale * 0.56, scale * 0.22, scale * 0.28, scale * 0.08);
    ctx.fill();
  } else if (b.kind === 'dock') {
    // Timber harbor pier extending over water with a gently bobbing sailboat
    ctx.fillStyle = '#8f6032';
    ctx.fillRect(sx + scale * 0.04, sy + scale * 0.26, scale * 0.92, scale * 0.48);
    ctx.fillStyle = '#6b4522';
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(sx + scale * (0.1 + i * 0.18), sy + scale * 0.26, Math.max(1.5, scale * 0.04), scale * 0.48);
    }
    // Mooring posts
    ctx.fillStyle = '#4f3218';
    ctx.fillRect(sx + scale * 0.06, sy + scale * 0.18, scale * 0.1, scale * 0.62);
    ctx.fillRect(sx + scale * 0.84, sy + scale * 0.18, scale * 0.1, scale * 0.62);
    // Small white-sailed fishing boat bobbing alongside
    const bob = Math.sin(t * 2.4 + b.tx) * scale * 0.04;
    ctx.fillStyle = '#6e4020';
    ctx.beginPath();
    ctx.arc(cx, sy + scale * 0.84 + bob, Math.max(2, scale * 0.24), 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#f7f1e1';
    ctx.beginPath();
    ctx.moveTo(cx, sy + scale * 0.42 + bob);
    ctx.lineTo(cx + scale * 0.22, sy + scale * 0.72 + bob);
    ctx.lineTo(cx, sy + scale * 0.72 + bob);
    ctx.closePath();
    ctx.fill();
  } else if (b.kind === 'bank') {
    // Neoclassical treasury bank with white columns & gleaming gold coin dome
    ctx.fillStyle = '#ebe4d1';
    ctx.fillRect(sx + scale * 0.08, sy + scale * 0.28, scale * 0.84, scale * 0.56);
    ctx.fillStyle = '#c9be9f';
    ctx.fillRect(sx + scale * 0.04, sy + scale * 0.76, scale * 0.92, scale * 0.1);
    // Marble pillars
    ctx.fillStyle = '#f7f3e8';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(sx + scale * (0.14 + i * 0.21), sy + scale * 0.34, scale * 0.09, scale * 0.42);
    }
    // Triangular pediment
    ctx.fillStyle = '#2d4d42';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.02, sy + scale * 0.34);
    ctx.lineTo(cx, sy + scale * 0.02);
    ctx.lineTo(sx + scale * 0.98, sy + scale * 0.34);
    ctx.closePath();
    ctx.fill();
    // Gold coin emblem atop dome
    ctx.fillStyle = '#f0c43c';
    ctx.beginPath();
    ctx.arc(cx, sy + scale * 0.18, Math.max(2, scale * 0.11), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8c6914';
    ctx.fillRect(cx - scale * 0.02, sy + scale * 0.11, scale * 0.04, scale * 0.14);
  } else if (b.kind === 'alchemy') {
    // Mystic purple alchemy spire with floating glowing crystal orb
    ctx.fillStyle = '#d9cfe0';
    ctx.fillRect(sx + scale * 0.16, sy + scale * 0.24, scale * 0.68, scale * 0.6);
    ctx.fillStyle = '#5d328a';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.06, sy + scale * 0.28);
    ctx.lineTo(cx, sy - scale * 0.38);
    ctx.lineTo(sx + scale * 0.94, sy + scale * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c88cff';
    const orbY = sy - scale * 0.48 + Math.sin(t * 3.2 + b.tx) * scale * 0.05;
    ctx.beginPath();
    ctx.arc(cx, orbY, Math.max(2, scale * 0.11), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f0d9ff';
    ctx.beginPath();
    ctx.arc(cx - scale * 0.03, orbY - scale * 0.03, Math.max(1, scale * 0.04), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9a54e8';
    drawRoundRect(ctx, cx - scale * 0.12, sy + scale * 0.5, scale * 0.24, scale * 0.34, scale * 0.1);
    ctx.fill();
    ctx.fillStyle = '#e2a8ff';
    ctx.fillRect(sx + scale * 0.22, sy + scale * 0.4, scale * 0.12, scale * 0.16);
    ctx.fillRect(sx + scale * 0.66, sy + scale * 0.4, scale * 0.12, scale * 0.16);
  } else if (b.kind === 'bastion') {
    // Heavy fortress bastion with twin watch turrets & iron portcullis
    ctx.fillStyle = '#6f767d';
    ctx.fillRect(sx + scale * 0.02, sy + scale * 0.12, scale * 0.96, scale * 0.72);
    ctx.fillStyle = '#8b9299';
    ctx.fillRect(sx - scale * 0.04, sy - scale * 0.16, scale * 0.26, scale * 1.0);
    ctx.fillRect(sx + scale * 0.78, sy - scale * 0.16, scale * 0.26, scale * 1.0);
    // Battlements
    ctx.fillStyle = '#b0b7bd';
    ctx.fillRect(sx - scale * 0.06, sy - scale * 0.24, scale * 0.1, scale * 0.12);
    ctx.fillRect(sx + scale * 0.12, sy - scale * 0.24, scale * 0.1, scale * 0.12);
    ctx.fillRect(sx + scale * 0.78, sy - scale * 0.24, scale * 0.1, scale * 0.12);
    ctx.fillRect(sx + scale * 0.96, sy - scale * 0.24, scale * 0.1, scale * 0.12);
    // Crimson defense banner
    ctx.fillStyle = '#992b2b';
    ctx.fillRect(cx - scale * 0.09, sy + scale * 0.18, scale * 0.18, scale * 0.24);
    ctx.fillStyle = '#e5bd4b';
    ctx.fillRect(cx - scale * 0.025, sy + scale * 0.23, scale * 0.05, scale * 0.12);
    // Iron gate
    ctx.fillStyle = '#2d2825';
    drawRoundRect(ctx, cx - scale * 0.16, sy + scale * 0.5, scale * 0.32, scale * 0.34, scale * 0.08);
    ctx.fill();
  } else if (b.kind === 'bathhouse') {
    // Serene turquoise thermal bathhouse pavilion with rising steam
    ctx.fillStyle = '#ece6d8';
    ctx.fillRect(sx + scale * 0.06, sy + scale * 0.24, scale * 0.88, scale * 0.6);
    ctx.fillStyle = '#3ca4b8';
    drawRoundRect(ctx, sx + scale * 0.16, sy + scale * 0.44, scale * 0.68, scale * 0.32, scale * 0.1);
    ctx.fill();
    ctx.fillStyle = '#75dce8';
    ctx.fillRect(sx + scale * 0.24, sy + scale * 0.5, scale * 0.26, scale * 0.06);
    ctx.fillStyle = '#2a7f91';
    ctx.beginPath();
    ctx.arc(cx, sy + scale * 0.26, Math.max(2, scale * 0.38), Math.PI, 0);
    ctx.fill();
    const steam = (((t * 0.55 + b.tx * 0.6) % 1) + 1) % 1;
    ctx.fillStyle = `rgba(240, 252, 255, ${0.48 * (1 - steam)})`;
    ctx.beginPath();
    ctx.arc(cx - scale * 0.12 + Math.sin(t * 2) * 3, sy + scale * 0.42 - steam * scale * 0.34, Math.max(0.5, scale * (0.08 + steam * 0.08)), 0, Math.PI * 2);
    ctx.fill();
  } else if (b.kind === 'garden') {
    // Lush royal botanical garden with trimmed hedges & colorful flowerbeds
    ctx.fillStyle = '#d9ccb2';
    drawRoundRect(ctx, sx + scale * 0.05, sy + scale * 0.12, scale * 0.9, scale * 0.74, scale * 0.1);
    ctx.fill();
    ctx.fillStyle = '#47823d';
    drawRoundRect(ctx, sx + scale * 0.12, sy + scale * 0.19, scale * 0.76, scale * 0.6, scale * 0.08);
    ctx.fill();
    const flowerColors = ['#ff6e8a', '#ffd952', '#c87eff', '#ff984f', '#ffffff'];
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = flowerColors[(i + Math.abs(b.tx + b.ty)) % flowerColors.length];
      const fx = sx + scale * (0.24 + (i % 3) * 0.26);
      const fy = sy + scale * (i < 3 ? 0.34 : 0.62);
      ctx.beginPath();
      ctx.arc(fx, fy, Math.max(1.5, scale * 0.075), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (b.kind === 'fountain') {
    // Tiered marble fountain with animated arcing water jets
    ctx.fillStyle = '#ded6c5';
    ctx.beginPath();
    ctx.ellipse(cx, sy + scale * 0.62, Math.max(2, scale * 0.4), Math.max(1.5, scale * 0.22), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38b5d1';
    ctx.beginPath();
    ctx.ellipse(cx, sy + scale * 0.6, Math.max(2, scale * 0.32), Math.max(1, scale * 0.16), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ebe4d5';
    ctx.fillRect(cx - scale * 0.07, sy + scale * 0.24, scale * 0.14, scale * 0.36);
    ctx.beginPath();
    ctx.ellipse(cx, sy + scale * 0.28, Math.max(2, scale * 0.18), Math.max(1, scale * 0.08), 0, 0, Math.PI * 2);
    ctx.fill();
    // Animated arcing water jets
    ctx.strokeStyle = 'rgba(205, 248, 255, 0.88)';
    ctx.lineWidth = Math.max(1.4, scale * 0.045);
    const jetH = scale * (0.14 + Math.sin(t * 6 + b.tx) * 0.04);
    ctx.beginPath();
    ctx.moveTo(cx, sy + scale * 0.24);
    ctx.quadraticCurveTo(cx - scale * 0.2, sy + scale * 0.1 - jetH, cx - scale * 0.25, sy + scale * 0.56);
    ctx.moveTo(cx, sy + scale * 0.24);
    ctx.quadraticCurveTo(cx + scale * 0.2, sy + scale * 0.1 - jetH, cx + scale * 0.25, sy + scale * 0.56);
    ctx.stroke();
  } else if (b.kind === 'statue') {
    // Heroic golden-trimmed marble statue on stepped pedestal
    ctx.fillStyle = '#aba396';
    ctx.fillRect(sx + scale * 0.2, sy + scale * 0.68, scale * 0.6, scale * 0.18);
    ctx.fillStyle = '#cfc7b8';
    ctx.fillRect(sx + scale * 0.28, sy + scale * 0.44, scale * 0.44, scale * 0.26);
    ctx.fillStyle = '#e5bd4b';
    ctx.fillRect(sx + scale * 0.34, sy + scale * 0.52, scale * 0.32, scale * 0.08);
    // Statue silhouette
    ctx.fillStyle = '#efe9dc';
    drawRoundRect(ctx, cx - scale * 0.12, sy + scale * 0.08, scale * 0.24, scale * 0.36, scale * 0.06);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, sy - scale * 0.02, Math.max(2, scale * 0.11), 0, Math.PI * 2);
    ctx.fill();
    // Raised golden sword/scepter
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = Math.max(1.8, scale * 0.05);
    ctx.beginPath();
    ctx.moveTo(cx + scale * 0.12, sy + scale * 0.22);
    ctx.lineTo(cx + scale * 0.2, sy - scale * 0.28);
    ctx.stroke();
  } else if (b.kind === 'monument') {
    // Tall sun-kissed golden obelisk with floating radiant halo ring
    ctx.fillStyle = '#a89c87';
    ctx.fillRect(sx + scale * 0.14, sy + scale * 0.68, scale * 0.72, scale * 0.18);
    ctx.fillStyle = '#efe6d0';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.32, sy + scale * 0.7);
    ctx.lineTo(sx + scale * 0.4, sy - scale * 0.48);
    ctx.lineTo(cx, sy - scale * 0.72);
    ctx.lineTo(sx + scale * 0.6, sy - scale * 0.48);
    ctx.lineTo(sx + scale * 0.68, sy + scale * 0.7);
    ctx.closePath();
    ctx.fill();
    // Golden pyramidion cap & rune stripe
    ctx.fillStyle = '#f2c641';
    ctx.beginPath();
    ctx.moveTo(sx + scale * 0.4, sy - scale * 0.48);
    ctx.lineTo(cx, sy - scale * 0.72);
    ctx.lineTo(sx + scale * 0.6, sy - scale * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(cx - scale * 0.035, sy - scale * 0.26, scale * 0.07, scale * 0.76);
    // Floating rotating radiant halo ring
    ctx.save();
    ctx.translate(cx, sy - scale * 0.56 + Math.sin(t * 2.5) * scale * 0.04);
    ctx.strokeStyle = 'rgba(255, 224, 112, 0.9)';
    ctx.lineWidth = Math.max(1.5, scale * 0.045);
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(2, scale * 0.24), Math.max(1, scale * 0.08), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.fillStyle = b.kind === 'quarry' ? '#b8bab8' : '#e6dcc5';
    ctx.fillRect(sx + scale * 0.12, sy + scale * 0.34, scale * 0.76, scale * 0.5);
    ctx.fillStyle = b.roofColor;
    ctx.beginPath();
    if (sideMode) {
      // Side-gabled roof silhouette when rotated 90°/270°
      ctx.moveTo(sx + scale * 0.04, sy + scale * 0.36);
      ctx.lineTo(sx + scale * 0.24, sy + scale * 0.02);
      ctx.lineTo(sx + scale * 0.86, sy + scale * 0.02);
      ctx.lineTo(sx + scale * 0.96, sy + scale * 0.36);
    } else {
      ctx.moveTo(sx + scale * 0.02, sy + scale * 0.38);
      ctx.lineTo(cx, sy - scale * 0.06);
      ctx.lineTo(sx + scale * 0.98, sy + scale * 0.38);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = b.trimColor;
    ctx.fillRect(sx + scale * 0.04, sy + scale * 0.35, scale * 0.92, scale * 0.06);
    // Door shifts with rotation
    const doorX = sideMode ? sx + scale * 0.62 : cx - scale * 0.09;
    ctx.fillStyle = '#5c3b21';
    ctx.fillRect(doorX, sy + scale * 0.58, scale * 0.18, scale * 0.26);
    ctx.fillStyle = winColor;
    ctx.fillRect(sx + scale * 0.2, sy + scale * 0.5, scale * 0.14, scale * 0.14);

    if (b.kind === 'house' || b.kind === 'smithy') {
      ctx.fillStyle = '#5e5650';
      ctx.fillRect(sx + scale * 0.68, sy + scale * 0.02, scale * 0.11, scale * 0.2);
      const puff = (((t * 0.6 + b.tx) % 1) + 1) % 1;
      ctx.fillStyle = `rgba(235, 232, 224, ${0.45 * (1 - puff)})`;
      ctx.beginPath();
      ctx.arc(
        sx + scale * 0.74 + Math.sin(t + b.tx) * 4,
        sy - puff * scale * 0.4,
        Math.max(0.5, scale * (0.07 + puff * 0.09)),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }

  // Dual-tone royal crest accent for procedurally combined buildings!
  if (b.isCombined && b.secondaryRoofColor) {
    ctx.fillStyle = b.secondaryRoofColor;
    drawRoundRect(ctx, sx + scale * 0.08, sy + scale * 0.28, scale * 0.22, scale * 0.14, scale * 0.04);
    ctx.fill();
    ctx.fillStyle = '#f5d46e';
    ctx.beginPath();
    ctx.arc(sx + scale * 0.19, sy + scale * 0.35, Math.max(1.5, scale * 0.045), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return `rgba(255, 214, 102, ${alpha})`;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Procedurally generated unique magic circle drawn on the ground beneath each NPC (zero image assets!)
function drawMagicCircle(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  color: string,
  t: number,
  phase: number,
  intensity: number,
  pattern?: MagicPattern,
) {
  if (intensity <= 0.02 || radius <= 2) return;
  const safeR = Math.max(4, radius);
  const pulseSpd = pattern?.pulseSpeed ?? 5.0;
  const spinDir = pattern?.spinDir ?? 1;
  const sides = Math.max(3, Math.min(8, pattern?.sides ?? 6));
  const rings = Math.max(1, Math.min(3, pattern?.rings ?? 2));
  const style = pattern?.style ?? 'star';
  const secColor = pattern?.secondaryColor ?? '#ffffff';
  const spokeCount = Math.max(4, Math.min(12, pattern?.spokeCount ?? 6));

  const pulse = 1 + Math.sin(t * pulseSpd + phase) * 0.05;
  const r = safeR * pulse;

  ctx.save();
  ctx.translate(sx, sy + 1);
  ctx.scale(1, 0.48);

  // Soft radiant ground aura
  const aura = ctx.createRadialGradient(0, 0, Math.max(0.5, r * 0.1), 0, 0, r * 1.28);
  aura.addColorStop(0, hexToRgba(color, 0.34 * intensity));
  aura.addColorStop(0.65, hexToRgba(color, 0.13 * intensity));
  aura.addColorStop(1, hexToRgba(color, 0));
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1, r * 1.28), 0, Math.PI * 2);
  ctx.fill();

  // Outer rotating rings
  ctx.save();
  ctx.rotate(t * spinDir * (0.9 + intensity * 1.15) + phase);
  for (let ri = 0; ri < rings; ri++) {
    const rr = r * (1 - ri * 0.15);
    ctx.strokeStyle = hexToRgba(ri % 2 === 0 ? color : secColor, (0.85 - ri * 0.12) * intensity);
    ctx.lineWidth = Math.max(1.0, safeR * (0.06 - ri * 0.01));
    if (ri === 1) {
      ctx.setLineDash([Math.max(2, rr * 0.2), Math.max(2, rr * 0.14)]);
    } else {
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1, rr), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Orbiting glowing nodes matching pattern sides
  for (let i = 0; i < sides; i++) {
    const a = (i * Math.PI * 2) / sides;
    ctx.fillStyle = hexToRgba(i % 2 === 0 ? secColor : color, 0.92 * intensity);
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r, Math.sin(a) * r, Math.max(0.9, safeR * 0.065), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Inner unique counter-rotating procedural geometry!
  ctx.save();
  ctx.rotate(-t * spinDir * (1.2 + intensity * 1.3) - phase * 0.7);
  ctx.strokeStyle = hexToRgba(color, 0.92 * intensity);
  ctx.lineWidth = Math.max(1.05, safeR * 0.048);
  const innerR = Math.max(2, r * 0.76);

  if (style === 'star') {
    const step = Math.max(2, Math.floor((sides - 1) / 2));
    ctx.beginPath();
    for (let i = 0; i <= sides; i++) {
      const a = ((i * step) % sides) * ((Math.PI * 2) / sides);
      const vx = Math.cos(a) * innerR;
      const vy = Math.sin(a) * innerR;
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (style === 'polygon') {
    for (let layer = 0; layer < 2; layer++) {
      const lr = innerR * (layer === 0 ? 1 : 0.62);
      const offset = layer === 0 ? 0 : Math.PI / sides;
      ctx.strokeStyle = hexToRgba(layer === 0 ? color : secColor, 0.85 * intensity);
      ctx.beginPath();
      for (let i = 0; i <= sides; i++) {
        const a = (i * Math.PI * 2) / sides + offset;
        if (i === 0) ctx.moveTo(Math.cos(a) * lr, Math.sin(a) * lr);
        else ctx.lineTo(Math.cos(a) * lr, Math.sin(a) * lr);
      }
      ctx.closePath();
      ctx.stroke();
    }
  } else if (style === 'petals') {
    ctx.strokeStyle = hexToRgba(color, 0.88 * intensity);
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * innerR * 0.55, Math.sin(a) * innerR * 0.55, innerR * 0.42, innerR * 0.16, a, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (style === 'spiral') {
    ctx.strokeStyle = hexToRgba(secColor, 0.8 * intensity);
    ctx.beginPath();
    for (let s = 0; s <= 24; s++) {
      const frac = s / 24;
      const a = frac * Math.PI * 3.5;
      const sr = innerR * frac;
      if (s === 0) ctx.moveTo(Math.cos(a) * sr, Math.sin(a) * sr);
      else ctx.lineTo(Math.cos(a) * sr, Math.sin(a) * sr);
    }
    ctx.stroke();
  } else if (style === 'runic') {
    ctx.strokeStyle = hexToRgba(secColor, 0.78 * intensity);
    for (let i = 0; i < spokeCount; i++) {
      const a = (i * Math.PI * 2) / spokeCount;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * innerR * 0.35, Math.sin(a) * innerR * 0.35);
      ctx.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
      ctx.stroke();
    }
  } else {
    // orbit_shards
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = hexToRgba(i % 2 === 0 ? color : secColor, 0.85 * intensity);
      ctx.beginPath();
      ctx.moveTo(innerR, 0);
      ctx.lineTo(innerR * 0.65, -safeR * 0.08);
      ctx.lineTo(innerR * 0.65, safeR * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Core inner ring
  ctx.strokeStyle = hexToRgba(secColor, 0.75 * intensity);
  ctx.lineWidth = Math.max(0.8, safeR * 0.035);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1, r * 0.32), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawSpellBolt(
  ctx: CanvasRenderingContext2D,
  sb: SpellBolt,
  camX: number,
  camY: number,
  scale: number,
) {
  const sx = (sb.x - camX) * scale;
  const sy = (sb.y - camY) * scale;
  const alpha = Math.max(0, Math.min(1, sb.life / Math.max(0.05, sb.maxLife)));
  const sz = Math.max(3, scale * 0.16 * sb.size);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(sb.angle);
  ctx.globalAlpha = alpha;

  if (sb.style === 'bolt') {
    ctx.strokeStyle = sb.color;
    ctx.lineWidth = Math.max(2, sz * 0.55);
    ctx.beginPath();
    ctx.moveTo(-sz * 1.4, 0);
    ctx.lineTo(sz * 1.1, 0);
    ctx.stroke();
    ctx.fillStyle = sb.secondaryColor;
    ctx.beginPath();
    ctx.arc(sz * 0.9, 0, sz * 0.45, 0, Math.PI * 2);
    ctx.fill();
  } else if (sb.style === 'crescent') {
    ctx.strokeStyle = sb.color;
    ctx.lineWidth = Math.max(2.2, sz * 0.6);
    ctx.beginPath();
    ctx.arc(0, 0, sz * 1.1, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();
    ctx.strokeStyle = sb.secondaryColor;
    ctx.lineWidth = Math.max(1.2, sz * 0.25);
    ctx.beginPath();
    ctx.arc(0, 0, sz * 1.1, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();
  } else if (sb.style === 'ring_wave') {
    const exp = 1 + (1 - alpha) * 1.8;
    ctx.strokeStyle = sb.color;
    ctx.lineWidth = Math.max(1.6, sz * 0.35);
    ctx.beginPath();
    ctx.arc(0, 0, sz * exp, 0, Math.PI * 2);
    ctx.stroke();
  } else if (sb.style === 'shard') {
    ctx.fillStyle = sb.color;
    ctx.beginPath();
    ctx.moveTo(sz * 1.35, 0);
    ctx.lineTo(-sz * 0.4, -sz * 0.55);
    ctx.lineTo(-sz * 0.9, 0);
    ctx.lineTo(-sz * 0.4, sz * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = sb.secondaryColor;
    ctx.beginPath();
    ctx.arc(0, 0, sz * 0.25, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // orb
    ctx.fillStyle = sb.color;
    ctx.beginPath();
    ctx.arc(0, 0, sz * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sb.secondaryColor;
    ctx.beginPath();
    ctx.arc(0, 0, sz * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCityBarrierGround(
  ctx: CanvasRenderingContext2D,
  barrier: CityBarrier,
  camX: number,
  camY: number,
  scale: number,
  t: number,
) {
  const sx = (barrier.centerX - camX) * scale;
  const sy = (barrier.centerY - camY) * scale;
  const r = barrier.radius * scale;
  const fade = Math.min(1, barrier.remaining / 4);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = fade;

  // Soft radiant wash inside entire protected city
  const wash = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r);
  wash.addColorStop(0, hexToRgba(barrier.secondaryColor, 0.08));
  wash.addColorStop(0.75, hexToRgba(barrier.color, 0.09));
  wash.addColorStop(1, hexToRgba(barrier.color, 0.24));
  ctx.fillStyle = wash;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Giant outer counter-rotating rune ring covering the whole kingdom
  ctx.save();
  ctx.rotate(t * 0.14);
  ctx.strokeStyle = hexToRgba(barrier.color, 0.65);
  ctx.lineWidth = Math.max(2, scale * 0.09);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([Math.max(8, scale * 0.5), Math.max(6, scale * 0.3)]);
  ctx.strokeStyle = hexToRgba(barrier.secondaryColor, 0.55);
  ctx.lineWidth = Math.max(1.5, scale * 0.055);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Giant geometric star polygon spanning city
  const sides = Math.max(5, Math.min(8, barrier.sides));
  ctx.strokeStyle = hexToRgba(barrier.color, 0.36);
  ctx.lineWidth = Math.max(1.5, scale * 0.065);
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = (i * Math.PI * 2) / sides;
    if (i === 0) ctx.moveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
    else ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // Inner counter-rotating sacred geometric weave
  ctx.save();
  ctx.rotate(-t * 0.19);
  ctx.strokeStyle = hexToRgba(barrier.secondaryColor, 0.34);
  ctx.lineWidth = Math.max(1.4, scale * 0.05);
  const step = Math.max(2, Math.floor((sides - 1) / 2));
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = ((i * step) % sides) * ((Math.PI * 2) / sides);
    if (i === 0) ctx.moveTo(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88);
    else ctx.lineTo(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88);
  }
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawCityBarrierDomeRim(
  ctx: CanvasRenderingContext2D,
  barrier: CityBarrier,
  camX: number,
  camY: number,
  scale: number,
  t: number,
) {
  const sx = (barrier.centerX - camX) * scale;
  const sy = (barrier.centerY - camY) * scale;
  const r = barrier.radius * scale;
  const fade = Math.min(1, barrier.remaining / 4);
  const pulse = 0.72 + Math.sin(t * 3.8) * 0.22;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = fade * pulse;
  ctx.strokeStyle = hexToRgba(barrier.color, 0.88);
  ctx.lineWidth = Math.max(2.5, scale * 0.1);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // Orbiting glowing barrier pillars along rim
  const pillars = 12;
  for (let i = 0; i < pillars; i++) {
    const a = t * 0.22 + (i * Math.PI * 2) / pillars;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    ctx.fillStyle = barrier.secondaryColor;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(2.5, scale * 0.11), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawNpc(
  ctx: CanvasRenderingContext2D,
  npc: NpcEntity,
  sx: number,
  sy: number,
  scale: number,
  t: number,
  selected: boolean,
  carriedNpc?: NpcEntity,
) {
  // Downed NPC lies flat sideways on the ground waiting to be carried & rescued!
  if (npc.isDowned) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
    ctx.save();
    ctx.strokeStyle = `rgba(239, 68, 68, ${0.42 + pulse * 0.45})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(sx, sy + scale * 0.03, scale * (0.42 + pulse * 0.14), scale * (0.19 + pulse * 0.06), 0, 0, Math.PI * 2);
    ctx.stroke();

    if (selected) {
      ctx.strokeStyle = '#ffd966';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(sx, sy + scale * 0.03, scale * 0.56, scale * 0.25, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(18, 22, 14, 0.34)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + scale * 0.05, scale * 0.34, scale * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rotate character horizontally to lie on the ground
    ctx.translate(sx, sy - scale * 0.06);
    ctx.rotate(npc.facing >= 0 ? Math.PI * 0.48 : -Math.PI * 0.48);

    ctx.fillStyle = npc.hitFlash > 0 ? '#ffffff' : npc.tunicColor;
    drawRoundRect(ctx, -scale * 0.16, -scale * 0.36, scale * 0.32, scale * 0.35, scale * 0.08);
    ctx.fill();

    ctx.fillStyle = npc.skinColor;
    ctx.beginPath();
    ctx.arc(0, -scale * 0.48, scale * 0.15, 0, Math.PI * 2);
    ctx.fill();

    // Hat / hair accent
    ctx.fillStyle = npc.hatColor;
    ctx.beginPath();
    ctx.arc(0, -scale * 0.53, scale * 0.16, Math.PI, 0);
    ctx.fill();

    // Closed tired eyes
    ctx.strokeStyle = '#241911';
    ctx.lineWidth = Math.max(1.2, scale * 0.035);
    ctx.beginPath();
    ctx.moveTo(scale * 0.02, -scale * 0.49);
    ctx.lineTo(scale * 0.09, -scale * 0.49);
    ctx.stroke();
    ctx.restore();

    // Bobbing red/white SOS marker above downed NPC
    const labelY = sy - scale * 0.52 - Math.sin(t * 4) * scale * 0.06;
    ctx.save();
    ctx.font = `700 ${Math.max(9, Math.round(scale * 0.22))}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = 'rgba(20, 10, 10, 0.9)';
    ctx.strokeText('✚ Pingsan', sx, labelY);
    ctx.fillStyle = pulse > 0.5 ? '#fecaca' : '#f87171';
    ctx.fillText('✚ Pingsan', sx, labelY);
    ctx.restore();
    return;
  }

  const talking = (npc.talkTimer ?? 0) > 0;
  const saluting = npc.intent === 'salute_line' && (npc.saluteTimer ?? 0) > 0;
  const evAct = (npc.eventActionTimer ?? 0) > 0 ? (npc.eventAction ?? 'none') : 'none';
  const moving = !talking && Math.hypot(npc.targetX - npc.x, npc.targetY - npc.y) > 0.15;
  const phase = npc.id.length * 1.37 + (npc.id.charCodeAt(npc.id.length - 1) || 0) * 0.21;

  let bob = moving ? Math.abs(Math.sin(npc.walkPhase)) * scale * 0.09 : 0;
  let tilt = 0;
  let kneelDrop = 0;
  let swayX = 0;
  if (!moving && evAct !== 'none') {
    if (evAct === 'cheer') {
      bob = Math.abs(Math.sin(t * 9.5 + phase)) * scale * 0.18;
    } else if (evAct === 'dance') {
      bob = Math.abs(Math.sin(t * 7.2 + phase)) * scale * 0.12;
      swayX = Math.sin(t * 5.4 + phase) * scale * 0.09;
      tilt = Math.sin(t * 5.4 + phase) * 0.16;
    } else if (evAct === 'bow' || evAct === 'present_gift') {
      tilt = 0.34 + Math.sin(t * 2.2 + phase) * 0.06;
      kneelDrop = scale * 0.05;
    } else if (evAct === 'kneel') {
      kneelDrop = scale * 0.16;
      tilt = 0.14;
    } else if (evAct === 'applaud') {
      bob = Math.abs(Math.sin(t * 6.5 + phase)) * scale * 0.065;
    } else if (evAct === 'spar') {
      swayX = Math.sin(t * 11 + phase) * scale * 0.12;
      tilt = Math.sin(t * 11 + phase) * 0.22;
      bob = Math.abs(Math.sin(t * 11 + phase)) * scale * 0.08;
    } else if (evAct === 'pray') {
      bob = Math.sin(t * 2.6 + phase) * scale * 0.03;
      kneelDrop = scale * 0.06;
    } else if (evAct === 'debate') {
      tilt = Math.sin(t * 4.5 + phase) * 0.1;
      bob = Math.abs(Math.sin(t * 5.0 + phase)) * scale * 0.04;
    }
  }
  const sq = npc.squash * 0.24;

  // Rotating colorful unique procedural magic circle beneath NPC boots
  const activeCast = (npc.magicTimer ?? 0) > 0;
  const hasBuff = (npc.buffTimer ?? 0) > 0;
  const abilityColor = npc.magicColor ?? npc.magicPattern?.primaryColor ?? npc.abilities[0]?.color ?? '#ffd866';
  const showAmbient =
    selected ||
    hasBuff ||
    Boolean(npc.rareRole) ||
    npc.role === 'Putri' ||
    npc.role === 'Pendeta' ||
    npc.role === 'Ksatria' ||
    npc.role === 'Petualang' ||
    npc.titleTier === 'hero' ||
    npc.titleTier === 'legend' ||
    npc.intent === 'work_station' ||
    npc.intent === 'socialize' ||
    npc.intent === 'patrol' ||
    npc.intent === 'chase_enemy' ||
    npc.intent === 'cast_grand_magic' ||
    npc.intent === 'fish';
  const magicIntensity = activeCast
    ? Math.min(1, 0.58 + Math.min(1, (npc.magicTimer ?? 0) * 0.9) * 0.42)
    : selected || hasBuff || npc.rareRole
      ? 0.68
      : showAmbient
        ? 0.36
        : 0.2;
  const circleRadius = scale * (npc.intent === 'cast_grand_magic' ? 1.05 : activeCast ? 0.68 : selected || npc.rareRole ? 0.56 : 0.44);
  drawMagicCircle(ctx, sx, sy + scale * 0.04, circleRadius, npc.rareRole?.color ?? abilityColor, t, phase, magicIntensity, npc.magicPattern);

  // Subtle salute stance shimmer
  if ((saluting || evAct === 'kneel' || evAct === 'bow' || evAct === 'pray') && !moving) {
    ctx.strokeStyle = evAct === 'pray' ? 'rgba(255, 240, 150, 0.8)' : 'rgba(245, 206, 98, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(sx, sy + scale * 0.04, scale * 0.3, scale * 0.14, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (selected) {
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(sx, sy + scale * 0.04, scale * 0.34, scale * 0.17, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(18, 22, 14, 0.28)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + scale * 0.04, scale * 0.21, scale * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(sx + swayX, sy - bob + kneelDrop);
  ctx.scale(npc.facing * (1 + sq), (evAct === 'kneel' && !moving ? 0.82 : 1) - sq);
  if (tilt !== 0) ctx.rotate(tilt);

  // Body tunic
  ctx.fillStyle = npc.hitFlash > 0 ? '#ffffff' : npc.tunicColor;
  drawRoundRect(ctx, -scale * 0.16, -scale * 0.36, scale * 0.32, scale * 0.35, scale * 0.08);
  ctx.fill();

  // Head
  ctx.fillStyle = npc.skinColor;
  ctx.beginPath();
  ctx.arc(0, -scale * 0.48, scale * 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Hat / Crown / Helmet / Hood / Robe accents
  if (npc.role === 'Putri') {
    // Flowing princess skirt & golden crown
    ctx.fillStyle = '#d44b74';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.22, 0);
    ctx.lineTo(-scale * 0.14, -scale * 0.34);
    ctx.lineTo(scale * 0.14, -scale * 0.34);
    ctx.lineTo(scale * 0.22, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f2c94c';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.14, -scale * 0.56);
    ctx.lineTo(-scale * 0.12, -scale * 0.72);
    ctx.lineTo(-scale * 0.04, -scale * 0.64);
    ctx.lineTo(0, -scale * 0.75);
    ctx.lineTo(scale * 0.04, -scale * 0.64);
    ctx.lineTo(scale * 0.12, -scale * 0.72);
    ctx.lineTo(scale * 0.14, -scale * 0.56);
    ctx.closePath();
    ctx.fill();
  } else if (npc.role === 'Maid') {
    // White frilly apron & headband
    ctx.fillStyle = '#f5f2ea';
    ctx.fillRect(-scale * 0.1, -scale * 0.32, scale * 0.2, scale * 0.3);
    ctx.beginPath();
    ctx.arc(0, -scale * 0.55, scale * 0.16, Math.PI * 1.1, -Math.PI * 0.1);
    ctx.lineWidth = Math.max(2, scale * 0.055);
    ctx.strokeStyle = '#f5f2ea';
    ctx.stroke();
  } else if (npc.role === 'Penyair') {
    // Feathered beret & little wooden lute
    ctx.fillStyle = '#7a4575';
    ctx.beginPath();
    ctx.ellipse(-scale * 0.02, -scale * 0.57, scale * 0.2, scale * 0.1, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f0cb54';
    ctx.fillRect(scale * 0.1, -scale * 0.74, scale * 0.06, scale * 0.16);
    ctx.fillStyle = '#a86c36';
    ctx.beginPath();
    ctx.arc(-scale * 0.2, -scale * 0.2, scale * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-scale * 0.22, -scale * 0.44, scale * 0.04, scale * 0.22);
  } else if (npc.role === 'Pendeta') {
    // Sacred golden mitre & glowing staff
    ctx.fillStyle = '#f5edd6';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.13, -scale * 0.54);
    ctx.lineTo(0, -scale * 0.8);
    ctx.lineTo(scale * 0.13, -scale * 0.54);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#d6a938';
    ctx.fillRect(-scale * 0.025, -scale * 0.7, scale * 0.05, scale * 0.15);
    ctx.strokeStyle = '#d6a938';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-scale * 0.2, -scale * 0.02);
    ctx.lineTo(-scale * 0.2, -scale * 0.6);
    ctx.stroke();
  } else if (npc.role === 'Petualang') {
    // Adventurer cloak cape & leather cap
    ctx.fillStyle = '#1f4d57';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.14, -scale * 0.34);
    ctx.lineTo(-scale * 0.28, -scale * 0.04);
    ctx.lineTo(-scale * 0.06, -scale * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#6b4125';
    ctx.beginPath();
    ctx.arc(0, -scale * 0.53, scale * 0.16, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(-scale * 0.19, -scale * 0.54, scale * 0.38, scale * 0.055);
  } else if (npc.role === 'Penjaga' || npc.role === 'Ksatria') {
    ctx.fillStyle = npc.role === 'Ksatria' ? '#c9b06b' : '#9aa4ad';
    ctx.beginPath();
    ctx.arc(0, -scale * 0.52, scale * 0.165, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = npc.role === 'Ksatria' ? '#b82828' : '#b83c34';
    ctx.fillRect(-scale * 0.03, -scale * 0.74, scale * 0.09, scale * 0.14);
    ctx.fillStyle = npc.role === 'Ksatria' ? '#8c2d2d' : '#335280';
    ctx.strokeStyle = '#d4a63a';
    ctx.lineWidth = 1.4;
    drawRoundRect(ctx, scale * 0.1, -scale * 0.34, scale * 0.14, scale * 0.22, 3);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#5c422a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-scale * 0.18, -scale * 0.04);
    ctx.lineTo(-scale * 0.18, -scale * 0.66);
    ctx.stroke();
  } else if (npc.role === 'Saudagar') {
    ctx.fillStyle = '#f2e0a5';
    ctx.beginPath();
    ctx.ellipse(0, -scale * 0.56, scale * 0.2, scale * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b83f35';
    ctx.beginPath();
    ctx.arc(0, -scale * 0.58, scale * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d49a24';
    drawRoundRect(ctx, -scale * 0.28, -scale * 0.36, scale * 0.16, scale * 0.24, 4);
    ctx.fill();
  } else {
    ctx.fillStyle = npc.hatColor;
    ctx.beginPath();
    ctx.arc(0, -scale * 0.53, scale * 0.16, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(-scale * 0.19, -scale * 0.54, scale * 0.38, scale * 0.055);
  }

  // Crisp eye
  ctx.fillStyle = '#241911';
  ctx.fillRect(scale * 0.04, -scale * 0.49, Math.max(1.5, scale * 0.04), Math.max(1.5, scale * 0.04));

  // Carried resource bundle (extra glowing golden sack for Kantong Tanpa Batas!)
  const totalBag = npc.bag.wood + npc.bag.stone + npc.bag.food + npc.bag.gold;
  if (npc.rareRole?.id === 'kantong_tak_terbatas') {
    const sackSize = scale * (totalBag > 8 ? 0.16 : 0.13);
    ctx.fillStyle = '#eab308';
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(-scale * 0.22, -scale * 0.22, sackSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (totalBag > 0 && npc.role !== 'Saudagar') {
    ctx.fillStyle = npc.bag.gold > 0 ? '#e5b232' : npc.bag.wood > 0 ? '#8c5a32' : npc.bag.food > 0 ? '#69a642' : '#969da3';
    ctx.beginPath();
    ctx.arc(-scale * 0.2, -scale * 0.22, scale * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fishing rod, line & bobber when NPC is fishing!
  if (npc.intent === 'fish') {
    const rodBob = Math.sin(t * 3.8 + phase) * scale * 0.03;
    ctx.strokeStyle = '#7c4a21';
    ctx.lineWidth = Math.max(1.8, scale * 0.05);
    ctx.beginPath();
    ctx.moveTo(scale * 0.12, -scale * 0.24);
    ctx.lineTo(scale * 0.56, -scale * 0.52 + rodBob);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(235, 248, 255, 0.85)';
    ctx.lineWidth = Math.max(1, scale * 0.025);
    ctx.beginPath();
    ctx.moveTo(scale * 0.56, -scale * 0.52 + rodBob);
    ctx.lineTo(scale * 0.58, scale * 0.04 + Math.sin(t * 5.2 + phase) * scale * 0.02);
    ctx.stroke();
    // Red-white fishing bobber + water ripple
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(scale * 0.58, scale * 0.04 + Math.sin(t * 5.2 + phase) * scale * 0.02, Math.max(2, scale * 0.055), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(200, 240, 255, 0.6)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const rr = ((t * 0.9 + phase) % 1) * scale * 0.24 + scale * 0.06;
    ctx.ellipse(scale * 0.58, scale * 0.06, rr, rr * 0.45, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Event action props held by NPC (tribute gift box, salute sword, applaud glow!)
  if (!moving && evAct === 'present_gift') {
    ctx.fillStyle = '#eab308';
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 1.2;
    drawRoundRect(ctx, scale * 0.14, -scale * 0.3, scale * 0.22, scale * 0.18, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(scale * 0.23, -scale * 0.3, scale * 0.04, scale * 0.18);
  } else if (!moving && (evAct === 'salute' || evAct === 'spar')) {
    const bladeAng = evAct === 'spar' ? -0.9 + Math.sin(t * 14 + phase) * 0.7 : -0.35;
    ctx.save();
    ctx.translate(scale * 0.16, -scale * 0.24);
    ctx.rotate(bladeAng);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-scale * 0.03, -scale * 0.42, scale * 0.06, scale * 0.36);
    ctx.fillStyle = '#d4a63a';
    ctx.fillRect(-scale * 0.09, -scale * 0.08, scale * 0.18, scale * 0.05);
    ctx.restore();
  }

  ctx.restore();

  // Overhead expressive glyph for NPC event actions
  if (!moving && evAct !== 'none' && !npc.bubble) {
    const glyph =
      evAct === 'applaud' ? '♪'
        : evAct === 'dance' ? '♫'
          : evAct === 'cheer' ? '✦'
            : evAct === 'present_gift' ? '♛'
              : evAct === 'pray' ? '✧'
                : '';
    if (glyph) {
      const floatY = sy - scale * 0.78 - bob + Math.sin(t * 5 + phase) * scale * 0.06;
      ctx.save();
      ctx.font = `700 ${Math.max(11, Math.round(scale * 0.28))}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(20, 14, 8, 0.75)';
      ctx.strokeText(glyph, sx, floatY);
      ctx.fillStyle = evAct === 'dance' ? '#f472b6' : evAct === 'applaud' ? '#c084fc' : '#fde047';
      ctx.fillText(glyph, sx, floatY);
      ctx.restore();
    }
  }

  // Waving white surrender flag when retreating from a boss!
  if (npc.intent === 'retreat_boss') {
    const wave = Math.sin(t * 9.5 + phase) * scale * 0.06;
    const fx = sx + npc.facing * scale * 0.22;
    const fy = sy - scale * 0.28 - bob;
    ctx.save();
    ctx.strokeStyle = '#6b4226';
    ctx.lineWidth = Math.max(1.5, scale * 0.045);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx, fy - scale * 0.44);
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(fx, fy - scale * 0.44);
    ctx.lineTo(fx + npc.facing * scale * 0.28, fy - scale * 0.37 + wave);
    ctx.lineTo(fx + npc.facing * scale * 0.26, fy - scale * 0.23 + wave * 0.8);
    ctx.lineTo(fx, fy - scale * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Draw carried unconscious NPC horizontally across the rescuer's shoulders!
  if (carriedNpc) {
    ctx.save();
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(sx, sy + scale * 0.04, scale * 0.36, scale * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.translate(sx, sy - scale * 0.68 - bob);
    ctx.rotate(Math.PI * 0.5);
    ctx.fillStyle = carriedNpc.tunicColor;
    drawRoundRect(ctx, -scale * 0.13, -scale * 0.28, scale * 0.26, scale * 0.32, scale * 0.07);
    ctx.fill();
    ctx.fillStyle = carriedNpc.skinColor;
    ctx.beginPath();
    ctx.arc(0, -scale * 0.38, scale * 0.125, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = carriedNpc.hatColor;
    ctx.beginPath();
    ctx.arc(0, -scale * 0.42, scale * 0.13, Math.PI, 0);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.font = `700 ${Math.max(8, Math.round(scale * 0.19))}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(10, 24, 14, 0.88)';
    ctx.strokeText('✚ Membopong', sx, sy - scale * 0.96 - bob);
    ctx.fillStyle = '#86efac';
    ctx.fillText('✚ Membopong', sx, sy - scale * 0.96 - bob);
    ctx.restore();
  }

  // Crisp health bar above injured NPCs
  if (npc.maxHp && npc.hp !== undefined && npc.hp < npc.maxHp) {
    const ratio = Math.max(0, Math.min(1, npc.hp / npc.maxHp));
    const bw = Math.max(18, scale * 0.52);
    const bh = Math.max(3, scale * 0.09);
    const bx = sx - bw * 0.5;
    const by = sy - scale * (carriedNpc ? 1.12 : 0.76) - bob;
    ctx.fillStyle = 'rgba(18, 12, 10, 0.78)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = ratio > 0.5 ? '#5ec963' : ratio > 0.25 ? '#f0b842' : '#e0483e';
    ctx.fillRect(bx, by, bw * ratio, bh);
  }

  // Subtle squad ring indicator beneath squad members
  if (npc.squadId) {
    const squadHue = npc.squadRole === 'leader' ? '#f59e0b' : '#38bdf8';
    ctx.save();
    ctx.strokeStyle = squadHue;
    ctx.lineWidth = npc.squadRole === 'leader' ? 2 : 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.ellipse(sx, sy + scale * 0.05, scale * 0.31, scale * 0.145, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Earned heroic / legendary title or ultra-rare role crest above NPC
  const crestLabel = (npc.rareRole ? `★ ${npc.rareRole.badge}` : npc.title ?? '').trim();
  const crestColor = npc.rareRole?.color ?? npc.titleColor ?? '#fde047';
  if (!carriedNpc && crestLabel && (Boolean(npc.rareRole) || npc.titleTier === 'hero' || npc.titleTier === 'legend' || selected)) {
    ctx.save();
    ctx.font = `700 ${Math.max(8, Math.round(scale * 0.21))}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ty = sy - scale * (npc.maxHp && npc.hp !== undefined && npc.hp < npc.maxHp ? 0.96 : 0.86) - bob;
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(20, 14, 10, 0.86)';
    ctx.strokeText(crestLabel, sx, ty);
    ctx.fillStyle = crestColor;
    ctx.fillText(crestLabel, sx, ty);
    ctx.restore();
  }
}

function drawEnemy(ctx: CanvasRenderingContext2D, e: EnemyEntity, sx: number, sy: number, scale: number) {
  const isBoss = Boolean(e.isBoss);
  const bob = Math.abs(Math.sin(e.bobPhase)) * scale * (isBoss ? 0.14 : 0.12);
  const sq = e.squash * (isBoss ? 0.2 : 0.28);

  // Menacing pulsing boss aura ring on ground
  if (isBoss) {
    const pulse = 1 + Math.sin(e.bobPhase * 1.4) * 0.08;
    ctx.save();
    ctx.fillStyle = hexToRgba(e.color, 0.18);
    ctx.beginPath();
    ctx.ellipse(sx, sy + scale * 0.05, scale * 0.72 * pulse, scale * 0.3 * pulse, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(1.8, scale * 0.055);
    ctx.beginPath();
    ctx.ellipse(sx, sy + scale * 0.05, scale * 0.62 * pulse, scale * 0.26 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = isBoss ? 'rgba(18, 10, 10, 0.42)' : 'rgba(20, 18, 12, 0.26)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + scale * 0.04, scale * (isBoss ? 0.48 : 0.2), scale * (isBoss ? 0.19 : 0.09), 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(sx, sy - bob);
  ctx.scale(1 + sq, 1 - sq);

  if (e.kind === 'ogre_boss') {
    const bScale = 1.65;
    ctx.scale(bScale, bScale);
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    drawRoundRect(ctx, -scale * 0.28, -scale * 0.56, scale * 0.56, scale * 0.54, scale * 0.12);
    ctx.fill();
    // Shoulders & club
    ctx.fillStyle = '#5c2c16';
    ctx.fillRect(-scale * 0.36, -scale * 0.48, scale * 0.14, scale * 0.34);
    ctx.fillRect(scale * 0.22, -scale * 0.48, scale * 0.14, scale * 0.34);
    ctx.fillStyle = '#472a1a';
    ctx.fillRect(scale * 0.32, -scale * 0.78, scale * 0.12, scale * 0.56);
    // Head + horns + crown
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#9f5730';
    ctx.beginPath();
    ctx.arc(0, -scale * 0.62, scale * 0.19, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.16, -scale * 0.72);
    ctx.lineTo(-scale * 0.28, -scale * 0.92);
    ctx.lineTo(-scale * 0.06, -scale * 0.76);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(scale * 0.16, -scale * 0.72);
    ctx.lineTo(scale * 0.28, -scale * 0.92);
    ctx.lineTo(scale * 0.06, -scale * 0.76);
    ctx.closePath();
    ctx.fill();
    // Glowing angry eyes
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-scale * 0.1, -scale * 0.66, Math.max(2, scale * 0.055), Math.max(2, scale * 0.045));
    ctx.fillRect(scale * 0.04, -scale * 0.66, Math.max(2, scale * 0.055), Math.max(2, scale * 0.045));
  } else if (e.kind === 'dragon_whelp') {
    const bScale = 1.7;
    ctx.scale(bScale, bScale);
    const wingFlap = Math.sin(e.bobPhase * 2.1) * scale * 0.08;
    // Wings
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.12, -scale * 0.36);
    ctx.lineTo(-scale * 0.56, -scale * 0.68 + wingFlap);
    ctx.lineTo(-scale * 0.42, -scale * 0.22 + wingFlap * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(scale * 0.12, -scale * 0.36);
    ctx.lineTo(scale * 0.56, -scale * 0.68 + wingFlap);
    ctx.lineTo(scale * 0.42, -scale * 0.22 + wingFlap * 0.5);
    ctx.closePath();
    ctx.fill();
    // Body + fiery belly
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    drawRoundRect(ctx, -scale * 0.22, -scale * 0.52, scale * 0.44, scale * 0.48, scale * 0.12);
    ctx.fill();
    ctx.fillStyle = '#f59e0b';
    drawRoundRect(ctx, -scale * 0.12, -scale * 0.38, scale * 0.24, scale * 0.28, scale * 0.06);
    ctx.fill();
    // Head + horns
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#b91c1c';
    ctx.beginPath();
    ctx.arc(0, -scale * 0.62, scale * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-scale * 0.14, -scale * 0.85, scale * 0.06, scale * 0.16);
    ctx.fillRect(scale * 0.08, -scale * 0.85, scale * 0.06, scale * 0.16);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-scale * 0.09, -scale * 0.65, Math.max(2, scale * 0.05), Math.max(2, scale * 0.045));
    ctx.fillRect(scale * 0.04, -scale * 0.65, Math.max(2, scale * 0.05), Math.max(2, scale * 0.045));
  } else if (e.kind === 'lich_king') {
    const bScale = 1.65;
    ctx.scale(bScale, bScale);
    // Cloak
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#3b0764';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.26, -scale * 0.02);
    ctx.lineTo(-scale * 0.2, -scale * 0.6);
    ctx.quadraticCurveTo(0, -scale * 0.82, scale * 0.2, -scale * 0.6);
    ctx.lineTo(scale * 0.26, -scale * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Skull + royal dark crown + floating orb
    ctx.fillStyle = '#ede9fe';
    ctx.beginPath();
    ctx.arc(0, -scale * 0.6, scale * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.14, -scale * 0.7);
    ctx.lineTo(-scale * 0.12, -scale * 0.88);
    ctx.lineTo(0, -scale * 0.78);
    ctx.lineTo(scale * 0.12, -scale * 0.88);
    ctx.lineTo(scale * 0.14, -scale * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(scale * 0.3, -scale * 0.48 + Math.sin(e.bobPhase * 2) * scale * 0.05, scale * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-scale * 0.08, -scale * 0.62, Math.max(2, scale * 0.045), Math.max(2, scale * 0.045));
    ctx.fillRect(scale * 0.04, -scale * 0.62, Math.max(2, scale * 0.045), Math.max(2, scale * 0.045));
  } else if (e.kind === 'titan_golem') {
    const bScale = 1.82;
    ctx.scale(bScale, bScale);
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    drawRoundRect(ctx, -scale * 0.3, -scale * 0.64, scale * 0.6, scale * 0.6, scale * 0.1);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.fillRect(-scale * 0.42, -scale * 0.56, scale * 0.16, scale * 0.42);
    ctx.fillRect(scale * 0.26, -scale * 0.56, scale * 0.16, scale * 0.42);
    // Golden ancient rune core
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(0, -scale * 0.36, scale * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-scale * 0.12, -scale * 0.56, Math.max(2, scale * 0.06), Math.max(2, scale * 0.045));
    ctx.fillRect(scale * 0.06, -scale * 0.56, Math.max(2, scale * 0.06), Math.max(2, scale * 0.045));
  } else if (e.kind === 'slime') {
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    ctx.beginPath();
    ctx.arc(0, -scale * 0.14, scale * 0.2, Math.PI, 0);
    ctx.lineTo(scale * 0.2, 0);
    ctx.lineTo(-scale * 0.2, 0);
    ctx.closePath();
    ctx.fill();
  } else if (e.kind === 'wolf') {
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    drawRoundRect(ctx, -scale * 0.24, -scale * 0.28, scale * 0.44, scale * 0.2, scale * 0.08);
    ctx.fill();
    // Legs
    ctx.fillRect(-scale * 0.2, -scale * 0.1, scale * 0.07, scale * 0.12);
    ctx.fillRect(scale * 0.1, -scale * 0.1, scale * 0.07, scale * 0.12);
    // Head + pointed ears
    ctx.beginPath();
    ctx.arc(-scale * 0.2, -scale * 0.3, scale * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-scale * 0.28, -scale * 0.38);
    ctx.lineTo(-scale * 0.24, -scale * 0.52);
    ctx.lineTo(-scale * 0.18, -scale * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-scale * 0.16, -scale * 0.38);
    ctx.lineTo(-scale * 0.11, -scale * 0.52);
    ctx.lineTo(-scale * 0.08, -scale * 0.38);
    ctx.closePath();
    ctx.fill();
    // Tail
    ctx.fillRect(scale * 0.18, -scale * 0.26, scale * 0.12, scale * 0.07);
  } else if (e.kind === 'golem') {
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    drawRoundRect(ctx, -scale * 0.28, -scale * 0.56, scale * 0.56, scale * 0.52, scale * 0.1);
    ctx.fill();
    ctx.fillStyle = '#536166';
    ctx.fillRect(-scale * 0.34, -scale * 0.46, scale * 0.12, scale * 0.32);
    ctx.fillRect(scale * 0.22, -scale * 0.46, scale * 0.12, scale * 0.32);
    // Glowing rune core
    ctx.fillStyle = '#5ee8cf';
    ctx.fillRect(-scale * 0.08, -scale * 0.34, scale * 0.16, scale * 0.12);
    ctx.fillStyle = '#4e7346';
    ctx.fillRect(-scale * 0.22, -scale * 0.58, scale * 0.22, scale * 0.08);
  } else if (e.kind === 'wraith') {
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : 'rgba(66, 48, 108, 0.88)';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.2, -scale * 0.02);
    ctx.lineTo(-scale * 0.15, -scale * 0.52);
    ctx.quadraticCurveTo(0, -scale * 0.72, scale * 0.15, -scale * 0.52);
    ctx.lineTo(scale * 0.2, -scale * 0.02);
    ctx.lineTo(scale * 0.08, -scale * 0.1);
    ctx.lineTo(0, 0);
    ctx.lineTo(-scale * 0.08, -scale * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#b48bff';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else {
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    drawRoundRect(ctx, -scale * 0.14, -scale * 0.34, scale * 0.28, scale * 0.32, scale * 0.09);
    ctx.fill();
    ctx.fillStyle = e.kind === 'thief' ? '#422c39' : e.kind === 'rebel' ? '#e8c3a0' : '#5e7d32';
    ctx.beginPath();
    ctx.arc(0, -scale * 0.44, scale * 0.13, 0, Math.PI * 2);
    ctx.fill();
    if (e.kind === 'rebel') {
      // Red rebel headband + small pennant banner
      ctx.fillStyle = '#c22929';
      ctx.fillRect(-scale * 0.14, -scale * 0.52, scale * 0.28, scale * 0.07);
      ctx.strokeStyle = '#5c4128';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(scale * 0.18, -scale * 0.02);
      ctx.lineTo(scale * 0.18, -scale * 0.65);
      ctx.stroke();
      ctx.fillStyle = '#c22929';
      ctx.fillRect(scale * 0.18, -scale * 0.65, scale * 0.14, scale * 0.1);
    }
  }

  // Eyes matched to regular species (bosses draw their own eyes above)
  if (!isBoss) {
    ctx.fillStyle = e.kind === 'wolf' ? '#ffbc42' : e.kind === 'wraith' ? '#8bf6ff' : e.kind === 'golem' ? '#5ee8cf' : '#1e1612';
    const eyeY =
      e.kind === 'slime' ? -scale * 0.18
        : e.kind === 'wolf' ? -scale * 0.33
          : e.kind === 'golem' ? -scale * 0.48
            : e.kind === 'wraith' ? -scale * 0.48
              : -scale * 0.46;
    const eyeX = e.kind === 'wolf' ? -scale * 0.24 : -scale * 0.07;
    const eyeGap = e.kind === 'wolf' ? scale * 0.07 : scale * 0.1;
    ctx.fillRect(eyeX, eyeY, Math.max(1.5, scale * 0.04), Math.max(1.5, scale * 0.04));
    ctx.fillRect(eyeX + eyeGap, eyeY, Math.max(1.5, scale * 0.04), Math.max(1.5, scale * 0.04));
  }

  ctx.restore();

  // Proportional HP bar for bosses & high-HP monsters (fixes wide pip overflow bug!)
  if (isBoss || e.maxHp > 6) {
    const ratio = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
    const bw = Math.max(isBoss ? 54 : 30, scale * (isBoss ? 1.45 : 0.78));
    const bh = Math.max(isBoss ? 6 : 4, scale * (isBoss ? 0.14 : 0.095));
    const bx = sx - bw * 0.5;
    const by = sy - scale * (isBoss ? 1.65 : 0.72) - bob;
    ctx.fillStyle = 'rgba(15, 10, 10, 0.85)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = isBoss ? '#ef4444' : '#e09a3d';
    ctx.fillRect(bx, by, bw * ratio, bh);
    if (isBoss) {
      ctx.save();
      ctx.font = `800 ${Math.max(9, Math.round(scale * 0.25))}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(18, 10, 10, 0.92)';
      const title = `♛ ${e.name}`;
      ctx.strokeText(title, sx, by - 3);
      ctx.fillStyle = '#fde047';
      ctx.fillText(title, sx, by - 3);
      ctx.restore();
    }
  } else {
    // Crisp HP pips for small enemies
    for (let i = 0; i < e.maxHp; i++) {
      ctx.fillStyle = i < e.hp ? (e.isMonster ? '#e09a3d' : '#e05a4d') : 'rgba(20, 20, 20, 0.35)';
      ctx.fillRect(sx - e.maxHp * 4 + i * 8, sy - scale * 0.68 - bob, 6, 3);
    }
  }
}

function drawSpeechBubble(
  ctx: CanvasRenderingContext2D,
  b: { text: string; topic: string; ttl: number; maxTtl: number },
  sx: number,
  topY: number,
  usedBoxes: Array<{ x: number; y: number; w: number; h: number }>,
) {
  const alpha = b.ttl < 0.45 ? Math.max(0, b.ttl / 0.45) : Math.min(1, (b.maxTtl - b.ttl) / 0.16);
  const text = b.text;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '600 11.5px system-ui, -apple-system, sans-serif';
  const textW = Math.min(205, ctx.measureText(text).width);
  const padX = 10;
  const boxW = textW + padX * 2 + 12;
  const boxH = 26;
  const bx = sx - boxW / 2;
  let by = topY - boxH;

  for (const ub of usedBoxes) {
    if (bx < ub.x + ub.w + 4 && bx + boxW + 4 > ub.x && by < ub.y + ub.h + 4 && by + boxH + 4 > ub.y) {
      by = ub.y - boxH - 6;
    }
  }
  usedBoxes.push({ x: bx, y: by, w: boxW, h: boxH });

  ctx.fillStyle = 'rgba(26, 18, 12, 0.22)';
  drawRoundRect(ctx, bx + 1, by + 2, boxW, boxH, 9);
  ctx.fill();

  const bg =
    b.topic === 'event' ? '#fff4d4'
      : b.topic === 'trade' ? '#f4f9ec'
        : b.topic === 'guard' ? '#edf3fa'
          : b.topic === 'merchant' ? '#fff0de'
            : b.topic === 'sacred' ? '#fffbe6'
              : b.topic === 'royal' ? '#fceded'
                : '#fcf6e8';
  const stroke =
    b.topic === 'event' ? '#c2871e'
      : b.topic === 'trade' ? '#4f7d3a'
        : b.topic === 'guard' ? '#365885'
          : b.topic === 'merchant' ? '#b85a23'
            : b.topic === 'sacred' ? '#c29b27'
              : b.topic === 'royal' ? '#9e384b'
                : '#8f7b5d';

  ctx.fillStyle = bg;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.4;
  drawRoundRect(ctx, bx, by, boxW, boxH, 9);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(sx - 4, by + boxH - 1);
  ctx.lineTo(sx, by + boxH + 6);
  ctx.lineTo(sx + 4, by + boxH - 1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = stroke;
  ctx.beginPath();
  ctx.arc(bx + 10, by + boxH / 2, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#261b12';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 18, by + boxH / 2 + 0.5, boxW - 24);

  ctx.restore();
}

function getPalaceScale(width: number, height: number): number {
  return Math.max(48, Math.min(78, Math.min(width / 11, height / 8.5)));
}

export function screenToPalaceRoom(
  sx: number,
  sy: number,
  width: number,
  height: number,
): { rx: number; ry: number } {
  const scale = getPalaceScale(width, height);
  return {
    rx: (sx - width / 2) / scale,
    ry: (sy - height / 2) / scale,
  };
}

// Sunlit 2D Throne Room interior of Istana Singgasana
export function renderPalaceInterior(
  ctx: CanvasRenderingContext2D,
  engine: KingdomEngine,
  width: number,
  height: number,
) {
  const t = engine.time;
  const scale = getPalaceScale(width, height);
  const cx = width / 2;
  const cy = height / 2;

  ctx.save();
  // Warm deep stone exterior surround
  ctx.fillStyle = '#241a15';
  ctx.fillRect(0, 0, width, height);

  const roomW = 9.2 * scale;
  const roomH = 6.2 * scale;
  const left = cx - roomW / 2;
  const top = cy - roomH / 2;

  // Back marble wall with warm sunlit archways
  ctx.fillStyle = '#ebe1c8';
  drawRoundRect(ctx, left, top - scale * 1.15, roomW, scale * 1.25, 10);
  ctx.fill();

  // Floor checkerboard marble tiles
  const cols = 10;
  const rows = 7;
  const tileW = roomW / cols;
  const tileH = roomH / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#ede4cf' : '#dcd0b4';
      ctx.fillRect(left + c * tileW, top + r * tileH, tileW + 0.6, tileH + 0.6);
    }
  }

  // Sunlit arched stained-glass windows along back wall
  for (const wx of [-2.8, 2.8]) {
    const px = cx + wx * scale;
    const py = top - scale * 0.65;
    ctx.fillStyle = '#a8d4e8';
    drawRoundRect(ctx, px - scale * 0.42, py - scale * 0.35, scale * 0.84, scale * 0.9, scale * 0.4);
    ctx.fill();
    ctx.strokeStyle = '#c9a246';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Diagonal golden sunbeam across marble floor
    const beam = ctx.createLinearGradient(px, py, px + scale * 0.4, top + roomH * 0.72);
    beam.addColorStop(0, 'rgba(255, 232, 152, 0.28)');
    beam.addColorStop(1, 'rgba(255, 232, 152, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(px - scale * 0.38, top);
    ctx.lineTo(px + scale * 0.38, top);
    ctx.lineTo(px + scale * 1.2, top + roomH * 0.78);
    ctx.lineTo(px - scale * 0.05, top + roomH * 0.78);
    ctx.closePath();
    ctx.fill();
  }

  // Royal banners on back wall
  for (const bx of [-1.25, 1.25]) {
    const px = cx + bx * scale;
    ctx.fillStyle = '#9e2e36';
    ctx.fillRect(px - scale * 0.22, top - scale * 0.95, scale * 0.44, scale * 0.85);
    ctx.fillStyle = '#ebc24b';
    ctx.fillRect(px - scale * 0.04, top - scale * 0.72, scale * 0.08, scale * 0.36);
    ctx.fillRect(px - scale * 0.14, top - scale * 0.58, scale * 0.28, scale * 0.06);
  }

  // Crimson runner carpet from door to throne
  ctx.fillStyle = '#9c2d34';
  ctx.fillRect(cx - scale * 0.78, top + scale * 0.15, scale * 1.56, roomH - scale * 0.2);
  ctx.strokeStyle = '#e5bd4b';
  ctx.lineWidth = 3;
  ctx.strokeRect(cx - scale * 0.68, top + scale * 0.2, scale * 1.36, roomH - scale * 0.3);

  // Raised golden dais + Singgasana (Golden Throne)
  ctx.fillStyle = '#cfc2a6';
  drawRoundRect(ctx, cx - scale * 1.35, top - scale * 0.1, scale * 2.7, scale * 1.25, 8);
  ctx.fill();
  ctx.fillStyle = '#e0b84b';
  drawRoundRect(ctx, cx - scale * 0.55, top - scale * 0.95, scale * 1.1, scale * 1.18, 12);
  ctx.fill();
  ctx.fillStyle = '#9c2d34';
  drawRoundRect(ctx, cx - scale * 0.38, top - scale * 0.78, scale * 0.76, scale * 0.82, 8);
  ctx.fill();
  // Throne crown emblem
  ctx.fillStyle = '#f5d466';
  ctx.beginPath();
  ctx.arc(cx, top - scale * 0.96, Math.max(4, scale * 0.15), 0, Math.PI * 2);
  ctx.fill();

  // Warm marble room border walls + pillars
  ctx.strokeStyle = '#634f38';
  ctx.lineWidth = 6;
  ctx.strokeRect(left, top - scale * 1.15, roomW, roomH + scale * 1.15);

  for (const pxOff of [-3.9, 3.9]) {
    for (const pyOff of [-1.2, 1.4]) {
      const px = cx + pxOff * scale;
      const py = cy + pyOff * scale;
      ctx.fillStyle = 'rgba(28, 18, 12, 0.24)';
      ctx.beginPath();
      ctx.ellipse(px, py + scale * 0.22, scale * 0.3, scale * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e2d7be';
      ctx.fillRect(px - scale * 0.2, py - scale * 0.8, scale * 0.4, scale * 1.0);
      ctx.fillStyle = '#c9a646';
      ctx.fillRect(px - scale * 0.24, py - scale * 0.84, scale * 0.48, scale * 0.12);
      // Warm torch flicker
      const flick = 0.78 + Math.sin(t * 7.5 + pxOff + pyOff) * 0.18;
      ctx.fillStyle = `rgba(255, 198, 76, ${flick})`;
      ctx.beginPath();
      ctx.arc(px, py - scale * 0.98, Math.max(2, scale * 0.1), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Sort and render court NPCs (Putri, Maid, Penyair, 2 Ksatria)
  const sorted = [...engine.courtNpcs].sort((a, b) => a.y - b.y);
  for (const npc of sorted) {
    const sx = cx + npc.x * scale;
    const sy = cy + npc.y * scale;
    const selected = engine.selectedNpcId === npc.id;
    drawNpc(ctx, npc, sx, sy, scale, t, selected);
  }

  // Role name tags underneath each court NPC for instant clarity
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const npc of sorted) {
    const sx = cx + npc.x * scale;
    const sy = cy + npc.y * scale + scale * 0.12;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(28, 20, 14, 0.85)';
    ctx.strokeText(npc.role, sx, sy);
    ctx.fillStyle = '#fff8e6';
    ctx.fillText(npc.role, sx, sy);
  }

  // Royal court speech bubbles
  const usedBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const npc of sorted) {
    if (!npc.bubble) continue;
    const sx = cx + npc.x * scale;
    const sy = cy + npc.y * scale;
    drawSpeechBubble(ctx, npc.bubble, sx, sy - scale * 0.96, usedBoxes);
  }

  ctx.restore();
}
