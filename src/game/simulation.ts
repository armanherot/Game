import { sfx } from './audio';
import {
  BIOME_LABELS,
  buildSocialDialogue,
  computeNpcTitle,
  createBossMonster,
  createEmptyNpcStats,
  createInitialMarket,
  createLowThreatEnemy,
  createProceduralNpc,
  createRoyalCourt,
  createWildMonster,
  fuseBuildingWithNeighbor,
  generateBaseTile,
  generateMagicPattern,
  generateProceduralEvent,
  generateProceduralTool,
  generateSeedBlueprints,
  generateStarterTools,
  getNpcItemBonuses,
  getRoleMaxHp,
  getWealthTier,
  RARE_ROLE_LIST,
  relationshipLabel,
  rollNewNpcSkill,
  rollNpcItem,
} from './procedural';
import { hashString, mulberry32, randomSeedText } from './rng';
import {
  BuildingBlueprint,
  BuildingInstance,
  BuildingKind,
  BulkCommandKind,
  BulkTargetScope,
  CHUNK_SIZE,
  ChronicleEntry,
  CityBarrier,
  EnemyEntity,
  EventKind,
  FloatingText,
  GameMode,
  GovernmentType,
  HudSnapshot,
  MagicPattern,
  MarketItem,
  MemoryEntry,
  NpcEntity,
  NpcJob,
  NPC_JOB_LABELS,
  NpcProtocol,
  Particle,
  PendingDilemma,
  ProceduralTool,
  RESOURCE_LABELS,
  ResourceKey,
  RoadType,
  SpellBolt,
  SquadInfo,
  TaxLevel,
  TILE_PX,
  TileData,
  ToolKind,
  ViewMode,
  WorldEvent,
  WorldSaveData,
} from './types';

const SAVE_KEY = 'takhta_benih_save_v1';
const DAY_LENGTH_SEC = 96;
const MAX_PARTICLES = 200;
const MAX_FLOATING_TEXTS = 40;
const MAX_TILE_CACHE = 2600;
const CHUNK_UNLOAD_RADIUS = 28;

function sanitizeNum(val: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

export class KingdomEngine {
  public mode: GameMode = 'TITLE_MENU';
  public viewMode: ViewMode = 'world';
  public seed = 'SURYA-408';
  public seedNum = hashString('SURYA-408');
  private rng = mulberry32(this.seedNum);
  private nextSeqId = 1;

  public tiles = new Map<string, TileData>();
  public exploredChunks = new Set<string>();
  public modifiedKeys = new Set<string>();
  public torchKeys = new Set<string>();
  private regrowKeys = new Set<string>();

  public blueprints: Record<BuildingKind, BuildingBlueprint>;
  public buildings: BuildingInstance[] = [];
  public npcs: NpcEntity[] = [];
  public courtNpcs: NpcEntity[] = [];
  public enemies: EnemyEntity[] = [];
  public tools: ProceduralTool[] = [];
  public market: Record<ResourceKey, MarketItem>;

  public activeEvent: WorldEvent | null = null;
  public nextEventIn = 95;
  public chronicle: ChronicleEntry[] = [];
  public plazaCenter: { x: number; y: number } = { x: 0, y: 1 };

  public particles: Particle[] = [];
  private particlePool: Particle[] = [];
  public floatingTexts: FloatingText[] = [];
  private floatingTextPool: FloatingText[] = [];

  public coins = 95;
  public resources: Record<ResourceKey, number> = {
    wood: 52,
    stone: 36,
    food: 40,
    gold: 8,
  };
  public happiness = 78;
  public loyalty = 82;
  public piety = 48;

  public day = 1;
  public dayTime = 0.24;
  public speedMultiplier: 1 | 2 | 3 = 1;
  public time = 0;

  // Camera
  public camX = 0;
  public camY = 0;
  public zoom = 1.15;
  public shakeAmount = 0;
  public hitstopTimer = 0;

  // Player controls
  public activeToolMode: ToolKind = 'inspect';
  public activeToolId: string | null = null;
  public activeBuildKind: BuildingKind = 'house';
  public buildRotation: 0 | 1 | 2 | 3 = 0;
  public npcProtocol: NpcProtocol = 'free';
  public government: GovernmentType = 'democracy';
  public taxLevel: TaxLevel = 'normal';
  public curfewActive = false;
  public darknessOverlay = 0;
  public cityBarrier: CityBarrier | null = null;
  public npcDeathCount = 0;
  public totalTaxCollected = 0;
  public spellBolts: SpellBolt[] = [];
  private spellBoltPool: SpellBolt[] = [];
  public pendingDilemma: PendingDilemma | null = null;
  public selectedNpcId: string | null = null;
  public hoverTile: { x: number; y: number } = { x: 0, y: 0 };

  private marketTickTimer = 0;
  private passiveTickTimer = 0;
  private enemySpawnTimer = 95;
  private monsterSpawnTimer = 18;
  private bossSpawnTimer = 110;
  private squadAutoTimer = 9;
  private rescueTimer = 2.5;
  private autoTithePool: Record<ResourceKey, number> = { wood: 0, stone: 0, food: 0, gold: 0 };
  private merchantTimer = 58;
  private tilePruneTimer = 0;
  private snapshotTimer = 0;
  private saveTimer = 0;
  private toastText: string | null = null;
  private toastTimer = 0;
  private titleAngle = 0;

  private onSnapshot: (snap: HudSnapshot) => void;

  constructor(onSnapshot: (snap: HudSnapshot) => void) {
    this.onSnapshot = onSnapshot;
    this.blueprints = generateSeedBlueprints(this.seedNum);
    this.market = createInitialMarket(this.seedNum);
    this.initNewWorld(randomSeedText(), false);
  }

  public hasSavedWorld(): boolean {
    try {
      return Boolean(localStorage.getItem(SAVE_KEY));
    } catch {
      return false;
    }
  }

  private tileKey(x: number, y: number): string {
    return `${x},${y}`;
  }

  public getTile(x: number, y: number): TileData {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const key = this.tileKey(ix, iy);
    let tile = this.tiles.get(key);
    if (!tile) {
      tile = generateBaseTile(ix, iy, this.seedNum);
      this.tiles.set(key, tile);
      const cx = Math.floor(ix / CHUNK_SIZE);
      const cy = Math.floor(iy / CHUNK_SIZE);
      this.exploredChunks.add(`${cx},${cy}`);
    }
    return tile;
  }

  private markModified(tile: TileData) {
    this.modifiedKeys.add(this.tileKey(tile.x, tile.y));
  }

  private genId(prefix: string): string {
    this.nextSeqId += 1;
    return `${prefix}_${this.nextSeqId.toString(36)}_${Math.floor(this.rng() * 9999).toString(36)}`;
  }

  public resetTransientBuffers() {
    while (this.particles.length > 0) {
      const p = this.particles.pop();
      if (p && this.particlePool.length < MAX_PARTICLES) this.particlePool.push(p);
    }
    while (this.floatingTexts.length > 0) {
      const f = this.floatingTexts.pop();
      if (f && this.floatingTextPool.length < MAX_FLOATING_TEXTS) this.floatingTextPool.push(f);
    }
    while (this.spellBolts.length > 0) {
      const sb = this.spellBolts.pop();
      if (sb && this.spellBoltPool.length < 48) this.spellBoltPool.push(sb);
    }
    this.shakeAmount = 0;
    this.hitstopTimer = 0;
  }

  public unloadDistantChunks(forceAggressive = false) {
    const threshold = forceAggressive ? 18 : CHUNK_UNLOAD_RADIUS;
    if (!forceAggressive && this.tiles.size < MAX_TILE_CACHE) return;
    const cx = Math.floor(this.camX);
    const cy = Math.floor(this.camY);
    for (const [key, t] of this.tiles) {
      if (this.modifiedKeys.has(key)) continue;
      if (Math.abs(t.x - cx) > threshold || Math.abs(t.y - cy) > threshold) {
        this.tiles.delete(key);
      }
    }
  }

  public initNewWorld(seedInput: string, startPlaying = true) {
    const cleaned = (seedInput || randomSeedText()).trim().toUpperCase().slice(0, 20);
    this.seed = cleaned;
    this.seedNum = hashString(this.seed);
    this.rng = mulberry32(this.seedNum ^ 0x1337beef);

    this.tiles.clear();
    this.exploredChunks.clear();
    this.modifiedKeys.clear();
    this.torchKeys.clear();
    this.regrowKeys.clear();
    this.buildings = [];
    this.npcs = [];
    this.courtNpcs = [];
    this.enemies = [];
    this.resetTransientBuffers();
    this.chronicle = [];
    this.activeEvent = null;
    this.nextEventIn = 95;
    this.enemySpawnTimer = 95;
    this.monsterSpawnTimer = 18;
    this.merchantTimer = 58;
    this.marketTickTimer = 0;
    this.passiveTickTimer = 0;
    this.tilePruneTimer = 0;
    this.saveTimer = 0;
    this.snapshotTimer = 0;
    this.toastText = null;
    this.toastTimer = 0;
    this.titleAngle = 0;
    this.npcProtocol = 'free';
    this.government = 'democracy';
    this.taxLevel = 'normal';
    this.curfewActive = false;
    this.darknessOverlay = 0;
    this.cityBarrier = null;
    this.bossSpawnTimer = 95;
    this.squadAutoTimer = 8;
    this.rescueTimer = 2.5;
    this.autoTithePool = { wood: 0, stone: 0, food: 0, gold: 0 };
    this.npcDeathCount = 0;
    this.totalTaxCollected = 0;
    this.pendingDilemma = null;
    this.buildRotation = 0;
    this.viewMode = 'world';

    this.blueprints = generateSeedBlueprints(this.seedNum);
    this.tools = generateStarterTools(this.seedNum);
    this.activeToolId = this.tools[0]?.id ?? null;
    this.activeToolMode = 'inspect';
    this.market = createInitialMarket(this.seedNum);

    this.day = 1;
    this.dayTime = 0.25;
    this.coins = 115;
    this.resources = { wood: 64, stone: 48, food: 44, gold: 10 };
    this.happiness = 78;
    this.loyalty = 82;
    this.piety = 48;
    this.camX = 0;
    this.camY = -1.2;
    this.zoom = startPlaying ? 0.94 : 0.86;
    this.selectedNpcId = null;

    // Pre-generate central chunks
    for (let cx = -2; cx <= 2; cx++) {
      for (let cy = -2; cy <= 2; cy++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          for (let ly = 0; ly < CHUNK_SIZE; ly++) {
            this.getTile(cx * CHUNK_SIZE + lx, cy * CHUNK_SIZE + ly);
          }
        }
      }
    }

    // Build starter royal complex: Palace + Grand Castle Floor + Royal Carpet + Alun-Alun Event Plaza!
    this.plazaCenter = { x: 0, y: 1 };
    this.placeStarterBuilding('palace', 0, -5, 'player');
    this.placeStarterBuilding('hall', -4, 1, 'player');
    this.placeStarterBuilding('market', 4, 1, 'player');
    this.placeStarterBuilding('house', -4, 3, 'player');
    this.placeStarterBuilding('farm', -4, -3, 'player');
    this.placeStarterBuilding('tower', 4, -5, 'player');

    // Lay out Grand Castle Floor (7x5 marble terrace), Crimson Royal Carpet & Alun-Alun Event Plaza (7x5)
    this.ensureRoyalGrounds(true);

    // Add 1 starter poor NPC house & crooked muddy path connecting to the Hall/Plaza edge
    this.placeStarterBuilding('npc_house_poor', -6, 2, 'npc', 'poor');
    const wildPathCoords = [[-5, 2], [-5, 1]];
    for (const [wx, wy] of wildPathCoords) {
      const wt = this.getTile(wx, wy);
      if (!wt.buildingId && wt.biome !== 'water' && wt.biome !== 'deep_water') {
        wt.prop = 'none';
        wt.road = true;
        wt.roadType = 'npc_poor';
        this.markModified(wt);
      }
    }

    // Clean player cobblestone spurs linking flanking buildings to the Castle Floor & Alun-Alun
    for (const [rx, ry] of [
      [-3, -5], [3, -5], [4, -4], [4, -3], [4, -2], [4, -1], [4, 0],
      [-3, 1], [3, 1], [-4, 2], [-3, 3], [0, 4], [0, 5], [-1, 4], [1, 4],
    ]) {
      const t = this.getTile(rx, ry);
      if (!t.buildingId && (!t.floor || t.floor === 'none')) {
        t.prop = 'none';
        t.road = true;
        t.roadType = 'player';
        this.markModified(t);
      }
    }

    // Spawn 9 distinct procedural starter villagers gathered warmly on the sunlit Alun-Alun!
    const starterRoles: Array<NpcEntity['role']> = [
      'Penebang', 'Penambang', 'Petani', 'Pedagang', 'Pengrajin', 'Penjelajah', 'Penjaga', 'Petualang', 'Pendeta',
    ];
    for (let i = 0; i < starterRoles.length; i++) {
      const angle = (i / starterRoles.length) * Math.PI * 2;
      const nx = this.plazaCenter.x + 0.5 + Math.cos(angle) * 2.1;
      const ny = this.plazaCenter.y + 0.5 + Math.sin(angle) * 1.6;
      const npc = createProceduralNpc(this.rng, nx, ny, starterRoles[i], 1);
      if (i === 0) npc.bubble = { text: 'Alun-alun & lantai kastil baru sangat megah!', topic: 'royal', ttl: 5.8, maxTtl: 5.8 };
      if (i === 3) npc.bubble = { text: 'Pasar di tepi alun-alun siap dibuka!', topic: 'trade', ttl: 6, maxTtl: 6 };
      if (i === 6) npc.bubble = { text: 'Barisan siap menjaga lantai kastil!', topic: 'guard', ttl: 6, maxTtl: 6 };
      if (i === 8) npc.bubble = { text: 'Berkah suci menaungi takhta & alun-alun!', topic: 'sacred', ttl: 6.2, maxTtl: 6.2 };
      this.npcs.push(npc);
    }

    // Guarantee at least 1 starter NPC has an ultra-rare role so player discovers it naturally
    if (!this.npcs.some((n) => n.rareRole)) {
      const candidateIdx = 5 + Math.floor(this.rng() * 3); // Penjelajah / Penjaga / Petualang
      const pickedNpc = this.npcs[candidateIdx] ?? this.npcs[0];
      const rarePick = RARE_ROLE_LIST[Math.floor(this.rng() * RARE_ROLE_LIST.length)];
      if (pickedNpc && rarePick) {
        pickedNpc.rareRole = rarePick;
        pickedNpc.bagCap = rarePick.bagCap;
        pickedNpc.speed = +(pickedNpc.speed * rarePick.speedMult).toFixed(2);
        pickedNpc.maxHp = (pickedNpc.maxHp ?? getRoleMaxHp(pickedNpc.role)) + 4;
        pickedNpc.hp = pickedNpc.maxHp;
        pickedNpc.magicPattern = generateMagicPattern(this.rng, rarePick.color, pickedNpc.role);
        pickedNpc.recentThought = `Kekuatan langka ${rarePick.name} bersemayam dalam diriku!`;
        pickedNpc.bubble = {
          text: `Aku mewarisi peran langka: ${rarePick.badge}!`,
          topic: 'sacred',
          ttl: 6.2,
          maxTtl: 6.2,
        };
      }
    }

    // Ensure there is at least one cozy fishing pond near the starter village if no water exists within radius 11
    if (!this.findNearestFishingSpot(0, 0, 11)) {
      const pondCoords: Array<[number, number]> = [
        [6, 3], [7, 3], [8, 3],
        [6, 4], [7, 4], [8, 4],
        [7, 5],
      ];
      for (const [px, py] of pondCoords) {
        const pt = this.getTile(px, py);
        if (!pt.buildingId && !pt.road) {
          pt.biome = px === 7 && py === 4 ? 'deep_water' : 'water';
          pt.prop = 'none';
          pt.wall = false;
          this.markModified(pt);
        }
      }
      for (const [sx, sy] of [[5, 3], [5, 4], [6, 2], [7, 2], [8, 2], [9, 3], [9, 4], [6, 5], [8, 5]]) {
        const st = this.getTile(sx, sy);
        if (!st.buildingId && st.biome !== 'water' && st.biome !== 'deep_water') {
          st.biome = 'sand';
          if (st.prop !== 'tree_palm') st.prop = 'none';
          this.markModified(st);
        }
      }
    }

    // Create the Royal Court inside Istana Singgasana (Putri, Maid, Penyair, 2 Ksatria)
    this.courtNpcs = createRoyalCourt(this.rng, 1);

    // Add 3 wilderness monsters + 1 distant boss so squads/solo hunters have big XP targets!
    this.spawnWildMonsterFar();
    this.spawnWildMonsterFar();
    this.spawnWildMonsterFar();
    this.spawnBossMonster(undefined, true);

    this.addChronicle('event', `Kerajaan & Istana berdiri dengan seed ${this.seed}.`);
    this.mode = startPlaying ? 'PLAYING' : 'TITLE_MENU';
    this.emitSnapshot(true);
  }

  private placeStarterBuilding(
    kind: BuildingKind,
    tx: number,
    ty: number,
    builtBy: 'player' | 'npc',
    wealthTier?: 'poor' | 'normal' | 'rich',
  ) {
    const bp = this.blueprints[kind];
    const t = this.getTile(tx, ty);
    t.biome = t.biome === 'water' || t.biome === 'deep_water' ? 'plains' : t.biome;
    t.prop = 'none';
    const id = `b_start_${kind}_${tx}_${ty}`;
    t.buildingId = id;
    t.road = false;
    t.roadType = 'none';
    this.markModified(t);
    this.buildings.push({
      id,
      kind,
      name: bp.name,
      tx,
      ty,
      level: 1,
      rotation: 0,
      builtBy,
      wealthTier,
      roofColor: bp.roofColor,
      trimColor: bp.trimColor,
      bannerColor: bp.bannerColor,
      bonusStat: bp.bonusStat,
      bonusLabel: bp.bonusLabel,
      popScale: 1,
      prodTimer: 0,
      builtDay: 1,
    });
  }

  public startFromTitle(seedInput?: string) {
    sfx.unlock();
    sfx.click();
    if (seedInput && seedInput.trim().toUpperCase() !== this.seed) {
      this.initNewWorld(seedInput, true);
    } else {
      this.mode = 'PLAYING';
      this.camX = 0;
      this.camY = 0;
      this.zoom = 1.15;
    }
    this.showToast(`Selamat datang di seed ${this.seed}`);
    this.emitSnapshot(true);
  }

  public saveWorld(silent = false): boolean {
    try {
      const modifiedTiles: WorldSaveData['modifiedTiles'] = [];
      for (const key of this.modifiedKeys) {
        const t = this.tiles.get(key);
        if (!t) continue;
        modifiedTiles.push({
          key,
          prop: t.prop,
          propHp: t.propHp,
          road: t.road,
          roadType: t.roadType,
          floor: t.floor && t.floor !== 'none' ? t.floor : undefined,
          bridge: t.bridge,
          wall: t.wall,
          torch: t.torch,
          buildingId: t.buildingId,
          regrowTimer: t.regrowTimer,
        });
      }
      const data: WorldSaveData = {
        version: 3,
        seed: this.seed,
        day: this.day,
        dayTime: this.dayTime,
        coins: this.coins,
        resources: { ...this.resources },
        happiness: this.happiness,
        loyalty: this.loyalty,
        piety: this.piety,
        government: this.government,
        taxLevel: this.taxLevel,
        curfewActive: this.curfewActive,
        npcProtocol: this.npcProtocol,
        modifiedTiles,
        buildings: this.buildings,
        npcs: this.npcs.filter((n) => !n.isVisitor),
        courtNpcs: this.courtNpcs,
        tools: this.tools,
        market: this.market,
        chronicle: this.chronicle.slice(0, 40),
        camX: this.camX,
        camY: this.camY,
        zoom: this.zoom,
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      if (!silent) {
        this.showToast('Dunia berhasil disimpan');
      }
      return true;
    } catch {
      return false;
    }
  }

  public loadWorld(): boolean {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw) as Partial<WorldSaveData>;
      if (!data || typeof data !== 'object') return false;

      const loadedSeed =
        typeof data.seed === 'string' && data.seed.trim().length > 0
          ? data.seed.trim().toUpperCase().slice(0, 20)
          : randomSeedText();
      this.seed = loadedSeed;
      this.seedNum = hashString(this.seed);
      this.rng = mulberry32(this.seedNum ^ Math.floor(Date.now() % 100000));

      this.tiles.clear();
      this.exploredChunks.clear();
      this.modifiedKeys.clear();
      this.torchKeys.clear();
      this.regrowKeys.clear();
      this.enemies = [];
      this.resetTransientBuffers();
      this.viewMode = 'world';
      this.selectedNpcId = null;
      this.activeToolMode = 'inspect';
      this.marketTickTimer = 0;
      this.passiveTickTimer = 0;
      this.tilePruneTimer = 0;
      this.saveTimer = 0;
      this.snapshotTimer = 0;
      this.toastText = null;
      this.toastTimer = 0;

      this.blueprints = generateSeedBlueprints(this.seedNum);
      this.day = Math.floor(sanitizeNum(data.day, 1, 1, 999999));
      const rawDayTime = sanitizeNum(data.dayTime, 0.25);
      this.dayTime = ((rawDayTime % 1) + 1) % 1;
      this.coins = Math.floor(sanitizeNum(data.coins, 95, 0, 99999999));
      const srcRes = data.resources as Partial<Record<ResourceKey, number>> | undefined;
      this.resources = {
        wood: Math.floor(sanitizeNum(srcRes?.wood, 50, 0, 9999999)),
        stone: Math.floor(sanitizeNum(srcRes?.stone, 36, 0, 9999999)),
        food: Math.floor(sanitizeNum(srcRes?.food, 40, 0, 9999999)),
        gold: Math.floor(sanitizeNum(srcRes?.gold, 8, 0, 9999999)),
      };
      this.happiness = sanitizeNum(data.happiness, 78, 0, 100);
      this.loyalty = sanitizeNum(data.loyalty, 80, 0, 100);
      this.piety = sanitizeNum(data.piety, 45, 0, 100);
      this.government = data.government === 'authoritarian' ? 'authoritarian' : 'democracy';
      this.taxLevel = data.taxLevel === 'low' || data.taxLevel === 'high' ? data.taxLevel : 'normal';
      this.curfewActive = Boolean(data.curfewActive);
      this.darknessOverlay = 0;
      this.pendingDilemma = null;
      this.monsterSpawnTimer = 14;
      this.npcProtocol =
        data.npcProtocol === 'free' || data.npcProtocol === 'gather' || data.npcProtocol === 'idle'
          ? data.npcProtocol
          : 'free';

      // Filter & sanitize buildings so unknown/corrupt kinds never crash render/tick loops
      const validBuildingIds = new Set<string>();
      this.buildings = (Array.isArray(data.buildings) ? data.buildings : [])
        .filter((b): b is BuildingInstance => Boolean(b && typeof b.id === 'string' && b.kind in this.blueprints))
        .map((b) => {
          const bp = this.blueprints[b.kind];
          validBuildingIds.add(b.id);
          return {
            ...b,
            tx: Math.floor(sanitizeNum(b.tx, 0, -5000, 5000)),
            ty: Math.floor(sanitizeNum(b.ty, 0, -5000, 5000)),
            rotation: ([0, 1, 2, 3].includes(b.rotation) ? b.rotation : 0) as 0 | 1 | 2 | 3,
            popScale: 1,
            roofColor: typeof b.roofColor === 'string' ? b.roofColor : bp.roofColor,
            trimColor: typeof b.trimColor === 'string' ? b.trimColor : bp.trimColor,
            bannerColor: typeof b.bannerColor === 'string' ? b.bannerColor : bp.bannerColor,
            builtBy: b.builtBy ?? (b.kind === 'wild_shack' || b.kind.startsWith('npc_house_') ? 'npc' : 'player'),
          };
        });
      // Clear any dangling mergedWithId references
      for (const b of this.buildings) {
        if (b.mergedWithId && !validBuildingIds.has(b.mergedWithId)) {
          b.mergedWithId = undefined;
          b.mergedKind = undefined;
          b.isCombined = false;
        }
      }

      this.npcs = (Array.isArray(data.npcs) ? data.npcs : [])
        .filter((n): n is NpcEntity => Boolean(n && typeof n.id === 'string' && !n.isVisitor))
        .map((n) => ({
          ...n,
          x: sanitizeNum(n.x, 0, -200, 200),
          y: sanitizeNum(n.y, 0, -200, 200),
          targetX: sanitizeNum(n.targetX, 0, -200, 200),
          targetY: sanitizeNum(n.targetY, 0, -200, 200),
          speed: sanitizeNum(n.speed, 1.7, 0.5, 5),
          energy: sanitizeNum(n.energy, 80, 0, 100),
          happiness: sanitizeNum(n.happiness, 75, 0, 100),
          coins: Math.floor(sanitizeNum(n.coins, 25, 0, 999999)),
          bag: {
            wood: Math.floor(sanitizeNum(n.bag?.wood, 0, 0, 99)),
            stone: Math.floor(sanitizeNum(n.bag?.stone, 0, 0, 99)),
            food: Math.floor(sanitizeNum(n.bag?.food, 0, 0, 99)),
            gold: Math.floor(sanitizeNum(n.bag?.gold, 0, 0, 99)),
          },
          abilities: Array.isArray(n.abilities) ? n.abilities : [],
          memories: Array.isArray(n.memories) ? n.memories : [],
          relationships: n.relationships && typeof n.relationships === 'object' ? n.relationships : {},
          assignedJob: n.assignedJob ?? 'auto',
          localProtocol: n.localProtocol ?? 'inherit',
          buildCooldown: sanitizeNum(n.buildCooldown, 24, 0, 120),
          socialCooldown: sanitizeNum(n.socialCooldown, 4, 0, 60),
          magicTimer: sanitizeNum(n.magicTimer, 0, 0, 10),
          magicPattern: n.magicPattern ?? generateMagicPattern(this.rng, n.abilities?.[0]?.color ?? n.tunicColor ?? '#ffd866', n.role),
          stats: {
            ...createEmptyNpcStats(),
            ...(n.stats ?? {}),
          },
          talkTimer: 0,
          buffTimer: 0,
          saluteTimer: 0,
          hp: n.isDowned ? 0 : sanitizeNum(n.hp, getRoleMaxHp(n.role), 1, 40),
          maxHp: sanitizeNum(n.maxHp, getRoleMaxHp(n.role), 6, 40),
          insideBuildingId: null,
          insideTimer: 0,
          attackedCooldown: 0,
          attackCooldown: 0,
          targetNpcId: null,
          targetEnemyId: null,
          rareRole:
            n.rareRole && (n.rareRole as { id?: string }).id === 'penjaga_segel'
              ? (RARE_ROLE_LIST.find((r) => r.id === 'komandan_regu') ?? null)
              : (n.rareRole ?? null),
          bagCap: sanitizeNum(n.bagCap, n.rareRole?.bagCap ?? 4, 3, 25),
          orderedByKing: Boolean(n.orderedByKing),
          royalSplitToggle: Boolean(n.royalSplitToggle),
          fishingTimer: 0,
          fishingWaterTile: null,
          items: Array.isArray(n.items) && n.items.length > 0
            ? n.items.slice(0, 6)
            : [rollNpcItem(this.rng, n.role === 'Ksatria' || n.role === 'Petualang' || n.role === 'Penjaga' ? 'biasa' : 'biasa', n.role === 'Ksatria' || n.role === 'Petualang' || n.role === 'Penjaga' ? 'weapon' : 'charm', 'Perlengkapan Awal')],
          squadId: typeof n.squadId === 'string' ? n.squadId : null,
          squadName: typeof n.squadName === 'string' ? n.squadName : null,
          squadRole: n.squadRole === 'leader' || n.squadRole === 'member' ? n.squadRole : 'solo',
          combatMode: n.combatMode === 'solo' || n.combatMode === 'squad' ? n.combatMode : 'auto',
          isDowned: Boolean(n.isDowned),
          downedBy: typeof n.downedBy === 'string' ? n.downedBy : null,
          carriedByNpcId: null,
          carryingNpcId: null,
          retreatCooldown: 0,
          intent: n.isDowned ? 'downed' : (n.intent === 'rescue_npc' || n.intent === 'carry_npc' || n.intent === 'retreat_boss' ? 'idle' : n.intent),
          intentLabel: n.isDowned ? 'Pingsan (menunggu diselamatkan)' : n.intentLabel,
        }));

      this.courtNpcs =
        Array.isArray(data.courtNpcs) && data.courtNpcs.length > 0
          ? data.courtNpcs.map((c) => ({
              ...c,
              abilities: Array.isArray(c.abilities) ? c.abilities : [],
              memories: Array.isArray(c.memories) ? c.memories : [],
              relationships: c.relationships && typeof c.relationships === 'object' ? c.relationships : {},
              magicTimer: sanitizeNum(c.magicTimer, 0, 0, 10),
            }))
          : createRoyalCourt(this.rng, this.day);

      this.tools =
        Array.isArray(data.tools) && data.tools.length > 0
          ? data.tools
          : generateStarterTools(this.seedNum);
      this.activeToolId = this.tools[0]?.id ?? null;

      // Validate market structure so division-by-zero or missing resource keys cannot occur
      const freshMarket = createInitialMarket(this.seedNum);
      const srcMarket = data.market as Partial<Record<ResourceKey, Partial<MarketItem>>> | undefined;
      for (const k of ['wood', 'stone', 'food', 'gold'] as ResourceKey[]) {
        const sm = srcMarket?.[k];
        if (sm && typeof sm.basePrice === 'number' && sm.basePrice > 0) {
          const base = sm.basePrice;
          const price = sanitizeNum(sm.price, base, base * 0.4, base * 3.5);
          const hist = Array.isArray(sm.history) && sm.history.length > 0
            ? sm.history.slice(-26).map((v) => sanitizeNum(v, price, 0.5, 500))
            : [...freshMarket[k].history];
          freshMarket[k] = {
            ...freshMarket[k],
            price,
            prevPrice: sanitizeNum(sm.prevPrice, price, 0.5, 500),
            supply: sanitizeNum(sm.supply, freshMarket[k].supply, 4, 180),
            demand: sanitizeNum(sm.demand, freshMarket[k].demand, 8, 150),
            eventMultiplier: 1,
            history: hist,
          };
        }
      }
      this.market = freshMarket;

      this.chronicle = Array.isArray(data.chronicle) ? data.chronicle.slice(0, 48) : [];
      this.camX = sanitizeNum(data.camX, 0, -5000, 5000);
      this.camY = sanitizeNum(data.camY, 0, -5000, 5000);
      this.zoom = sanitizeNum(data.zoom, 1.15, 0.58, 2.15);
      this.activeEvent = null;
      this.nextEventIn = 80;

      for (const m of Array.isArray(data.modifiedTiles) ? data.modifiedTiles : []) {
        if (!m || typeof m.key !== 'string') continue;
        const parts = m.key.split(',');
        const sx = Number(parts[0]);
        const sy = Number(parts[1]);
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
        const t = this.getTile(sx, sy);
        t.prop = m.prop ?? 'none';
        t.propHp = sanitizeNum(m.propHp, 0, 0, 20);
        t.road = Boolean(m.road);
        t.roadType = m.roadType ?? (t.road ? 'player' : 'none');
        t.floor = m.floor ?? 'none';
        t.bridge = Boolean(m.bridge);
        t.wall = Boolean(m.wall);
        t.torch = Boolean(m.torch);
        // Reconcile buildingId so deleted buildings never leave invisible blockers
        t.buildingId = m.buildingId && validBuildingIds.has(m.buildingId) ? m.buildingId : null;
        t.regrowTimer = sanitizeNum(m.regrowTimer, 0, 0, 120);
        if (t.torch) this.torchKeys.add(m.key);
        if (t.prop === 'none' && !t.buildingId && !t.road && !t.wall && !t.torch && (!t.floor || t.floor === 'none') && t.regrowTimer > 0) {
          this.regrowKeys.add(m.key);
        }
        this.modifiedKeys.add(m.key);
      }

      // Ensure every live building owns its tile slot consistently
      for (const b of this.buildings) {
        const t = this.getTile(b.tx, b.ty);
        t.buildingId = b.id;
        t.prop = 'none';
        t.torch = false;
        const tk = this.tileKey(b.tx, b.ty);
        this.torchKeys.delete(tk);
        this.regrowKeys.delete(tk);
        this.modifiedKeys.add(tk);
      }

      // Ensure Grand Castle Floor & Alun-Alun Event Plaza exist even on older saved worlds!
      this.ensureRoyalGrounds(false);
      // Ensure all existing NPC houses are seamlessly connected to roads
      this.repairDisconnectedNpcRoads();
      // Ensure wilderness has monsters & a boss opportunity after loading a save
      this.bossSpawnTimer = 60;
      this.squadAutoTimer = 7;
      this.rescueTimer = 2.0;
      this.spawnWildMonsterFar();
      this.spawnWildMonsterFar();
      this.spawnWildMonsterFar();
      if (this.selectedNpcId && !this.npcs.some((n) => n.id === this.selectedNpcId) && !this.courtNpcs.some((c) => c.id === this.selectedNpcId)) {
        this.selectedNpcId = null;
      }

      this.mode = 'PLAYING';
      this.showToast(`Dunia ${this.seed} dimuat`);
      this.emitSnapshot(true);
      return true;
    } catch {
      return false;
    }
  }

  public showToast(text: string) {
    this.toastText = text;
    this.toastTimer = 2.6;
  }

  public addChronicle(kind: ChronicleEntry['kind'], text: string) {
    this.chronicle.unshift({
      id: this.genId('chr'),
      day: this.day,
      timeText: this.getTimeText(),
      kind,
      text,
    });
    if (this.chronicle.length > 48) {
      this.chronicle.length = 48;
    }
  }

  public getTimeText(): string {
    const totalMins = Math.floor(this.dayTime * 24 * 60);
    const h = Math.floor(totalMins / 60) % 24;
    const m = Math.floor((totalMins % 60) / 5) * 5;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  public getDayPhase(): 'Pagi' | 'Siang' | 'Sore' | 'Malam' {
    if (this.dayTime >= 0.2 && this.dayTime < 0.45) return 'Pagi';
    if (this.dayTime >= 0.45 && this.dayTime < 0.7) return 'Siang';
    if (this.dayTime >= 0.7 && this.dayTime < 0.84) return 'Sore';
    return 'Malam';
  }

  public getHousingCap(): number {
    let cap = 4;
    for (const b of this.buildings) {
      const bp = this.blueprints[b.kind];
      cap += bp.housingBonus ?? 0;
    }
    return cap;
  }

  public getActiveTool(): ProceduralTool | null {
    if (!this.activeToolId) return null;
    return this.tools.find((t) => t.id === this.activeToolId) ?? null;
  }

  public setToolMode(mode: ToolKind, toolId?: string) {
    sfx.unlock();
    sfx.click();
    this.activeToolMode = mode;
    if (toolId) this.activeToolId = toolId;
    this.emitSnapshot(true);
  }

  public setBuildKind(kind: BuildingKind) {
    sfx.unlock();
    sfx.click();
    this.activeBuildKind = kind;
    this.activeToolMode = 'build';
    this.emitSnapshot(true);
  }

  public rotateBuild() {
    sfx.unlock();
    sfx.click();
    this.buildRotation = ((this.buildRotation + 1) % 4) as 0 | 1 | 2 | 3;
    this.emitSnapshot(true);
  }

  public setNpcProtocol(protocol: NpcProtocol) {
    sfx.unlock();
    sfx.click();
    this.npcProtocol = protocol;
    const hall = this.buildings.find((b) => b.kind === 'hall') ?? this.buildings.find((b) => b.kind === 'market');
    const centerX = (hall ? hall.tx : 0) + 0.5;
    const centerY = (hall ? hall.ty : 0) + 1.1;

    if (protocol === 'gather') {
      this.npcs.forEach((npc, idx) => {
        if (npc.isVisitor) return;
        const a = (idx / Math.max(1, this.npcs.length)) * Math.PI * 2;
        npc.intent = 'group_gather';
        npc.targetX = centerX + Math.cos(a) * 1.45;
        npc.targetY = centerY + Math.sin(a) * 1.0;
        npc.intentLabel = 'Berkumpul di pusat';
        npc.actionTimer = 3.0;
        if (idx % 2 === 0) {
          npc.bubble = { text: 'Ayo berkumpul di Balai!', topic: 'chat', ttl: 3.4, maxTtl: 3.4 };
        }
      });
      this.showToast('Warga diminta berkumpul di Balai');
    } else if (protocol === 'idle') {
      for (const npc of this.npcs) {
        if (npc.isVisitor) continue;
        npc.intent = 'idle';
        npc.targetX = npc.x;
        npc.targetY = npc.y;
        npc.intentLabel = 'Diam beristirahat';
        npc.actionTimer = 6.0;
      }
      this.showToast('Warga beristirahat diam');
    } else {
      for (const npc of this.npcs) {
        if (npc.isVisitor) continue;
        npc.actionTimer = 0.2;
      }
      this.showToast('Warga kembali bebas beraktivitas');
    }
    this.emitSnapshot(true);
  }

  public setSingleNpcProtocol(npcId: string, proto: 'inherit' | 'free' | 'gather' | 'idle') {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (!npc) return;
    sfx.click();
    npc.localProtocol = proto;
    if (proto === 'idle') {
      npc.intent = 'idle';
      npc.targetX = npc.x;
      npc.targetY = npc.y;
      npc.intentLabel = 'Diam di tempat';
      npc.actionTimer = 5;
    } else if (proto === 'gather') {
      const hall = this.buildings.find((b) => b.kind === 'hall') ?? this.buildings[0];
      npc.intent = 'group_gather';
      npc.targetX = (hall ? hall.tx : 0) + 0.5 + (this.rng() - 0.5) * 2.2;
      npc.targetY = (hall ? hall.ty : 0) + 1.1 + (this.rng() - 0.5) * 1.4;
      npc.intentLabel = 'Berkumpul di pusat';
      npc.actionTimer = 3.5;
    } else {
      npc.actionTimer = 0.1;
    }
    this.emitSnapshot(true);
  }

  public setGovernment(gov: GovernmentType) {
    if (this.government === gov) return;
    sfx.unlock();
    this.government = gov;
    if (gov === 'authoritarian') {
      this.loyalty = Math.max(10, this.loyalty - 8);
      this.happiness = Math.max(15, this.happiness - 6);
      this.addChronicle('royal', 'Kerajaan beralih ke pemerintahan Otoriter. Pajak lebih besar, namun rakyat gelisah.');
      this.showToast('Rezim: Otoriter (Pajak ↑, Kontrol penuh)');
      sfx.eventChime(false);
    } else {
      this.curfewActive = false;
      this.loyalty = Math.min(100, this.loyalty + 6);
      this.happiness = Math.min(100, this.happiness + 8);
      this.addChronicle('royal', 'Kerajaan beralih ke pemerintahan Demokrasi. Rakyat bersorak gembira!');
      this.showToast('Rezim: Demokrasi (Bahagia ↑, Damai)');
      sfx.eventChime(true);
    }
    this.emitSnapshot(true);
  }

  public setTaxLevel(level: TaxLevel) {
    if (this.taxLevel === level) return;
    sfx.unlock();
    sfx.click();
    this.taxLevel = level;
    const labels: Record<TaxLevel, string> = {
      low: 'Pajak Rendah (Rakyat senang)',
      normal: 'Pajak Normal (Seimbang)',
      high: 'Pajak Tinggi (Koin ↑, Bahagia ↓)',
    };
    this.addChronicle('royal', `Tingkat pajak ditetapkan ke ${labels[level]}.`);
    this.showToast(labels[level]);
    this.emitSnapshot(true);
  }

  public toggleCurfew() {
    sfx.unlock();
    this.curfewActive = !this.curfewActive;
    if (this.curfewActive) {
      this.happiness = Math.max(10, this.happiness - 4);
      this.addChronicle('dark', 'Jam malam diberlakukan. Warga diminta waspada di dalam desa.');
      this.showToast('Jam Malam aktif');
      sfx.eventChime(false);
    } else {
      this.happiness = Math.min(100, this.happiness + 3);
      this.addChronicle('royal', 'Jam malam dicabut. Warga bebas beraktivitas malam.');
      this.showToast('Jam Malam dicabut');
      sfx.click();
    }
    this.emitSnapshot(true);
  }

  public royalDarkAction(action: 'referendum' | 'welfare' | 'public_execution' | 'summon_eclipse') {
    sfx.unlock();
    if (action === 'referendum') {
      if (this.coins < 20) {
        this.showToast('Butuh 20 Koin untuk Musyawarah Rakyat');
        sfx.error();
        return;
      }
      this.coins -= 20;
      this.loyalty = Math.min(100, this.loyalty + 14);
      this.happiness = Math.min(100, this.happiness + 10);
      for (const n of this.npcs) {
        n.happiness = Math.min(100, n.happiness + 10);
        if (this.rng() < 0.35) {
          n.bubble = { text: 'Suara kami didengar pemimpin!', topic: 'royal', ttl: 4, maxTtl: 4 };
        }
      }
      this.addChronicle('royal', 'Musyawarah Rakyat digelar (+14 Loyalitas, +10 Bahagia).');
      this.showToast('Musyawarah berhasil! (+14 Loyalitas)');
      sfx.eventChime(true);
    } else if (action === 'welfare') {
      if (this.coins < 25) {
        this.showToast('Butuh 25 Koin untuk Bantuan Sosial');
        sfx.error();
        return;
      }
      this.coins -= 25;
      this.resources.food += 10;
      this.happiness = Math.min(100, this.happiness + 12);
      for (const n of this.npcs) {
        if (!n.isVisitor) n.coins += 4;
      }
      this.addChronicle('royal', 'Bantuan Sosial dibagikan kepada seluruh warga (+10 Pangan, +12 Bahagia).');
      this.showToast('Bantuan Sosial dibagikan!');
      sfx.coin();
    } else if (action === 'public_execution') {
      this.triggerDarkEvent('dark_execution');
      return;
    } else if (action === 'summon_eclipse') {
      this.triggerDarkEvent('dark_eclipse');
      return;
    }
    this.emitSnapshot(true);
  }

  public executeNpcById(npcId: string) {
    const idx = this.npcs.findIndex((n) => n.id === npcId && !n.isVisitor);
    if (idx < 0) return;
    const victim = this.npcs[idx];
    const name = victim.name;
    const vx = victim.x;
    const vy = victim.y;

    // Stylized non-graphic dramatic puff burst
    this.spawnBurst(vx, vy, '#7a1c1c', 16, 'circle', 2.8);
    this.spawnBurst(vx, vy, '#1a1118', 18, 'square', 2.4);
    this.spawnFloatText(vx, vy - 0.35, `Vonis: ${name.split(' ')[0]}`, '#ff9c9c');
    this.shakeAmount = Math.max(this.shakeAmount, 7.5);
    this.darknessOverlay = Math.max(this.darknessOverlay, 0.58);

    this.dropCarriedNpc(victim);
    this.removeNpcFromSquad(npcId, true);
    this.npcs.splice(idx, 1);
    if (this.selectedNpcId === npcId) this.selectedNpcId = null;
    for (const other of this.npcs) {
      if (other.targetNpcId === npcId) {
        other.targetNpcId = null;
        other.intent = 'idle';
      }
      other.happiness = Math.max(10, other.happiness - 14);
      this.pushMemory(other, {
        id: `mem_exec_${Date.now()}_${other.id}`,
        day: this.day,
        kind: 'event',
        subjectName: name,
        summary: `Terkejut menyaksikan sidang pemenggalan ${name}.`,
        sentiment: -3,
      });
      if (this.rng() < 0.65) {
        other.bubble = {
          text: this.government === 'authoritarian' ? 'Ampun Paduka! Kami patuh...' : 'Betapa kelamnya hari ini!',
          topic: 'event',
          ttl: 4.5,
          maxTtl: 4.5,
        };
      }
    }

    if (this.government === 'authoritarian') {
      this.loyalty = Math.min(100, this.loyalty + 6);
      this.happiness = Math.max(12, this.happiness - 10);
      this.piety = Math.max(0, this.piety - 8);
    } else {
      this.loyalty = Math.max(8, this.loyalty - 16);
      this.happiness = Math.max(10, this.happiness - 15);
      this.piety = Math.max(0, this.piety - 10);
    }
    this.addChronicle('dark', `Sidang kelam: ${name} dijatuhi hukuman pemenggalan di alun-alun.`);
    this.showToast(`Vonis dijatuhkan atas ${name.split(' ')[0]}`);
    sfx.eventChime(false);
  }

  public resolveDilemma(choiceId: string) {
    const dil = this.pendingDilemma;
    if (!dil) return;
    sfx.unlock();
    this.pendingDilemma = null;

    if (dil.eventKind === 'dark_execution') {
      if (choiceId === 'execute' && dil.targetNpcId) {
        this.executeNpcById(dil.targetNpcId);
      } else if (choiceId === 'exile' && dil.targetNpcId) {
        const idx = this.npcs.findIndex((n) => n.id === dil.targetNpcId && !n.isVisitor);
        if (idx >= 0) {
          const v = this.npcs[idx];
          this.spawnBurst(v.x, v.y, '#5a4e68', 12, 'circle', 2.2);
          this.npcs.splice(idx, 1);
          if (this.selectedNpcId === v.id) this.selectedNpcId = null;
          for (const o of this.npcs) {
            if (o.targetNpcId === v.id) o.targetNpcId = null;
          }
          this.happiness = Math.max(15, this.happiness - 4);
          this.loyalty = Math.min(100, this.loyalty + 4);
          this.addChronicle('dark', `${v.name} diasingkan keluar perbatasan kerajaan.`);
          this.showToast(`${v.name.split(' ')[0]} diasingkan`);
        }
      } else {
        this.happiness = Math.min(100, this.happiness + 8);
        this.piety = Math.min(100, this.piety + 6);
        this.loyalty = Math.min(100, Math.max(10, this.loyalty + (this.government === 'authoritarian' ? -6 : 4)));
        const target = dil.targetNpcId ? this.npcs.find((n) => n.id === dil.targetNpcId) : null;
        if (target) {
          target.happiness = Math.min(100, target.happiness + 20);
          target.bubble = { text: 'Terima kasih atas pengampunan Paduka!', topic: 'royal', ttl: 5, maxTtl: 5 };
        }
        this.addChronicle('royal', `Pengampunan diberikan untuk ${dil.targetNpcName ?? 'terdakwa'}.`);
        this.showToast('Terdakwa diampuni! (+8 Bahagia)');
        sfx.eventChime(true);
      }
    } else if (dil.eventKind === 'dark_ritual') {
      if (choiceId === 'harvest_dark') {
        this.coins += 45;
        this.resources.gold += 6;
        this.piety = Math.max(0, this.piety - 14);
        this.happiness = Math.max(15, this.happiness - 6);
        this.darknessOverlay = Math.max(this.darknessOverlay, 0.7);
        this.spawnWildMonsterFar();
        this.addChronicle('dark', 'Ritual terlarang dibiarkan: +45 Koin, +6 Emas, namun kesucian meredup.');
        this.showToast('+45 Koin & +6 Emas dari ritual');
        sfx.coin();
      } else {
        this.piety = Math.min(100, this.piety + 14);
        this.happiness = Math.min(100, this.happiness + 6);
        if (this.activeEvent?.kind === 'dark_ritual') {
          this.activeEvent.remaining = 0;
        }
        this.addChronicle('sacred', 'Ritual terlarang dibubarkan oleh utusan kerajaan (+14 Suci).');
        this.showToast('Ritual dibubarkan! (+14 Suci)');
        sfx.eventChime(true);
      }
    } else if (dil.eventKind === 'ancient_ruins') {
      const residents = this.npcs.filter((n) => !n.isVisitor);
      const chosen = residents.length > 0 ? residents[Math.floor(this.rng() * residents.length)] : null;
      if (choiceId === 'claim_ruins') {
        this.coins += 45;
        this.resources.gold += 4;
        if (chosen) {
          this.grantNpcItem(chosen, 'epik', undefined, 'Reruntuhan Kuno');
        }
        this.addChronicle('hero', 'Harta reruntuhan kuno diamankan (+45c, +4 Emas & Item Epik!).');
        this.showToast('+45c, +4 Emas & Item Epik!');
        sfx.eventChime(true);
      } else if (choiceId === 'study_ruins') {
        this.piety = Math.min(100, this.piety + 10);
        if (chosen) {
          this.grantNpcSkill(chosen, 'Prasasti Kuno');
        }
        this.addChronicle('sacred', 'Prasasti kuno dipelajari (+10 Suci & skill baru untuk warga).');
        this.showToast('Ilmu kuno dipelajari! (+10 Suci)');
        sfx.eventChime(true);
      } else {
        this.loyalty = Math.min(100, this.loyalty + 12);
        this.happiness = Math.min(100, this.happiness + 8);
        this.addChronicle('royal', 'Reruntuhan kuno disegel dengan aman (+12 Loyal, +8 Bahagia).');
        this.showToast('Reruntuhan disegel (+12 Loyal)');
        sfx.click();
      }
    } else if (dil.eventKind === 'royal_assembly') {
      if (choiceId === 'subsidy') {
        this.resources.food = Math.max(0, this.resources.food - 12);
        this.happiness = Math.min(100, this.happiness + 14);
        this.loyalty = Math.min(100, this.loyalty + 10);
        for (const npc of this.npcs) {
          if (npc.isVisitor || npc.isDowned) continue;
          npc.happiness = Math.min(100, npc.happiness + 14);
          npc.eventAction = 'cheer';
          npc.eventActionTimer = 6.5;
          if (this.rng() < 0.45) {
            npc.bubble = { text: 'Terima kasih Paduka atas subsidinya!', topic: 'royal', ttl: 4.0, maxTtl: 4.0 };
          }
        }
        this.addChronicle('royal', 'Subsidi pangan disahkan di Sidang Agung (-12 Pangan, +14 Bahagia, +10 Loyal).');
        this.showToast('Subsidi pangan disahkan! Rakyat bersorak!');
        sfx.eventChime(true);
      } else if (choiceId === 'public_works') {
        this.coins = Math.max(0, this.coins - 25);
        this.resources.wood += 12;
        this.resources.stone += 10;
        this.loyalty = Math.min(100, this.loyalty + 6);
        for (const npc of this.npcs) {
          if (npc.isVisitor || npc.isDowned) continue;
          npc.eventAction = 'applaud';
          npc.eventActionTimer = 5.5;
        }
        this.addChronicle('royal', 'Proyek kerja bakti disetujui (-25c, +12 Kayu, +10 Batu).');
        this.showToast('Proyek desa disetujui (+12K +10B)');
        sfx.eventChime(true);
      } else {
        this.coins += 40;
        this.happiness = Math.max(15, this.happiness - 6);
        this.loyalty = Math.min(100, this.loyalty + 4);
        for (const npc of this.npcs) {
          if (npc.isVisitor || npc.isDowned) continue;
          npc.eventAction = 'bow';
          npc.eventActionTimer = 5.0;
        }
        this.addChronicle('royal', 'Pajak perayaan dipungut dari warga (+40c, -6 Bahagia).');
        this.showToast('Pajak perayaan dipungut (+40c)');
        sfx.coin();
      }
    } else if (dil.eventKind === 'coup_attempt') {
      if (choiceId === 'crush_coup') {
        let crushed = 0;
        for (let i = this.enemies.length - 1; i >= 0; i--) {
          const e = this.enemies[i];
          if (e.kind === 'rebel') {
            this.spawnBurst(e.x, e.y, '#9e2d2d', 12, 'spark', 2.6);
            this.enemies.splice(i, 1);
            crushed += 1;
          }
        }
        this.coins = Math.max(0, this.coins - 15);
        this.loyalty = Math.min(100, this.loyalty + 8);
        this.happiness = Math.max(15, this.happiness - 8);
        this.shakeAmount = Math.max(this.shakeAmount, 5.5);
        this.addChronicle('dark', `Kudeta ditumpas tegas (${crushed} pemberontak dihalau).`);
        this.showToast('Kudeta berhasil ditumpas!');
        sfx.eventChime(false);
      } else if (choiceId === 'bribe_rebels') {
        if (this.coins >= 35) {
          this.coins -= 35;
          for (const e of this.enemies) {
            if (e.kind === 'rebel') {
              e.fleeing = true;
              e.bubble = { text: 'Kesepakatan diterima.', topic: 'royal', ttl: 3, maxTtl: 3 };
            }
          }
          this.loyalty = Math.min(100, this.loyalty + 10);
          this.happiness = Math.min(100, this.happiness + 4);
          this.addChronicle('royal', 'Pemimpin pemberontak ditenangkan dengan perundingan (-35 Koin).');
          this.showToast('Pemberontak mundur damai (-35c)');
          sfx.coin();
        } else {
          this.showToast('Koin kurang! Pemberontak tetap bergerak.');
          sfx.error();
        }
      } else {
        this.government = 'democracy';
        this.curfewActive = false;
        this.loyalty = Math.min(100, this.loyalty + 12);
        this.happiness = Math.min(100, this.happiness + 10);
        for (const e of this.enemies) {
          if (e.kind === 'rebel') e.fleeing = true;
        }
        this.addChronicle('royal', 'Paduka membuka jalan Demokrasi; kudeta berakhir damai.');
        this.showToast('Beralih ke Demokrasi! (+12 Loyalitas)');
        sfx.eventChime(true);
      }
    }
    this.emitSnapshot(true);
  }

  public issueBulkCommand(
    scope: BulkTargetScope,
    command: BulkCommandKind,
    customIds: string[] = [],
    job: NpcJob = 'lumberjack',
  ): number {
    sfx.unlock();
    const customSet = new Set(customIds);
    const targets = this.npcs.filter((n) => {
      if (n.isVisitor) return false;
      if (scope === 'all') return true;
      if (scope === 'workers') return n.role !== 'Penjaga' && n.role !== 'Ksatria' && n.role !== 'Petualang';
      if (scope === 'guards') return n.role === 'Penjaga' || n.role === 'Ksatria';
      if (scope === 'adventurers') return n.role === 'Petualang';
      if (scope === 'poor') return getWealthTier(n.coins) === 'poor';
      if (scope === 'normal') return getWealthTier(n.coins) === 'normal';
      if (scope === 'rich') return getWealthTier(n.coins) === 'rich';
      return customSet.has(n.id);
    });

    if (targets.length === 0) {
      this.showToast('Tidak ada warga di kelompok ini');
      sfx.error();
      return 0;
    }

    if (command === 'pay_bonus') {
      const totalCost = targets.length * 15;
      if (this.coins < totalCost) {
        this.showToast(`Butuh ${totalCost} Koin untuk bonus ${targets.length} warga`);
        sfx.error();
        return 0;
      }
      this.coins -= totalCost;
    }

    const hall = this.buildings.find((b) => b.kind === 'hall') ?? this.buildings[0];
    const cx = (hall ? hall.tx : 0) + 0.5;
    const cy = (hall ? hall.ty : 0) + 1.1;

    targets.forEach((npc, idx) => {
      if (command === 'gather_hall') {
        const a = (idx / Math.max(1, targets.length)) * Math.PI * 2;
        npc.localProtocol = 'gather';
        npc.intent = 'group_gather';
        npc.targetX = cx + Math.cos(a) * (1.2 + Math.min(2, targets.length * 0.08));
        npc.targetY = cy + Math.sin(a) * 1.1;
        npc.intentLabel = 'Titah: Berkumpul';
        npc.actionTimer = 4.0;
        if (idx < 3) npc.bubble = { text: 'Menuju Balai sesuai titah!', topic: 'royal', ttl: 3.2, maxTtl: 3.2 };
      } else if (command === 'free') {
        npc.localProtocol = 'free';
        npc.intent = 'idle';
        npc.actionTimer = 0.2;
      } else if (command === 'idle') {
        npc.localProtocol = 'idle';
        npc.intent = 'idle';
        npc.targetX = npc.x;
        npc.targetY = npc.y;
        npc.intentLabel = 'Titah: Diam';
        npc.actionTimer = 7.0;
      } else if (command === 'patrol') {
        const ang = (idx / Math.max(1, targets.length)) * Math.PI * 2;
        npc.localProtocol = 'free';
        npc.intent = 'patrol';
        npc.targetX = Math.cos(ang) * 7.5;
        npc.targetY = Math.sin(ang) * 7.5;
        npc.intentLabel = 'Titah: Patroli desa';
        npc.actionTimer = 1.0;
        if (idx < 2) npc.bubble = { text: 'Siap berpatroli!', topic: 'guard', ttl: 3.2, maxTtl: 3.2 };
      } else if (command === 'hunt_monsters') {
        const boss = this.enemies.find((e) => e.isBoss && !e.fleeing);
        const monster = boss ?? this.enemies.find((e) => e.isMonster && !e.fleeing) ?? this.enemies.find((e) => !e.fleeing);
        npc.localProtocol = 'free';
        if (monster) {
          npc.intent = 'chase_enemy';
          npc.targetEnemyId = monster.id;
          npc.targetX = monster.x;
          npc.targetY = monster.y;
          npc.intentLabel = monster.isBoss ? `Menyerbu ${monster.name}` : `Memburu ${monster.name}`;
          if (idx < 2) npc.bubble = { text: monster.isBoss ? `Serbu bos ${monster.name}!` : `Ayo buru ${monster.name}!`, topic: 'guard', ttl: 3.5, maxTtl: 3.5 };
        } else {
          npc.intent = 'patrol';
          npc.targetX = (this.rng() - 0.5) * 28;
          npc.targetY = (this.rng() - 0.5) * 28;
          npc.intentLabel = 'Mencari monster di hutan';
        }
        npc.actionTimer = 0.4;
      } else if (command === 'assign_job') {
        npc.assignedJob = job;
        npc.localProtocol = 'free';
        npc.orderedByKing = job !== 'auto';
        const label = NPC_JOB_LABELS[job];
        if (job === 'fisher') {
          const spot = this.findNearestFishingSpot(npc.x, npc.y, npc.rareRole?.wanderRadius ?? 28);
          if (spot) {
            npc.intent = 'fish';
            npc.targetX = spot.shoreX + 0.5;
            npc.targetY = spot.shoreY + 0.58;
            npc.fishingWaterTile = { x: spot.waterX, y: spot.waterY };
            npc.fishingTimer = 0;
            npc.intentLabel = 'Memancing (Titah 50/50)';
            npc.actionTimer = 0.5;
          } else {
            npc.intent = 'idle';
            npc.actionTimer = 0.2;
          }
        } else if (job === 'weaver' || job === 'crafter' || job === 'cook' || job === 'trader') {
          const st =
            job === 'trader'
              ? this.buildings.find((b) => b.kind === 'market') ?? hall
              : job === 'crafter'
                ? this.buildings.find((b) => b.kind === 'smithy') ?? hall
                : this.buildings.find((b) => b.kind === 'house') ?? hall;
          npc.intent = 'work_station';
          npc.targetX = (st ? st.tx : 0) + 0.5 + (this.rng() - 0.5) * 1.4;
          npc.targetY = (st ? st.ty + 1.05 : 1.0) + (this.rng() - 0.5) * 0.6;
          npc.intentLabel = `Bekerja: ${label}`;
          npc.actionTimer = 3.5 + this.rng() * 1.4;
        } else if (job === 'guard') {
          npc.intent = 'patrol';
          npc.intentLabel = 'Berpatroli desa';
          npc.actionTimer = 0.5;
        } else {
          npc.intent = 'idle';
          npc.actionTimer = 0.2;
        }
      } else if (command === 'pay_bonus') {
        npc.coins += 15;
        npc.happiness = Math.min(100, npc.happiness + 18);
        npc.magicColor = '#f5d061';
        npc.magicTimer = 2.0;
        npc.magicLabel = 'Bonus!';
        if (idx < 3) npc.bubble = { text: 'Terima kasih atas bonusnya!', topic: 'royal', ttl: 3.5, maxTtl: 3.5 };
      } else if (command === 'salute_royal') {
        const slot = this.getRoyalLineupSlot(idx, targets.length);
        npc.localProtocol = 'free';
        npc.intent = 'salute_line';
        npc.targetX = slot.tx;
        npc.targetY = slot.ty;
        npc.facing = slot.facing;
        npc.saluteTimer = 11.5;
        npc.eventAction = idx < 4 ? 'salute' : idx % 3 === 0 ? 'kneel' : 'bow';
        npc.eventActionTimer = 11.5;
        npc.talkTimer = 0;
        npc.intentLabel = 'Berbaris hormat di lantai kastil';
        if (idx < 3) {
          npc.bubble = {
            text: idx === 0 ? 'Barisan lengkap di lantai kastil!' : 'Hormat kepada Paduka!',
            topic: 'royal',
            ttl: 4.4,
            maxTtl: 4.4,
          };
        }
      }
    });

    const cmdLabels: Record<BulkCommandKind, string> = {
      gather_hall: 'Berkumpul di Balai',
      free: 'Bebas beraktivitas',
      idle: 'Diam di tempat',
      patrol: 'Berpatroli',
      hunt_monsters: 'Berburu monster',
      assign_job: `Kerja: ${NPC_JOB_LABELS[job]}`,
      pay_bonus: 'Bonus 15 Koin',
      salute_royal: 'Baris Hormat Raja',
    };
    this.addChronicle('royal', `Titah massal (${targets.length} warga): ${cmdLabels[command]}.`);
    this.showToast(`${targets.length} warga → ${cmdLabels[command]}`);
    sfx.click();
    this.emitSnapshot(true);
    return targets.length;
  }

  private connectTileToMainRoad(startX: number, startY: number, roadType: RoadType): number {
    const startKey = this.tileKey(startX, startY);
    const queue: Array<{ x: number; y: number }> = [{ x: startX, y: startY }];
    const parent = new Map<string, string | null>();
    parent.set(startKey, null);
    const visited = new Set<string>([startKey]);
    let foundKey: string | null = null;
    let fallbackKey: string | null = null;

    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
    ];

    let steps = 0;
    while (queue.length > 0 && steps < 480) {
      steps += 1;
      const cur = queue.shift()!;
      const curKey = this.tileKey(cur.x, cur.y);

      if (curKey !== startKey) {
        const ct = this.getTile(cur.x, cur.y);
        if (ct.road && ct.roadType === 'player') {
          foundKey = curKey;
          break;
        }
        if (!fallbackKey && ct.road && ct.roadType !== 'none') {
          fallbackKey = curKey;
        }
      }

      if (Math.abs(cur.x - startX) + Math.abs(cur.y - startY) > 24) continue;

      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const nk = this.tileKey(nx, ny);
        if (visited.has(nk)) continue;
        visited.add(nk);
        const nt = this.getTile(nx, ny);
        if (nt.biome === 'water' || nt.biome === 'deep_water' || nt.wall) continue;
        if (nt.buildingId && !nt.road) continue;
        parent.set(nk, curKey);
        queue.push({ x: nx, y: ny });
      }
    }

    const goal = foundKey ?? fallbackKey;
    if (!goal) return 0;

    let laid = 0;
    let trace: string | null = parent.get(goal) ?? null;
    while (trace && trace !== startKey) {
      const [xs, ys] = trace.split(',');
      const tx = Number(xs);
      const ty = Number(ys);
      const tile = this.getTile(tx, ty);
      if (!tile.buildingId && !tile.road && tile.biome !== 'water' && tile.biome !== 'deep_water') {
        tile.prop = 'none';
        tile.road = true;
        tile.roadType = roadType;
        tile.torch = false;
        this.torchKeys.delete(trace);
        this.regrowKeys.delete(trace);
        this.markModified(tile);
        laid += 1;
      }
      trace = parent.get(trace) ?? null;
    }
    return laid;
  }

  private repairDisconnectedNpcRoads() {
    for (const b of this.buildings) {
      if (!b.kind.startsWith('npc_house_') && b.kind !== 'wild_shack') continue;
      const hasAdjRoad =
        this.getTile(b.tx + 1, b.ty).road ||
        this.getTile(b.tx - 1, b.ty).road ||
        this.getTile(b.tx, b.ty + 1).road ||
        this.getTile(b.tx, b.ty - 1).road;
      if (!hasAdjRoad) {
        const tier: RoadType =
          b.wealthTier === 'rich' ? 'npc_rich' : b.wealthTier === 'normal' ? 'npc_normal' : 'npc_poor';
        this.connectTileToMainRoad(b.tx, b.ty, tier);
      }
    }
  }

  private spawnWildMonsterFar() {
    const curMonsters = this.enemies.filter((e) => e.isMonster).length;
    if (curMonsters >= 6) return;
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = this.rng() * Math.PI * 2;
      const dist = 15 + this.rng() * 11;
      const mx = Math.cos(angle) * dist;
      const my = Math.sin(angle) * dist;
      const t = this.getTile(Math.floor(mx), Math.floor(my));
      if (t.biome === 'water' || t.biome === 'deep_water' || t.buildingId) continue;
      const tooCloseToBuilding = this.buildings.some((b) => Math.hypot(b.tx + 0.5 - mx, b.ty + 0.5 - my) < 10.5);
      if (tooCloseToBuilding) continue;
      this.enemies.push(createWildMonster(this.rng, mx, my));
      return;
    }
  }

  public warmChunkSlice(cx: number, cy: number) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let ly = 0; ly < CHUNK_SIZE; ly++) {
        this.getTile(cx * CHUNK_SIZE + lx, cy * CHUNK_SIZE + ly);
      }
    }
  }

  public setNpcJob(npcId: string, job: NpcJob) {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (!npc) return;
    sfx.unlock();
    sfx.click();
    npc.assignedJob = job;
    npc.orderedByKing = job !== 'auto';
    const label = NPC_JOB_LABELS[job];
    if (job === 'fisher') {
      const spot = this.findNearestFishingSpot(npc.x, npc.y, npc.rareRole?.wanderRadius ?? 28);
      if (spot) {
        npc.intent = 'fish';
        npc.targetX = spot.shoreX + 0.5;
        npc.targetY = spot.shoreY + 0.58;
        npc.fishingWaterTile = { x: spot.waterX, y: spot.waterY };
        npc.fishingTimer = 0;
        npc.intentLabel = 'Memancing (Titah 50/50)';
        npc.actionTimer = 0.4;
        npc.bubble = { text: 'Siap memancing! 50% untuk Paduka!', topic: 'work', ttl: 3.6, maxTtl: 3.6 };
      } else {
        npc.intent = 'idle';
        npc.actionTimer = 0.2;
        npc.bubble = { text: 'Belum ketemu tepi air terdekat...', topic: 'mood', ttl: 3.2, maxTtl: 3.2 };
      }
    } else if (job === 'weaver' || job === 'crafter' || job === 'cook' || job === 'trader') {
      const station =
        job === 'trader'
          ? this.buildings.find((b) => b.kind === 'market') ?? this.buildings.find((b) => b.kind === 'hall')
          : job === 'crafter'
            ? this.buildings.find((b) => b.kind === 'smithy') ?? this.buildings.find((b) => b.kind === 'hall')
            : this.buildings.find((b) => b.kind === 'house') ?? this.buildings.find((b) => b.kind === 'hall');
      npc.intent = 'work_station';
      npc.targetX = (station ? station.tx : 0) + 0.5 + (this.rng() - 0.5) * 1.1;
      npc.targetY = (station ? station.ty + 1.05 : 1.0) + (this.rng() - 0.5) * 0.4;
      npc.intentLabel = `Bekerja: ${label}`;
      npc.actionTimer = 4.2;
      npc.bubble = { text: `Siap! Aku mulai ${label.toLowerCase()}.`, topic: 'work', ttl: 3.4, maxTtl: 3.4 };
    } else if (job === 'guard') {
      npc.intent = 'patrol';
      npc.intentLabel = 'Berpatroli desa';
      npc.actionTimer = 0.6;
      npc.bubble = { text: 'Siap menjaga keamanan desa!', topic: 'guard', ttl: 3.4, maxTtl: 3.4 };
    } else {
      npc.intent = 'idle';
      npc.actionTimer = 0.2;
      npc.bubble = {
        text: job === 'auto'
          ? 'Kembali bekerja bebas sesuai pasar.'
          : `Siap! ${label} (bagi hasil 50% Raja / 50% aku)!`,
        topic: job === 'auto' ? 'work' : 'royal',
        ttl: 3.6,
        maxTtl: 3.6,
      };
    }
    this.addChronicle('npc', `Menugaskan ${npc.name.split(' ')[0]} untuk ${label.toLowerCase()}${job !== 'auto' ? ' (titah bagi hasil 50/50)' : ''}.`);
    this.showToast(`${npc.name.split(' ')[0]} → ${label}${job !== 'auto' ? ' (50/50)' : ''}`);
    this.emitSnapshot(true);
  }

  public setSpeed(mult: 1 | 2 | 3) {
    sfx.unlock();
    sfx.click();
    this.speedMultiplier = mult;
    this.emitSnapshot(true);
  }

  public togglePause() {
    if (this.mode === 'PLAYING') this.mode = 'PAUSED';
    else if (this.mode === 'PAUSED') this.mode = 'PLAYING';
    this.emitSnapshot(true);
  }

  public toggleMute(): boolean {
    const next = !sfx.isMuted();
    sfx.setMuted(next);
    this.emitSnapshot(true);
    return next;
  }

  public centerCamera() {
    this.camX = 0;
    this.camY = -1.2;
    this.zoom = 0.94;
    sfx.click();
  }

  public focusPlaza() {
    this.viewMode = 'world';
    this.camX = this.plazaCenter.x + 0.5;
    this.camY = this.plazaCenter.y + 0.35;
    this.zoom = Math.max(0.95, Math.min(1.2, this.zoom));
    sfx.click();
    this.showToast('Alun-Alun Kerajaan');
    this.emitSnapshot(true);
  }

  public focusCastleFloor() {
    const palace = this.buildings.find((b) => b.kind === 'palace') ?? this.buildings.find((b) => b.kind === 'hall');
    this.viewMode = 'world';
    this.camX = (palace ? palace.tx : 0) + 0.5;
    this.camY = (palace ? palace.ty : -3) + 2.2;
    this.zoom = Math.max(0.92, Math.min(1.15, this.zoom));
    sfx.click();
    this.showToast('Lantai Kastil Besar');
    this.emitSnapshot(true);
  }

  /** Creates or upgrades the Grand Castle Floor (7x5), Crimson Royal Carpet, and Alun-Alun Event Plaza (7x5). */
  public ensureRoyalGrounds(isNewWorld = false) {
    const palace = this.buildings.find((b) => b.kind === 'palace') ?? this.buildings.find((b) => b.kind === 'hall');
    const px = palace ? palace.tx : 0;
    const py = palace ? palace.ty : -5;

    const paintFloor = (tx: number, ty: number, floor: TileData['floor']) => {
      const t = this.getTile(tx, ty);
      if (t.biome === 'water' || t.biome === 'deep_water') {
        if (!isNewWorld) return;
        t.biome = 'plains';
      }
      t.floor = floor;
      if (!t.buildingId) {
        t.prop = 'none';
        t.wall = false;
        t.road = false;
        t.roadType = 'none';
        this.regrowKeys.delete(this.tileKey(tx, ty));
      }
      this.markModified(t);
    };

    const placeLantern = (tx: number, ty: number) => {
      const t = this.getTile(tx, ty);
      if (t.buildingId || t.wall || t.biome === 'water' || t.biome === 'deep_water') return;
      t.prop = 'none';
      t.torch = true;
      this.torchKeys.add(this.tileKey(tx, ty));
      this.regrowKeys.delete(this.tileKey(tx, ty));
      this.markModified(t);
    };

    // 1. Grand Castle Floor terrace (7 wide x 5 deep around palace)
    for (let dy = -1; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        paintFloor(px + dx, py + dy, 'castle_floor');
      }
    }

    // 2. Crimson Royal Carpet runner descending southward from Palace entrance
    for (let dy = 1; dy <= 4; dy++) {
      paintFloor(px, py + dy, 'carpet');
    }

    // Place royal corner braziers on the Grand Castle Floor
    if (isNewWorld) {
      placeLantern(px - 3, py - 1);
      placeLantern(px + 3, py - 1);
      placeLantern(px - 3, py + 3);
      placeLantern(px + 3, py + 3);
    } else {
      for (const [lx, ly] of [[px - 3, py + 3], [px + 3, py + 3]]) {
        const lt = this.getTile(lx, ly);
        if (!lt.buildingId && !lt.wall && lt.floor === 'castle_floor' && !lt.torch) {
          placeLantern(lx, ly);
        }
      }
    }

    // 3. Dedicated Alun-Alun Event Plaza (7 wide x 5 deep) south of the Castle Floor
    let plazaFound = false;
    if (!isNewWorld) {
      let sumX = 0;
      let sumY = 0;
      let cnt = 0;
      for (const key of this.modifiedKeys) {
        const t = this.tiles.get(key);
        if (t?.floor === 'plaza') {
          sumX += t.x;
          sumY += t.y;
          cnt += 1;
        }
      }
      if (cnt >= 12) {
        this.plazaCenter = { x: Math.round(sumX / cnt), y: Math.round(sumY / cnt) };
        plazaFound = true;
      }
    }

    if (!plazaFound) {
      // Directly south of castle terrace (px, py + 6) so Carpet connects seamlessly into the Plaza!
      const pCx = px;
      const pCy = py + 6;
      this.plazaCenter = { x: pCx, y: pCy };
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          paintFloor(pCx + dx, pCy + dy, 'plaza');
        }
      }
      // Continue royal carpet seamlessly to the edge of the central medallion
      paintFloor(pCx, pCy - 2, 'carpet');
      paintFloor(pCx, pCy - 1, 'carpet');
      // Add corner plaza lanterns
      for (const [lx, ly] of [[pCx - 3, pCy + 2], [pCx + 3, pCy + 2]]) {
        const lt = this.getTile(lx, ly);
        if (!lt.buildingId && !lt.wall && !lt.torch) {
          placeLantern(lx, ly);
        }
      }
    }
  }

  /** Computes clean, elongated ceremonial formation positions flanking the Royal Carpet & stretching down to the Alun-Alun. */
  public getRoyalLineupSlot(idx: number, total: number): { tx: number; ty: number; facing: number; rank: number; side: -1 | 1 } {
    const palace = this.buildings.find((b) => b.kind === 'palace') ?? this.buildings.find((b) => b.kind === 'hall');
    const centerX = (palace ? palace.tx : 0) + 0.5;
    const startY = (palace ? palace.ty : -5) + 1.5;

    const side: -1 | 1 = idx % 2 === 0 ? -1 : 1;
    const pairIdx = Math.floor(idx / 2);
    // Elongated double column along the carpet (up to 9 rows deep before starting a neat second outer column!)
    const maxRows = Math.max(7, Math.min(10, Math.ceil(total / 2)));
    const rank = Math.floor(pairIdx / maxRows);
    const row = pairIdx % maxRows;
    const tx = centerX + side * (1.22 + rank * 0.92);
    const ty = startY + row * 0.72;
    return { tx, ty, facing: side === -1 ? 1 : -1, rank, side };
  }

  public focusBoss(bossId: string) {
    const boss = this.enemies.find((e) => e.id === bossId);
    if (!boss) return;
    this.camX = boss.x;
    this.camY = boss.y;
    sfx.click();
    this.emitSnapshot(true);
  }

  public focusNpc(npcId: string) {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (npc) {
      this.selectedNpcId = npcId;
      this.camX = npc.x;
      this.camY = npc.y;
      sfx.click();
      this.emitSnapshot(true);
      return;
    }
    const court = this.courtNpcs.find((n) => n.id === npcId);
    if (court) {
      this.selectedNpcId = npcId;
      court.squash = 0.4;
      sfx.bubble();
      this.emitSnapshot(true);
    }
  }

  public enterPalace() {
    if (!this.buildings.some((b) => b.kind === 'palace')) {
      this.showToast('Bangun Istana Singgasana terlebih dahulu!');
      sfx.error();
      return;
    }
    sfx.unlock();
    sfx.eventChime(true);
    this.viewMode = 'palace';
    this.selectedNpcId = null;
    this.resetTransientBuffers();
    if (this.courtNpcs.length === 0) {
      this.courtNpcs = createRoyalCourt(this.rng, this.day);
    }
    const princess = this.courtNpcs.find((n) => n.role === 'Putri');
    if (princess) {
      princess.bubble = { text: 'Selamat datang kembali, Paduka!', topic: 'royal', ttl: 4.8, maxTtl: 4.8 };
    }
    this.showToast('Memasuki Istana Singgasana');
    this.emitSnapshot(true);
  }

  public exitPalace() {
    sfx.unlock();
    sfx.click();
    this.viewMode = 'world';
    this.selectedNpcId = null;
    this.resetTransientBuffers();
    this.unloadDistantChunks(true);
    this.triggerRoyalSalute(true);
    this.emitSnapshot(true);
  }

  public triggerRoyalSalute(silentIfEmpty = false) {
    const residents = this.npcs.filter((n) => !n.isVisitor);
    if (residents.length === 0) {
      if (!silentIfEmpty) this.showToast('Belum ada warga untuk berbaris.');
      return;
    }
    const palace = this.buildings.find((b) => b.kind === 'palace') ?? this.buildings.find((b) => b.kind === 'hall');
    const centerX = (palace ? palace.tx : 0) + 0.5;
    const baseY = (palace ? palace.ty : 0) + 1.5;

    const ordered = [...residents].sort((a, b) => {
      const rank = (r: NpcEntity['role']) => (r === 'Ksatria' ? 0 : r === 'Penjaga' ? 1 : r === 'Petualang' ? 2 : r === 'Pendeta' ? 3 : 4);
      return rank(a.role) - rank(b.role);
    });

    ordered.forEach((npc, idx) => {
      const slot = this.getRoyalLineupSlot(idx, ordered.length);
      npc.intent = 'salute_line';
      npc.targetX = slot.tx;
      npc.targetY = slot.ty;
      npc.facing = slot.facing;
      npc.saluteTimer = 11.5;
      npc.eventAction = idx < 4 ? 'salute' : idx % 3 === 0 ? 'kneel' : 'bow';
      npc.eventActionTimer = 11.5;
      npc.talkTimer = 0;
      npc.actionTimer = 1.0;
      npc.intentLabel = 'Berbaris hormat di lantai kastil';
      if (idx < 3) {
        npc.bubble = {
          text: idx === 0 ? 'Hormat kepada Paduka!' : idx === 1 ? 'Barisan siap di lantai kastil!' : 'Selamat datang, Raja kami!',
          topic: 'royal',
          ttl: 4.8,
          maxTtl: 4.8,
        };
      }
    });

    if (!silentIfEmpty) {
      sfx.eventChime(true);
      this.addChronicle('royal', `${ordered.length} warga & ksatria berbaris memanjang di lantai kastil menghormati Raja.`);
      this.showToast('Warga berbaris hormat di lantai kastil!');
      this.emitSnapshot(true);
    } else {
      this.showToast('Pasukan berbaris menyambut kedatangan Raja!');
    }
  }

  public getNpcTaxRate(): number {
    const base = this.government === 'authoritarian' ? 0.30 : 0.14;
    const mod = this.taxLevel === 'high' ? 0.10 : this.taxLevel === 'low' ? -0.06 : 0;
    return Math.max(0.05, Math.min(0.48, base + mod));
  }

  private sendNpcToEnterBuilding(npc: NpcEntity, b: BuildingInstance, durationSec: number, label: string) {
    npc.targetBuildingId = b.id;
    npc.targetX = b.tx + 0.5;
    npc.targetY = b.ty + 0.92;
    npc.intent = 'enter_building';
    npc.intentLabel = label;
    npc.insideTimer = durationSec;
    npc.actionTimer = 0.25;
  }

  private findShelterBuilding(npc: NpcEntity): BuildingInstance | undefined {
    const candidates = this.buildings.filter(
      (b) =>
        b.kind === 'house' ||
        b.kind === 'manor' ||
        b.kind === 'inn' ||
        b.kind === 'bathhouse' ||
        b.kind === 'temple' ||
        b.kind === 'hall' ||
        b.kind === 'palace' ||
        b.kind === 'barracks' ||
        b.kind.startsWith('npc_house_'),
    );
    if (candidates.length === 0) return this.buildings[0];
    return candidates.sort(
      (a, b) => Math.hypot(a.tx - npc.x, a.ty - npc.y) - Math.hypot(b.tx - npc.x, b.ty - npc.y),
    )[0];
  }

  private dropCarriedNpc(carrier: NpcEntity) {
    if (!carrier.carryingNpcId) return;
    const carried = this.npcs.find((n) => n.id === carrier.carryingNpcId);
    if (carried) {
      carried.carriedByNpcId = null;
      carried.x = carrier.x + 0.15;
      carried.y = carrier.y + 0.1;
      carried.targetX = carried.x;
      carried.targetY = carried.y;
      if (carried.isDowned) {
        carried.intent = 'downed';
        carried.intentLabel = 'Pingsan (menunggu diselamatkan)';
      }
    }
    carrier.carryingNpcId = null;
  }

  public downNpc(npc: NpcEntity, attackerName: string) {
    if (npc.isDowned) return;
    // Drop anyone this NPC was carrying so nobody gets stuck
    this.dropCarriedNpc(npc);

    npc.hp = 0;
    npc.isDowned = true;
    npc.downedBy = attackerName;
    npc.carriedByNpcId = null;
    npc.insideBuildingId = null;
    npc.insideTimer = 0;
    npc.targetEnemyId = null;
    npc.targetBuildingId = null;
    npc.targetNpcId = null;
    npc.intent = 'downed';
    npc.intentLabel = `Pingsan (serangan ${attackerName})`;
    npc.targetX = npc.x;
    npc.targetY = npc.y;
    npc.talkTimer = 0;
    npc.bubble = {
      text: 'Tolong... aku pingsan! Bopong aku!',
      topic: 'mood',
      ttl: 5.5,
      maxTtl: 5.5,
    };

    // Release other NPCs that were targeting this NPC for chat/social
    for (const other of this.npcs) {
      if (other.id !== npc.id && other.targetNpcId === npc.id && other.intent === 'socialize') {
        other.targetNpcId = null;
        other.intent = 'idle';
      }
    }

    this.spawnBurst(npc.x, npc.y - 0.15, '#b82828', 14, 'circle', 2.8);
    this.spawnFloatText(npc.x, npc.y - 0.5, `${npc.name.split(' ')[0]} PINGSAN!`, '#fca5a5');
    this.addChronicle('death', `${npc.name} (${npc.role}) pingsan tergeletak diserang ${attackerName}! Butuh warga lain membopongnya.`);
    this.showToast(`${npc.name.split(' ')[0]} pingsan! Kirim penyelamat!`);
    this.happiness = Math.max(0, this.happiness - 3);
    sfx.error();

    // Nearby witnesses react & remember
    for (const witness of this.npcs) {
      if (witness.id !== npc.id && !witness.isDowned && Math.hypot(witness.x - npc.x, witness.y - npc.y) < 11) {
        witness.happiness = Math.max(15, witness.happiness - 4);
        this.pushMemory(witness, {
          id: `mem_down_${Date.now()}_${witness.id}`,
          day: this.day,
          kind: 'event',
          summary: `Melihat ${npc.name} tergeletak pingsan diserang ${attackerName}.`,
          sentiment: -1,
        });
        if (!witness.insideBuildingId && !witness.carryingNpcId && this.rng() < 0.65) {
          witness.bubble = {
            text: `Gawat! ${npc.name.split(' ')[0]} pingsan! Tolong bopong!`,
            topic: 'mood',
            ttl: 3.8,
            maxTtl: 3.8,
          };
        }
      }
    }

    this.dispatchRescuer(npc.id, true);
    this.emitSnapshot(true);
  }

  public dispatchRescuer(downedId: string, silent = false): boolean {
    const downed = this.npcs.find((n) => n.id === downedId && n.isDowned);
    if (!downed) return false;
    if (downed.carriedByNpcId) {
      if (!silent) this.showToast(`${downed.name.split(' ')[0]} sedang dibopong menuju tempat aman.`);
      return true;
    }
    const alreadyRescuing = this.npcs.find(
      (n) => !n.isDowned && !n.isVisitor && (n.intent === 'rescue_npc' || n.intent === 'carry_npc') && n.targetNpcId === downedId,
    );
    if (alreadyRescuing) {
      if (!silent) this.showToast(`${alreadyRescuing.name.split(' ')[0]} sudah menuju untuk membopong ${downed.name.split(' ')[0]}.`);
      return true;
    }

    const candidates = this.npcs.filter(
      (n) =>
        n.id !== downedId &&
        !n.isVisitor &&
        !n.isDowned &&
        !n.carriedByNpcId &&
        !n.carryingNpcId &&
        n.intent !== 'rescue_npc' &&
        n.intent !== 'carry_npc' &&
        n.intent !== 'retreat_boss' &&
        (n.hp ?? n.maxHp ?? 10) >= Math.max(2, (n.maxHp ?? 10) * 0.25),
    );
    if (candidates.length === 0) {
      if (!silent) this.showToast('Belum ada warga sehat yang bebas untuk menyelamatkan.');
      return false;
    }

    // Prefer Pendeta, squadmates, friends, or nearest healthy resident
    candidates.sort((a, b) => {
      const score = (x: NpcEntity) => {
        let s = Math.hypot(x.x - downed.x, x.y - downed.y);
        if (x.insideBuildingId) s += 3;
        if (x.role === 'Pendeta') s -= 9;
        if (downed.squadId && x.squadId === downed.squadId) s -= 6;
        if ((x.relationships[downed.id]?.score ?? 0) > 20) s -= 4;
        if (x.intent === 'chase_enemy') s += 4;
        return s;
      };
      return score(a) - score(b);
    });

    const rescuer = candidates[0];
    if (rescuer.insideBuildingId) {
      const b = this.buildings.find((x) => x.id === rescuer.insideBuildingId);
      rescuer.insideBuildingId = null;
      rescuer.insideTimer = 0;
      if (b) {
        rescuer.x = b.tx + 0.5;
        rescuer.y = b.ty + 1.05;
      }
    }
    rescuer.targetEnemyId = null;
    rescuer.targetBuildingId = null;
    rescuer.targetNpcId = downed.id;
    rescuer.intent = 'rescue_npc';
    rescuer.intentLabel = `Menolong ${downed.name.split(' ')[0]}`;
    rescuer.targetX = downed.x;
    rescuer.targetY = downed.y;
    rescuer.talkTimer = 0;
    rescuer.bubble = {
      text: `Tahan ${downed.name.split(' ')[0]}! Aku datang membopongmu!`,
      topic: 'guard',
      ttl: 3.6,
      maxTtl: 3.6,
    };
    if (!silent) {
      this.showToast(`${rescuer.name.split(' ')[0]} berlari menolong ${downed.name.split(' ')[0]}!`);
      sfx.click();
      this.emitSnapshot(true);
    }
    return true;
  }

  private reviveDownedNpc(rescuer: NpcEntity, downed: NpcEntity) {
    rescuer.carryingNpcId = null;
    rescuer.targetNpcId = null;
    rescuer.targetBuildingId = null;
    rescuer.intent = 'idle';
    rescuer.intentLabel = 'Beristirahat usai menolong';
    rescuer.actionTimer = 1.2;
    rescuer.stats = rescuer.stats ?? createEmptyNpcStats();
    rescuer.stats.rescuesDone = (rescuer.stats.rescuesDone ?? 0) + 1;

    downed.carriedByNpcId = null;
    downed.isDowned = false;
    downed.downedBy = null;
    downed.maxHp = downed.maxHp ?? getRoleMaxHp(downed.role);
    downed.hp = Math.max(4, Math.round(downed.maxHp * 0.55));
    downed.energy = Math.max(45, downed.energy);
    downed.happiness = Math.min(100, downed.happiness + 18);
    downed.retreatCooldown = 10;
    downed.intent = 'rest';
    downed.intentLabel = 'Sadar kembali (pulih)';
    downed.actionTimer = 2.0;
    downed.x = rescuer.x + 0.35;
    downed.y = rescuer.y + 0.1;
    downed.targetX = downed.x;
    downed.targetY = downed.y;

    this.updateRelationship(rescuer, downed, 25, 'Menyelamatkan saat pingsan');
    this.updateRelationship(downed, rescuer, 30, 'Diselamatkan saat pingsan');

    rescuer.bubble = {
      text: `${downed.name.split(' ')[0]} sudah selamat!`,
      topic: 'sacred',
      ttl: 4.0,
      maxTtl: 4.0,
    };
    downed.bubble = {
      text: `Terima kasih ${rescuer.name.split(' ')[0]}! Aku hidup lagi!`,
      topic: 'mood',
      ttl: 4.2,
      maxTtl: 4.2,
    };

    if (this.rng() < 0.35) {
      this.grantNpcSkill(rescuer, `Menyelamatkan ${downed.name}`);
    } else if (this.rng() < 0.45) {
      this.grantNpcItem(rescuer, 'langka', 'charm', 'Imbalan Penyelamat');
    }
    rescuer.coins += 10;
    this.pushMemory(rescuer, {
      id: `mem_rescue_${Date.now()}_${rescuer.id}`,
      day: this.day,
      kind: 'event',
      subjectName: downed.name,
      summary: `Membopong dan menyelamatkan ${downed.name} hingga sadar kembali (+10c).`,
      sentiment: 3,
    });
    this.pushMemory(downed, {
      id: `mem_saved_${Date.now()}_${downed.id}`,
      day: this.day,
      kind: 'event',
      subjectName: rescuer.name,
      summary: `Diselamatkan dan dibopong oleh ${rescuer.name} saat pingsan!`,
      sentiment: 3,
    });
    this.spawnBurst(downed.x, downed.y - 0.15, '#4ade80', 14, 'spark', 2.8);
    this.spawnBurst(downed.x, downed.y - 0.15, '#fde047', 10, 'circle', 2.2);
    this.spawnFloatText(downed.x, downed.y - 0.55, `${downed.name.split(' ')[0]} SELAMAT!`, '#86efac');
    this.addChronicle('hero', `${rescuer.name.split(' ')[0]} membopong dan menghidupkan kembali ${downed.name}!`);
    this.showToast(`${downed.name.split(' ')[0]} diselamatkan oleh ${rescuer.name.split(' ')[0]}!`);
    this.happiness = Math.min(100, this.happiness + 4);
    sfx.eventChime(true);
    this.emitSnapshot(true);
  }

  public retreatFromBoss(npc: NpcEntity, enemy?: EnemyEntity) {
    if (npc.isDowned || npc.carryingNpcId) return;
    npc.targetEnemyId = null;
    npc.targetNpcId = null;
    npc.retreatCooldown = 14;
    npc.intent = 'retreat_boss';
    npc.intentLabel = enemy?.isBoss ? `Mundur dari ${enemy.name}!` : 'Mundur & minta bantuan!';

    const shelter = this.findShelterBuilding(npc);
    if (shelter) {
      npc.targetBuildingId = shelter.id;
      npc.targetX = shelter.tx + 0.5;
      npc.targetY = shelter.ty + 1.05;
    } else if (enemy) {
      const ang = Math.atan2(npc.y - enemy.y, npc.x - enemy.x);
      npc.targetX = npc.x + Math.cos(ang) * 9;
      npc.targetY = npc.y + Math.sin(ang) * 9;
    } else {
      npc.targetX = 0;
      npc.targetY = 0;
    }

    npc.bubble = {
      text: enemy?.isBoss
        ? `Menyerah! ${enemy.name} terlalu kuat! Minta bantuan!`
        : 'Mundur! Darahku sekarat! Butuh bantuan!',
      topic: 'mood',
      ttl: 4.2,
      maxTtl: 4.2,
    };
    this.spawnFloatText(npc.x, npc.y - 0.55, 'MUNDUR!', '#f8fafc');
    this.addChronicle('guard', `${npc.name.split(' ')[0]} menyerah sementara dan mundur dari ${enemy?.name ?? 'pertarungan'} sambil meminta bantuan!`);

    // Call up to 2 healthy nearby allies/squadmates to intercept the boss!
    if (enemy && !enemy.fleeing) {
      const reinforcements = this.npcs
        .filter(
          (a) =>
            a.id !== npc.id &&
            !a.isVisitor &&
            !a.isDowned &&
            !a.carryingNpcId &&
            !a.insideBuildingId &&
            a.intent !== 'rescue_npc' &&
            a.intent !== 'carry_npc' &&
            a.intent !== 'retreat_boss' &&
            (a.hp ?? a.maxHp ?? 10) > (a.maxHp ?? 10) * 0.55 &&
            (a.role === 'Penjaga' || a.role === 'Ksatria' || a.role === 'Petualang' || a.role === 'Pendeta' || a.squadId === npc.squadId) &&
            Math.hypot(a.x - npc.x, a.y - npc.y) < 18,
        )
        .sort((a, b) => Math.hypot(a.x - npc.x, a.y - npc.y) - Math.hypot(b.x - npc.x, b.y - npc.y))
        .slice(0, 2);

      for (const ally of reinforcements) {
        if (ally.role === 'Pendeta') {
          ally.intent = 'idle';
          ally.targetX = npc.targetX;
          ally.targetY = npc.targetY;
          ally.bubble = { text: `Sini ${npc.name.split(' ')[0]}! Aku bantu rawat!`, topic: 'sacred', ttl: 3.4, maxTtl: 3.4 };
        } else {
          ally.intent = 'chase_enemy';
          ally.targetEnemyId = enemy.id;
          ally.intentLabel = `Membantu lawan ${enemy.name}`;
          ally.bubble = { text: `Lari ke belakang! Kami tahan ${enemy.name}!`, topic: 'guard', ttl: 3.6, maxTtl: 3.6 };
        }
      }
    }
    this.emitSnapshot(true);
  }

  public retreatNpcById(npcId: string) {
    const npc = this.npcs.find((n) => n.id === npcId && !n.isVisitor && !n.isDowned);
    if (!npc) return;
    const enemy = npc.targetEnemyId ? this.enemies.find((e) => e.id === npc.targetEnemyId) : this.enemies.find((e) => e.isBoss && !e.fleeing);
    this.retreatFromBoss(npc, enemy);
    this.showToast(`${npc.name.split(' ')[0]} diperintahkan mundur & minta bantuan.`);
    sfx.click();
  }

  private autoManageRescues() {
    for (const n of this.npcs) {
      if (!n.isDowned || n.carriedByNpcId) continue;
      const hasRescuer = this.npcs.some(
        (r) => !r.isDowned && (r.intent === 'rescue_npc' || r.intent === 'carry_npc') && r.targetNpcId === n.id,
      );
      if (!hasRescuer) {
        this.dispatchRescuer(n.id, true);
      }
    }
  }

  private killNpc(npc: NpcEntity, attackerName: string) {
    const idx = this.npcs.indexOf(npc);
    if (idx < 0) return;
    this.dropCarriedNpc(npc);
    this.npcDeathCount += 1;
    const deadId = npc.id;
    this.removeNpcFromSquad(deadId, true);
    this.npcs.splice(idx, 1);
    if (this.selectedNpcId === deadId) this.selectedNpcId = null;
    for (const other of this.npcs) {
      if (other.targetNpcId === deadId) {
        other.targetNpcId = null;
        if (other.intent === 'socialize' || other.intent === 'rescue_npc' || other.intent === 'carry_npc') other.intent = 'idle';
      }
    }

    this.spawnBurst(npc.x, npc.y - 0.2, '#b82828', 16, 'circle', 3.4);
    this.spawnBurst(npc.x, npc.y - 0.2, '#2d1e24', 10, 'square', 2.4);
    this.spawnFloatText(npc.x, npc.y - 0.5, `${npc.name.split(' ')[0]} gugur!`, '#ff8a80');
    this.addChronicle('death', `${npc.name} (${npc.role}) gugur diserang ${attackerName}!`);
    this.showToast(`${npc.name.split(' ')[0]} gugur akibat ${attackerName}`);
    this.happiness = Math.max(0, this.happiness - 6);
    this.loyalty = Math.max(0, this.loyalty - 3);
    sfx.error();

    // Nearby NPCs grieve & remember the tragedy
    for (const witness of this.npcs) {
      if (Math.hypot(witness.x - npc.x, witness.y - npc.y) < 10) {
        witness.happiness = Math.max(15, witness.happiness - 8);
        this.pushMemory(witness, {
          id: `mem_dead_${Date.now()}_${Math.floor(Math.random() * 999)}`,
          day: this.day,
          kind: 'event',
          summary: `Menyaksikan ${npc.name} gugur diserang ${attackerName}.`,
          sentiment: -2,
        });
        if (!witness.insideBuildingId && this.rng() < 0.7) {
          witness.bubble = { text: `Tidak! ${npc.name.split(' ')[0]} gugur!`, topic: 'mood', ttl: 4.5, maxTtl: 4.5 };
        }
      }
    }
    this.emitSnapshot(true);
  }

  private coordinateEventFormation(evt: WorldEvent) {
    const residents = this.npcs.filter(
      (n) => !n.isVisitor && !n.isDowned && !n.carryingNpcId && n.intent !== 'rescue_npc' && n.intent !== 'carry_npc' && n.intent !== 'retreat_boss',
    );
    if (residents.length === 0) return;
    const hall = this.buildings.find((b) => b.kind === 'hall') ?? this.buildings[0];
    const market = this.buildings.find((b) => b.kind === 'market') ?? hall;
    const palace = this.buildings.find((b) => b.kind === 'palace') ?? hall;
    const temple = this.buildings.find((b) => b.kind === 'temple') ?? hall;
    const farm = this.buildings.find((b) => b.kind === 'farm') ?? hall;
    const mine = this.buildings.find((b) => b.kind === 'mine_gold' || b.kind === 'quarry') ?? market;
    const waterB = this.buildings.find((b) => b.kind === 'fountain' || b.kind === 'bathhouse') ?? hall;
    const cx = this.plazaCenter.x + 0.5;
    const cy = this.plazaCenter.y + 0.5;

    // Clear indoor state only when a ceremonial/public gathering calls citizens outside
    const pullOutside = (npc: NpcEntity) => {
      if (npc.insideBuildingId) {
        const b = this.buildings.find((x) => x.id === npc.insideBuildingId);
        npc.insideBuildingId = null;
        npc.insideTimer = 0;
        if (b) {
          npc.x = b.tx + 0.5;
          npc.y = b.ty + 1.05;
        }
      }
    };

    if (evt.kind === 'royal_tribute') {
      // Neat elongated royal lineup along the Grand Castle Floor & Royal Carpet!
      const ordered = [...residents].sort((a, b) => {
        const rank = (r: NpcEntity['role']) => (r === 'Ksatria' ? 0 : r === 'Penjaga' ? 1 : r === 'Pendeta' ? 2 : r === 'Petualang' ? 3 : 4);
        return rank(a.role) - rank(b.role);
      });
      ordered.forEach((npc, idx) => {
        pullOutside(npc);
        const slot = this.getRoyalLineupSlot(idx, ordered.length);
        npc.intent = 'salute_line';
        npc.targetX = slot.tx;
        npc.targetY = slot.ty;
        npc.facing = slot.facing;
        npc.saluteTimer = 18;
        npc.eventAction = idx < 2 ? 'present_gift' : idx < 6 ? 'salute' : idx % 2 === 0 ? 'kneel' : 'bow';
        npc.eventActionTimer = 18;
        npc.intentLabel =
          idx < 2 ? 'Mempersembahkan upeti kerajaan'
            : idx < 6 ? 'Berbaris hormat di lantai kastil'
              : 'Membungkuk menghormati Raja';
        npc.magicColor = '#f5c242';
        npc.magicTimer = 4.0;
        if (idx % 2 === 0 || idx < 3) {
          npc.bubble = {
            text: idx < 2 ? 'Upeti tulus untuk Paduka!' : idx < 6 ? 'Hormat setinggi-tingginya!' : 'Hidup Paduka Raja!',
            topic: 'royal',
            ttl: 5.0,
            maxTtl: 5.0,
          };
        }
      });
    } else if (evt.kind === 'royal_parade') {
      // Grand elongated column marching straight along the carpet from Alun-Alun to the Castle Floor!
      const ordered = [...residents].sort((a, b) => {
        const rank = (r: NpcEntity['role']) => (r === 'Ksatria' ? 0 : r === 'Penjaga' ? 1 : r === 'Penyair' ? 2 : r === 'Petualang' ? 3 : 4);
        return rank(a.role) - rank(b.role);
      });
      ordered.forEach((npc, idx) => {
        pullOutside(npc);
        const slot = this.getRoyalLineupSlot(idx, ordered.length);
        npc.intent = 'salute_line';
        npc.targetX = slot.tx;
        npc.targetY = slot.ty + 0.35;
        npc.facing = slot.facing;
        npc.saluteTimer = 17;
        npc.eventAction = idx < 4 ? 'salute' : idx % 2 === 0 ? 'cheer' : 'applaud';
        npc.eventActionTimer = 17;
        npc.intentLabel = idx < 4 ? 'Memimpin parade agung' : 'Bersorak di barisan parade';
        if (idx < 4 || idx % 3 === 0) {
          npc.bubble = {
            text: idx < 4 ? 'Maju dalam parade kerajaan!' : 'Megah sekali barisan kita!',
            topic: 'royal',
            ttl: 4.8,
            maxTtl: 4.8,
          };
        }
      });
    } else if (evt.kind === 'plaza_feast') {
      // Joyful Alun-Alun feast circle with dancing, cheering, and applauding!
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const a = (i / residents.length) * Math.PI * 2;
        const r = 1.65 + (i % 2) * 0.9;
        npc.intent = 'event_coord';
        npc.targetX = cx + Math.cos(a) * r;
        npc.targetY = cy + Math.sin(a) * (r * 0.72);
        npc.facing = Math.cos(a) >= 0 ? -1 : 1;
        npc.actionTimer = 14;
        npc.eventAction = i % 3 === 0 ? 'dance' : i % 3 === 1 ? 'cheer' : 'applaud';
        npc.eventActionTimer = 15;
        npc.intentLabel = npc.eventAction === 'dance' ? 'Menari di pesta alun-alun' : npc.eventAction === 'cheer' ? 'Bersorak meriah' : 'Bertepuk tangan gembira';
        if (i % 2 === 0) {
          npc.bubble = {
            text: npc.eventAction === 'dance' ? 'Ayo menari di alun-alun!' : 'Jamuan hari ini lezat sekali!',
            topic: 'event',
            ttl: 4.6,
            maxTtl: 4.6,
          };
        }
      });
    } else if (evt.kind === 'royal_assembly') {
      // Crisp semicircle council on the Alun-Alun facing northward toward the Castle Floor!
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const row = i < 7 ? 0 : 1;
        const rowItems = row === 0 ? Math.min(7, residents.length) : Math.max(1, residents.length - 7);
        const idxInRow = row === 0 ? i : i - 7;
        const spread = (idxInRow - (rowItems - 1) / 2) * 0.85;
        npc.intent = 'event_coord';
        npc.targetX = cx + spread;
        npc.targetY = cy - 0.1 + row * 0.95;
        npc.facing = spread <= 0 ? 1 : -1;
        npc.actionTimer = 15;
        npc.eventAction = i % 3 === 0 ? 'debate' : i % 3 === 1 ? 'kneel' : 'bow';
        npc.eventActionTimer = 16;
        npc.intentLabel = npc.eventAction === 'debate' ? 'Menyampaikan aspirasi rakyat' : 'Menyimak titah sidang';
        if (i === 0 || i === 3) {
          npc.bubble = {
            text: i === 0 ? 'Kami menunggu keputusan Paduka!' : 'Demi kemakmuran kerajaan!',
            topic: 'royal',
            ttl: 5.0,
            maxTtl: 5.0,
          };
        }
      });
    } else if (evt.kind === 'festival' || evt.kind === 'heroic_awakening' || evt.kind === 'bard_troupe' || evt.kind === 'royal_tournament') {
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const isFighter = evt.kind === 'royal_tournament' && (i < 2 || (residents.length > 5 && i < 4 && (npc.role === 'Ksatria' || npc.role === 'Penjaga' || npc.role === 'Petualang')));
        if (isFighter) {
          const side = i % 2 === 0 ? -1 : 1;
          npc.intent = 'event_coord';
          npc.targetX = cx + side * 0.72;
          npc.targetY = cy + (i >= 2 ? 0.5 : -0.25);
          npc.facing = -side;
          npc.actionTimer = 14;
          npc.eventAction = 'spar';
          npc.eventActionTimer = 15;
          npc.intentLabel = 'Berduel di ring alun-alun';
          npc.bubble = { text: 'Tunjukkan kemampuan terbaikmu!', topic: 'guard', ttl: 4.5, maxTtl: 4.5 };
          return;
        }
        if (evt.kind === 'heroic_awakening' && i === 0) {
          npc.intent = 'salute_line';
          npc.targetX = cx;
          npc.targetY = (palace ? palace.ty : -5) + 2.5;
          npc.saluteTimer = 12;
          npc.eventAction = 'salute';
          npc.eventActionTimer = 12;
          npc.intentLabel = 'Menerima penghormatan di karpet merah';
          npc.bubble = { text: 'Aku bersumpah melindungi negeri ini!', topic: 'sacred', ttl: 5.0, maxTtl: 5.0 };
          return;
        }
        const a = (i / residents.length) * Math.PI * 2;
        const r = evt.kind === 'royal_tournament' ? 2.15 + (i % 2) * 0.5 : 1.9 + (i % 2) * 0.65;
        npc.intent = 'event_coord';
        npc.targetX = cx + Math.cos(a) * r;
        npc.targetY = cy + Math.sin(a) * (r * 0.74);
        npc.facing = Math.cos(a) >= 0 ? -1 : 1;
        npc.actionTimer = 14;
        npc.eventAction =
          evt.kind === 'festival' ? (i % 2 === 0 ? 'dance' : 'cheer')
            : evt.kind === 'bard_troupe' ? (i % 2 === 0 ? 'applaud' : 'dance')
              : evt.kind === 'royal_tournament' ? 'cheer'
                : 'salute';
        npc.eventActionTimer = 14;
        npc.intentLabel =
          evt.kind === 'festival' ? 'Menari di festival alun-alun'
            : evt.kind === 'bard_troupe' ? 'Menikmati musik penyair'
              : evt.kind === 'royal_tournament' ? 'Menyoraki duel ksatria'
                : 'Memberi hormat kepada pahlawan';
        if (npc.abilities[0]) {
          npc.magicColor = npc.abilities[0].color;
          npc.magicTimer = 4.2;
        }
        if (i % 3 === 0) {
          npc.bubble = {
            text:
              evt.kind === 'festival' ? 'Hidup kerajaan kita!'
                : evt.kind === 'bard_troupe' ? 'Lagu penyair ini indah sekali!'
                  : evt.kind === 'royal_tournament' ? 'Ayo dukung para ksatria!'
                    : 'Pahlawan sejati telah bangkit!',
            topic: 'event',
            ttl: 4.5,
            maxTtl: 4.5,
          };
        }
      });
    } else if (evt.kind === 'sacred_blessing') {
      const tx = (temple && temple.kind === 'temple' ? temple.tx : this.plazaCenter.x) + 0.5;
      const ty = (temple && temple.kind === 'temple' ? temple.ty + 1.5 : this.plazaCenter.y);
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const col = (i % 4) - 1.5;
        const row = Math.floor(i / 4);
        npc.intent = 'event_coord';
        npc.targetX = tx + col * 0.85;
        npc.targetY = ty + row * 0.8;
        npc.facing = 1;
        npc.actionTimer = 10;
        npc.eventAction = i % 2 === 0 ? 'pray' : 'kneel';
        npc.eventActionTimer = 12;
        npc.intentLabel = 'Berdoa khusyuk bersama';
        npc.magicColor = '#f2c94c';
        npc.magicTimer = 4.5;
        if (i === 0 || npc.role === 'Pendeta') {
          npc.bubble = { text: 'Berkah suci menaungi alun-alun.', topic: 'sacred', ttl: 4.4, maxTtl: 4.4 };
        }
      });
    } else if (evt.kind === 'dark_execution') {
      // Dramatic plaza execution crowd: guards flank the block, residents form an attentive semicircle in the alun-alun!
      let guardIdx = 0;
      let civIdx = 0;
      const civTotal = Math.max(1, residents.filter((r) => r.role !== 'Penjaga' && r.role !== 'Ksatria').length);
      residents.forEach((npc) => {
        pullOutside(npc);
        npc.intent = 'event_coord';
        if (npc.role === 'Penjaga' || npc.role === 'Ksatria') {
          const side = guardIdx % 2 === 0 ? -1 : 1;
          npc.targetX = cx + side * (1.0 + Math.floor(guardIdx / 2) * 0.7);
          npc.targetY = cy + 0.15;
          npc.facing = -side;
          npc.intentLabel = 'Mengawal pelaksanaan sidang';
          npc.eventAction = 'salute';
          npc.eventActionTimer = 10;
          if (guardIdx === 0) {
            npc.bubble = { text: 'Warga, saksikan sidang alun-alun!', topic: 'royal', ttl: 4.8, maxTtl: 4.8 };
          }
          guardIdx += 1;
        } else {
          const a = Math.PI * (0.12 + (civIdx / Math.max(1, civTotal - 1)) * 0.76);
          const r = 2.35 + (civIdx % 2) * 0.5;
          npc.targetX = cx + Math.cos(a) * r;
          npc.targetY = cy + Math.sin(a) * (r * 0.8);
          npc.facing = Math.cos(a) >= 0 ? -1 : 1;
          npc.eventAction = civIdx % 2 === 0 ? 'debate' : 'kneel';
          npc.eventActionTimer = 10;
          npc.intentLabel = 'Berkumpul menyaksikan sidang';
          if (civIdx % 3 === 0) {
            npc.bubble = { text: 'Mengerikan... sidang digelar di alun-alun!', topic: 'mood', ttl: 4.5, maxTtl: 4.5 };
          }
          civIdx += 1;
        }
        npc.actionTimer = 9.5;
      });
    } else if (evt.kind === 'dark_eclipse' || evt.kind === 'dark_plague' || evt.kind === 'storm') {
      residents.forEach((npc, i) => {
        const isDefender = npc.role === 'Penjaga' || npc.role === 'Ksatria' || npc.role === 'Petualang';
        if (isDefender) {
          pullOutside(npc);
          const a = (i / residents.length) * Math.PI * 2;
          npc.intent = 'event_coord';
          npc.targetX = cx + Math.cos(a) * 3.4;
          npc.targetY = cy + Math.sin(a) * 2.7;
          npc.actionTimer = 6.0;
          npc.intentLabel = 'Siaga menjaga warga dari bahaya';
        } else {
          const shelter = this.findShelterBuilding(npc);
          if (shelter) {
            this.sendNpcToEnterBuilding(
              npc,
              shelter,
              9 + this.rng() * 5,
              evt.kind === 'dark_plague' ? 'Berlindung dari wabah' : evt.kind === 'storm' ? 'Berteduh dari badai' : 'Masuk gedung saat gelap gulita',
            );
            if (i % 3 === 0) {
              npc.bubble = {
                text: evt.kind === 'storm' ? 'Hujan deras! Cepat masuk gedung!' : 'Cepat berlindung ke dalam!',
                topic: 'mood',
                ttl: 3.6,
                maxTtl: 3.6,
              };
            }
          }
        }
      });
    } else if (evt.kind === 'coup_attempt' || evt.kind === 'dark_riot') {
      const px = (palace ? palace.tx : 0) + 0.5;
      const py = (palace ? palace.ty : 0) + 1.3;
      residents.forEach((npc, i) => {
        const isDefender = npc.role === 'Penjaga' || npc.role === 'Ksatria';
        if (isDefender) {
          pullOutside(npc);
          npc.intent = 'event_coord';
          npc.targetX = px + (i % 2 === 0 ? -1.45 : 1.45);
          npc.targetY = py + 0.4 + (Math.floor(i / 2) % 2) * 0.7;
          npc.intentLabel = 'Membentuk barisan perisai istana';
          npc.actionTimer = 5.5;
          if (i % 2 === 0) {
            npc.bubble = { text: 'Lindungi takhta! Bentuk barisan!', topic: 'guard', ttl: 4.0, maxTtl: 4.0 };
          }
        } else {
          const shelter = this.findShelterBuilding(npc);
          if (shelter && i % 2 === 0) {
            this.sendNpcToEnterBuilding(npc, shelter, 8 + this.rng() * 4, 'Mengungsi ke dalam gedung');
          } else {
            npc.intent = 'event_coord';
            npc.targetX = cx + (this.rng() - 0.5) * 2.1;
            npc.targetY = cy + (this.rng() - 0.5) * 1.4;
            npc.intentLabel = 'Mengungsi di alun-alun';
            npc.actionTimer = 4.8;
          }
        }
      });
    } else if (evt.kind === 'dark_ritual') {
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const a = (i / residents.length) * Math.PI * 2;
        npc.intent = 'event_coord';
        npc.targetX = cx + Math.cos(a) * 3.1;
        npc.targetY = cy + Math.sin(a) * 2.5;
        npc.facing = Math.cos(a) >= 0 ? -1 : 1;
        npc.actionTimer = 6.0;
        npc.intentLabel = 'Mengepung lingkaran ritual gelap';
        npc.magicColor = '#9b59b6';
        npc.magicTimer = 4.0;
      });
    } else if (evt.kind === 'pest_raid') {
      residents.forEach((npc, i) => {
        const isDefender = npc.role === 'Penjaga' || npc.role === 'Ksatria' || npc.role === 'Petualang';
        if (isDefender) {
          pullOutside(npc);
          const a = (i / Math.max(1, residents.length)) * Math.PI * 2;
          npc.intent = 'event_coord';
          npc.targetX = cx + Math.cos(a) * 4.2;
          npc.targetY = cy + Math.sin(a) * 3.4;
          npc.intentLabel = 'Membentuk garis pertahanan luar';
          npc.actionTimer = 4.5;
        } else {
          const shelter = this.findShelterBuilding(npc);
          if (shelter) this.sendNpcToEnterBuilding(npc, shelter, 7 + this.rng() * 4, 'Berlindung dari serbuan');
        }
      });
    } else if (evt.kind === 'caravan' || evt.kind === 'merchant_visit') {
      const mx = (market ? market.tx : 0) + 0.5;
      const my = (market ? market.ty : 0) + 1.15;
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const a = (i / residents.length) * Math.PI * 2;
        npc.intent = 'event_coord';
        npc.targetX = mx + Math.cos(a) * 1.85;
        npc.targetY = my + Math.sin(a) * 1.25;
        npc.facing = Math.cos(a) >= 0 ? -1 : 1;
        npc.actionTimer = 5.0;
        npc.intentLabel = 'Menyambut kafilah di Pasar';
        if (i === 0) npc.bubble = { text: 'Kafilah tiba! Ayo cek harga pasar!', topic: 'trade', ttl: 4.0, maxTtl: 4.0 };
      });
    } else if (evt.kind === 'harvest') {
      const fx = (farm ? farm.tx : 0) + 0.5;
      const fy = (farm ? farm.ty : 0) + 1.1;
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const a = (i / residents.length) * Math.PI * 2;
        npc.intent = 'event_coord';
        npc.targetX = fx + Math.cos(a) * 1.9;
        npc.targetY = fy + Math.sin(a) * 1.4;
        npc.actionTimer = 5.2;
        npc.intentLabel = 'Merayakan panen raya';
      });
    } else if (evt.kind === 'gold_rush') {
      const gx = (mine ? mine.tx : 0) + 0.5;
      const gy = (mine ? mine.ty : 0) + 1.1;
      residents.forEach((npc, i) => {
        pullOutside(npc);
        npc.intent = 'event_coord';
        npc.targetX = gx + ((i % 4) - 1.5) * 0.9;
        npc.targetY = gy + Math.floor(i / 4) * 0.85;
        npc.actionTimer = 4.6;
        npc.intentLabel = 'Antusias berburu emas';
      });
    } else if (evt.kind === 'drought') {
      const wx = (waterB ? waterB.tx : 0) + 0.5;
      const wy = (waterB ? waterB.ty : 0) + 1.1;
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const a = (i / residents.length) * Math.PI * 2;
        npc.intent = 'event_coord';
        npc.targetX = wx + Math.cos(a) * 1.8;
        npc.targetY = wy + Math.sin(a) * 1.3;
        npc.actionTimer = 5.2;
        npc.intentLabel = 'Mengantre air saat kemarau';
      });
    } else if (evt.kind === 'meteor') {
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const a = (i / residents.length) * Math.PI * 2;
        npc.intent = 'event_coord';
        npc.targetX = cx + Math.cos(a) * 3.0;
        npc.targetY = cy + Math.sin(a) * 2.2;
        npc.actionTimer = 4.8;
        npc.intentLabel = 'Menyaksikan hujan meteor';
      });
    } else if (evt.kind === 'wanderer') {
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const a = Math.PI * (0.15 + (i / Math.max(1, residents.length - 1)) * 0.7);
        npc.intent = 'event_coord';
        npc.targetX = cx + Math.cos(a) * 2.0;
        npc.targetY = cy + Math.sin(a) * 1.4;
        npc.actionTimer = 4.5;
        npc.intentLabel = 'Menyambut pengembara';
      });
    } else if (evt.kind === 'city_barrier' && this.cityBarrier) {
      residents.forEach((npc, i) => {
        if (npc.id === this.cityBarrier?.casterId) return;
        pullOutside(npc);
        const a = (i / residents.length) * Math.PI * 2;
        npc.intent = 'event_coord';
        npc.targetX = this.cityBarrier!.centerX + Math.cos(a) * 2.8;
        npc.targetY = this.cityBarrier!.centerY + Math.sin(a) * 2.2;
        npc.actionTimer = 5.2;
        npc.intentLabel = 'Bersorak di dalam Perisai Kota';
      });
    }
  }

  private spawnSpellBolt(x: number, y: number, tx: number, ty: number, pattern: MagicPattern) {
    const dx = tx - x;
    const dy = ty - y;
    const d = Math.max(0.2, Math.hypot(dx, dy));
    const speed = 7.2;
    const bolt = this.spellBoltPool.pop() ?? {
      x: 0, y: 0, vx: 0, vy: 0, color: '#ffffff', secondaryColor: '#ffffff',
      style: 'orb', life: 0, maxLife: 0.4, size: 1, angle: 0,
    };
    bolt.x = x;
    bolt.y = y - 0.35;
    bolt.vx = (dx / d) * speed;
    bolt.vy = (dy / d) * speed;
    bolt.color = pattern.primaryColor;
    bolt.secondaryColor = pattern.secondaryColor;
    bolt.style = pattern.projectileStyle;
    bolt.maxLife = Math.min(0.65, Math.max(0.22, d / speed + 0.08));
    bolt.life = bolt.maxLife;
    bolt.size = 1.0 + (pattern.rings * 0.15);
    bolt.angle = Math.atan2(dy, dx);
    this.spellBolts.push(bolt);
  }

  private checkNpcTitlePromotion(npc: NpcEntity) {
    if (npc.isVisitor) return;
    const computed = computeNpcTitle(npc);
    if (!computed) return;
    const tierOrder = { none: 0, notable: 1, hero: 2, legend: 3 };
    const curOrder = tierOrder[npc.titleTier ?? 'none'];
    const nextOrder = tierOrder[computed.tier];
    if (nextOrder > curOrder || (nextOrder === curOrder && npc.title !== computed.title)) {
      npc.title = computed.title;
      npc.titleTier = computed.tier;
      npc.titleColor = computed.color;
      this.spawnBurst(npc.x, npc.y - 0.25, computed.color, 14, 'spark', 3.1);
      this.spawnFloatText(npc.x, npc.y - 0.55, `Gelar: ${computed.title}!`, computed.color);
      npc.bubble = {
        text: `Aku meraih gelar ${computed.title}!`,
        topic: 'royal',
        ttl: 4.8,
        maxTtl: 4.8,
      };
      this.addChronicle('hero', `${npc.name} dianugerahi gelar ${computed.title}!`);
      if (computed.tier === 'hero' || computed.tier === 'legend') {
        this.showToast(`${npc.name.split(' ')[0]} → ${computed.title}!`);
        sfx.eventChime(true);
      }
    }
  }

  private removeEnemyAt(idx: number) {
    const enemy = this.enemies[idx];
    if (!enemy) return;
    const deadId = enemy.id;
    this.enemies.splice(idx, 1);
    for (const n of this.npcs) {
      if (n.targetEnemyId === deadId) {
        n.targetEnemyId = null;
        if (n.intent === 'chase_enemy') n.intent = 'patrol';
      }
    }
  }

  public spawnBossMonster(forcedKind?: EnemyEntity['kind'], silent = false): EnemyEntity | null {
    const activeBosses = this.enemies.filter((e) => e.isBoss && !e.fleeing).length;
    if (activeBosses >= 2) {
      if (!silent) this.showToast('Sudah ada 2 bos monster aktif!');
      return null;
    }
    let bx = 18;
    let by = 8;
    for (let attempt = 0; attempt < 20; attempt++) {
      const ang = this.rng() * Math.PI * 2;
      const dist = 15 + this.rng() * 8;
      const cx = Math.cos(ang) * dist;
      const cy = Math.sin(ang) * dist;
      const tile = this.getTile(Math.floor(cx), Math.floor(cy));
      if (tile.biome === 'water' || tile.biome === 'deep_water' || tile.buildingId) continue;
      if (this.buildings.some((b) => Math.hypot(b.tx + 0.5 - cx, b.ty + 0.5 - cy) < 10.5)) continue;
      bx = cx;
      by = cy;
      break;
    }
    const boss = createBossMonster(this.rng, bx, by, forcedKind);
    this.enemies.push(boss);
    if (!silent) {
      this.shakeAmount = Math.max(this.shakeAmount, 6.2);
      this.spawnBurst(bx, by, boss.color, 22, 'spark', 4.2);
      this.spawnFloatText(bx, by - 0.8, `♛ ${boss.name} MUNCUL!`, '#fde047');
      this.addChronicle('dark', `BOS MONSTER MUNCUL! ${boss.name} (HP ${boss.maxHp}, Hadiah ${boss.coinReward}c + Item Epik) berkeliaran di luar desa!`);
      this.showToast(`BOS: ${boss.name} muncul (HP ${boss.maxHp})!`);
      sfx.eventChime(false);
      this.emitSnapshot(true);
    }
    return boss;
  }

  public grantNpcItem(npc: NpcEntity, rarity: 'biasa' | 'langka' | 'epik', forcedSlot?: 'weapon' | 'armor' | 'charm', source = 'Tempa') {
    const newItem = rollNpcItem(this.rng, rarity, forcedSlot, source);
    npc.items = npc.items ? [...npc.items] : [];
    const oldIdx = npc.items.findIndex((i) => i.slot === newItem.slot);
    if (oldIdx >= 0) {
      const old = npc.items[oldIdx];
      npc.maxHp = Math.max(6, (npc.maxHp ?? getRoleMaxHp(npc.role)) - old.hpBonus + newItem.hpBonus);
      npc.items[oldIdx] = newItem;
    } else {
      npc.maxHp = (npc.maxHp ?? getRoleMaxHp(npc.role)) + newItem.hpBonus;
      npc.items.push(newItem);
    }
    npc.hp = Math.min(npc.maxHp, (npc.hp ?? npc.maxHp) + Math.max(0, newItem.hpBonus));
    this.spawnBurst(npc.x, npc.y - 0.2, newItem.color, 12, 'spark', 2.8);
    this.spawnFloatText(npc.x, npc.y - 0.58, `+Item: ${newItem.name}`, newItem.color);
    this.pushMemory(npc, {
      id: `mem_itm_${Date.now()}_${npc.id}`,
      day: this.day,
      kind: 'event',
      summary: `Memperoleh item ${newItem.rarity} "${newItem.name}" (${source}).`,
      sentiment: rarity === 'epik' ? 3 : 2,
    });
    this.checkNpcTitlePromotion(npc);
    return newItem;
  }

  public grantNpcSkill(npc: NpcEntity, source = 'Latihan') {
    if (npc.abilities.length >= 6) return null;
    const skill = rollNewNpcSkill(this.rng, npc);
    if (!skill) return null;
    npc.abilities = [...npc.abilities, skill];
    npc.magicColor = skill.color;
    npc.magicTimer = 3.5;
    npc.magicLabel = skill.name;
    this.spawnBurst(npc.x, npc.y - 0.2, skill.color, 14, 'spark', 3.0);
    this.spawnFloatText(npc.x, npc.y - 0.62, `+Skill: ${skill.name}!`, skill.color);
    this.pushMemory(npc, {
      id: `mem_sk_${Date.now()}_${npc.id}`,
      day: this.day,
      kind: 'event',
      summary: `Menguasai skill baru "${skill.name}" (${source}).`,
      sentiment: 2,
    });
    this.checkNpcTitlePromotion(npc);
    return skill;
  }

  public forgeNpcItem(npcId: string) {
    const npc = this.npcs.find((n) => n.id === npcId && !n.isVisitor);
    if (!npc) return;
    const cost = 20;
    if (this.coins < cost) {
      this.showToast(`Butuh ${cost} koin untuk menempa item.`);
      sfx.error();
      return;
    }
    this.coins -= cost;
    const roll = this.rng();
    const rarity: 'biasa' | 'langka' | 'epik' = roll < 0.16 ? 'epik' : roll < 0.62 ? 'langka' : 'biasa';
    const item = this.grantNpcItem(npc, rarity, undefined, 'Tempa Kerajaan');
    npc.bubble = { text: `Dapat ${item.name} (${item.rarity})!`, topic: 'work', ttl: 3.6, maxTtl: 3.6 };
    this.addChronicle('npc', `${npc.name.split(' ')[0]} menerima item ${item.rarity}: ${item.name}.`);
    this.showToast(`${npc.name.split(' ')[0]} memakai ${item.name}!`);
    sfx.coin();
    this.emitSnapshot(true);
  }

  public trainNpcSkill(npcId: string) {
    const npc = this.npcs.find((n) => n.id === npcId && !n.isVisitor);
    if (!npc) return;
    if (npc.abilities.length >= 6) {
      this.showToast(`${npc.name.split(' ')[0]} sudah menguasai maksimal 6 skill.`);
      return;
    }
    const cost = 25;
    if (this.coins < cost) {
      this.showToast(`Butuh ${cost} koin untuk melatih skill.`);
      sfx.error();
      return;
    }
    this.coins -= cost;
    const skill = this.grantNpcSkill(npc, 'Latihan Kerajaan');
    if (skill) {
      npc.bubble = { text: `Aku menguasai skill ${skill.name}!`, topic: 'sacred', ttl: 3.8, maxTtl: 3.8 };
      this.addChronicle('hero', `${npc.name.split(' ')[0]} menguasai skill baru: ${skill.name}!`);
      this.showToast(`${npc.name.split(' ')[0]} belajar ${skill.name}!`);
      sfx.eventChime(true);
    }
    this.emitSnapshot(true);
  }

  public getActiveSquads(): SquadInfo[] {
    const map = new Map<string, NpcEntity[]>();
    for (const n of this.npcs) {
      if (n.isVisitor || !n.squadId) continue;
      const list = map.get(n.squadId) ?? [];
      list.push(n);
      map.set(n.squadId, list);
    }
    const palette = ['#2563eb', '#d97706', '#059669', '#7c3aed', '#dc2626', '#0891b2'];
    const squads: SquadInfo[] = [];
    let ci = 0;
    for (const [id, members] of map.entries()) {
      const leader = members.find((m) => m.squadRole === 'leader') ?? members[0];
      const targetEnemy = leader.targetEnemyId
        ? this.enemies.find((e) => e.id === leader.targetEnemyId) ?? null
        : members.map((m) => (m.targetEnemyId ? this.enemies.find((e) => e.id === m.targetEnemyId) : null)).find(Boolean) ?? null;
      squads.push({
        id,
        name: leader.squadName || `Regu ${leader.name.split(' ')[0]}`,
        color: palette[ci % palette.length],
        leaderId: leader.id,
        leaderName: leader.name,
        memberIds: members.map((m) => m.id),
        targetEnemyName: targetEnemy?.name ?? null,
        isFightingBoss: Boolean(targetEnemy?.isBoss),
      });
      ci += 1;
    }
    return squads;
  }

  public formSquad(leaderId?: string, memberIds?: string[], customName?: string): SquadInfo | null {
    const eligible = this.npcs.filter(
      (n) => !n.isVisitor && !n.insideBuildingId && !n.isDowned && !n.carryingNpcId && n.combatMode !== 'solo' && !n.squadId,
    );
    if (eligible.length < 2 && !leaderId) {
      this.showToast('Butuh minimal 2 warga bebas untuk membentuk regu.');
      return null;
    }
    const leader =
      (leaderId ? this.npcs.find((n) => n.id === leaderId && !n.isVisitor) : null)
      ?? eligible.find((n) => n.rareRole?.id === 'komandan_regu')
      ?? eligible.find((n) => n.role === 'Ksatria' || n.role === 'Petualang' || n.role === 'Penjaga')
      ?? eligible[0];
    if (!leader) return null;

    if (leader.squadId) this.removeNpcFromSquad(leader.id, true);
    const candidates = (memberIds && memberIds.length > 0
      ? memberIds
          .map((id) => this.npcs.find((n) => n.id === id && n.id !== leader.id && !n.isVisitor))
          .filter((n): n is NpcEntity => Boolean(n))
      : eligible
          .filter((n) => n.id !== leader.id)
          .sort((a, b) => {
            const score = (x: NpcEntity) =>
              (x.role === 'Ksatria' || x.role === 'Petualang' || x.role === 'Penjaga' || x.role === 'Pendeta' ? -8 : 0) +
              Math.hypot(x.x - leader.x, x.y - leader.y);
            return score(a) - score(b);
          })
    ).slice(0, 3);

    if (candidates.length === 0) {
      this.showToast('Tidak ada warga lain tersedia untuk bergabung.');
      return null;
    }

    const squadNames = ['Garuda', 'Bara', 'Serigala', 'Fajar', 'Baja', 'Bintang', 'Elang', 'Badai'];
    const name = customName || `Regu ${squadNames[Math.floor(this.rng() * squadNames.length)]}`;
    const squadId = this.genId('sqd');

    const group = [leader, ...candidates];
    group.forEach((m, idx) => {
      if (m.squadId) this.removeNpcFromSquad(m.id, true);
      m.squadId = squadId;
      m.squadName = name;
      m.squadRole = idx === 0 ? 'leader' : 'member';
      m.combatMode = m.combatMode === 'solo' ? 'auto' : m.combatMode ?? 'auto';
      m.bubble = {
        text: idx === 0 ? `${name} terbentuk! Maju bersama!` : `Siap bergabung ke ${name}!`,
        topic: 'guard',
        ttl: 3.8,
        maxTtl: 3.8,
      };
      this.pushMemory(m, {
        id: `mem_sq_${Date.now()}_${m.id}`,
        day: this.day,
        kind: 'event',
        summary: `Bergabung dalam ${name} bersama ${group.length - 1} rekan.`,
        sentiment: 2,
      });
    });

    this.addChronicle('guard', `${leader.name.split(' ')[0]} membentuk ${name} (${group.length} warga).`);
    this.showToast(`${name} terbentuk (${group.length} anggota)!`);
    sfx.click();
    this.emitSnapshot(true);
    return this.getActiveSquads().find((s) => s.id === squadId) ?? null;
  }

  public joinOrCreateSquad(npcId: string) {
    const npc = this.npcs.find((n) => n.id === npcId && !n.isVisitor);
    if (!npc) return;
    if (npc.squadId) {
      this.removeNpcFromSquad(npcId, false);
      return;
    }
    const openSquad = this.getActiveSquads().find((s) => s.memberIds.length < 4);
    if (openSquad) {
      npc.squadId = openSquad.id;
      npc.squadName = openSquad.name;
      npc.squadRole = 'member';
      npc.combatMode = 'squad';
      npc.bubble = { text: `Aku masuk ke ${openSquad.name}!`, topic: 'guard', ttl: 3.2, maxTtl: 3.2 };
      this.showToast(`${npc.name.split(' ')[0]} bergabung ke ${openSquad.name}`);
      sfx.click();
      this.emitSnapshot(true);
      return;
    }
    this.formSquad(npc.id);
  }

  public removeNpcFromSquad(npcId: string, silent = false) {
    const npc = this.npcs.find((n) => n.id === npcId);
    const oldSquadId = npc?.squadId;
    if (npc) {
      const oldName = npc.squadName;
      npc.squadId = null;
      npc.squadName = null;
      npc.squadRole = 'solo';
      if (!silent && oldName) {
        npc.bubble = { text: `Aku memilih solo dulu!`, topic: 'chat', ttl: 2.8, maxTtl: 2.8 };
        this.showToast(`${npc.name.split(' ')[0]} keluar dari ${oldName}`);
      }
    }
    if (oldSquadId) {
      const rest = this.npcs.filter((n) => n.squadId === oldSquadId && n.id !== npcId);
      if (rest.length <= 1) {
        for (const r of rest) {
          r.squadId = null;
          r.squadName = null;
          r.squadRole = 'solo';
        }
      } else if (!rest.some((r) => r.squadRole === 'leader')) {
        rest[0].squadRole = 'leader';
      }
    }
    if (!silent) this.emitSnapshot(true);
  }

  public disbandSquad(squadId: string) {
    const members = this.npcs.filter((n) => n.squadId === squadId);
    if (members.length === 0) return;
    const sqName = members[0].squadName || 'Regu';
    for (const m of members) {
      m.squadId = null;
      m.squadName = null;
      m.squadRole = 'solo';
      m.bubble = { text: `${sqName} dibubarkan.`, topic: 'chat', ttl: 2.8, maxTtl: 2.8 };
    }
    this.showToast(`${sqName} dibubarkan`);
    this.emitSnapshot(true);
  }

  public setNpcCombatMode(npcId: string, mode: 'auto' | 'solo' | 'squad') {
    const npc = this.npcs.find((n) => n.id === npcId && !n.isVisitor);
    if (!npc) return;
    npc.combatMode = mode;
    if (mode === 'solo' && npc.squadId) {
      this.removeNpcFromSquad(npcId, true);
      npc.bubble = { text: 'Mode Solo! (+25% serang tunggal)', topic: 'guard', ttl: 3.0, maxTtl: 3.0 };
    } else if (mode === 'squad' && !npc.squadId) {
      this.joinOrCreateSquad(npcId);
      return;
    }
    sfx.click();
    this.emitSnapshot(true);
  }

  public sendSquadToHuntBoss(squadId: string) {
    const members = this.npcs.filter(
      (n) => n.squadId === squadId && !n.isVisitor && !n.isDowned && !n.carryingNpcId && n.intent !== 'rescue_npc' && n.intent !== 'carry_npc' && n.intent !== 'retreat_boss',
    );
    if (members.length === 0) return;
    const target = this.enemies.find((e) => e.isBoss && !e.fleeing) ?? this.enemies.find((e) => e.isMonster && !e.fleeing) ?? this.enemies.find((e) => !e.fleeing);
    if (!target) {
      this.showToast('Belum ada bos atau monster aktif.');
      return;
    }
    for (const m of members) {
      if (m.insideBuildingId) {
        m.insideBuildingId = null;
        m.insideTimer = 0;
      }
      m.intent = 'chase_enemy';
      m.targetEnemyId = target.id;
      m.targetX = target.x;
      m.targetY = target.y;
      m.intentLabel = target.isBoss ? `Regu serbu ${target.name}` : `Regu buru ${target.name}`;
      if (m.squadRole === 'leader') {
        m.bubble = { text: `Serang ${target.name} bersama!`, topic: 'guard', ttl: 3.8, maxTtl: 3.8 };
      }
    }
    this.showToast(`${members[0].squadName || 'Regu'} menyerbu ${target.name}!`);
    sfx.click();
    this.emitSnapshot(true);
  }

  private autoManageSquads() {
    const activeBoss = this.enemies.find((e) => e.isBoss && !e.fleeing);
    const monsterCount = this.enemies.filter((e) => e.isMonster && !e.fleeing).length;
    const squads = this.getActiveSquads();

    // If a boss exists, dispatch any idle/available squad to rally against the boss!
    if (activeBoss) {
      const hasSquadOnBoss = squads.some((s) => s.isFightingBoss);
      if (!hasSquadOnBoss && squads.length > 0) {
        this.sendSquadToHuntBoss(squads[0].id);
      } else if (squads.length < 2) {
        const freeFighters = this.npcs.filter(
          (n) => !n.isVisitor && !n.insideBuildingId && !n.isDowned && !n.carryingNpcId && !n.squadId && n.combatMode !== 'solo',
        );
        if (freeFighters.length >= 2) {
          const sq = this.formSquad();
          if (sq) this.sendSquadToHuntBoss(sq.id);
        }
      }
      return;
    }

    // Occasionally form 1 organic squad when multiple monsters prowl nearby
    if (monsterCount >= 2 && squads.length === 0) {
      const readyFighters = this.npcs.filter(
        (n) =>
          !n.isVisitor &&
          !n.insideBuildingId &&
          !n.isDowned &&
          !n.carryingNpcId &&
          !n.squadId &&
          n.combatMode !== 'solo' &&
          (n.role === 'Penjaga' || n.role === 'Ksatria' || n.role === 'Petualang' || n.rareRole?.id === 'komandan_regu'),
      );
      if (readyFighters.length >= 2 && this.rng() < 0.55) {
        this.formSquad(readyFighters[0].id, readyFighters.slice(1, 4).map((r) => r.id));
      }
    }
  }

  public castGrandCityBarrier(casterId?: string) {
    sfx.unlock();
    const residents = this.npcs.filter((n) => !n.isVisitor);
    if (residents.length === 0) {
      this.showToast('Belum ada warga untuk merapal sihir.');
      return;
    }
    const caster =
      (casterId ? residents.find((n) => n.id === casterId) : null)
      ?? residents.find((n) => n.role === 'Pendeta')
      ?? residents.find((n) => n.role === 'Petualang')
      ?? residents[0];

    const hall = this.buildings.find((b) => b.kind === 'hall') ?? this.buildings[0];
    const cx = (hall ? hall.tx : 0) + 0.5;
    const cy = (hall ? hall.ty : 0) + 0.5;

    // Cover EVERY building including Palace + margin
    let maxDist = 11.5;
    for (const b of this.buildings) {
      const d = Math.hypot(b.tx + 0.5 - cx, b.ty + 0.5 - cy) + 4.5;
      if (d > maxDist) maxDist = d;
    }
    maxDist = Math.min(18, maxDist);

    const pat = caster.magicPattern ?? generateMagicPattern(this.rng, '#48cae4', caster.role);
    const duration = 34;
    this.cityBarrier = {
      casterId: caster.id,
      casterName: caster.name,
      centerX: cx,
      centerY: cy,
      radius: 1.5,
      maxRadius: maxDist,
      color: pat.primaryColor || '#48cae4',
      secondaryColor: '#fff3a8',
      patternStyle: pat.style,
      sides: pat.sides,
      remaining: duration,
      duration,
    };

    caster.intent = 'cast_grand_magic';
    caster.targetX = cx;
    caster.targetY = cy + 0.4;
    caster.magicColor = pat.primaryColor;
    caster.magicTimer = 8.0;
    caster.magicLabel = 'Perisai Agung Kota!';
    caster.actionTimer = 6.0;
    caster.intentLabel = 'Merapal Sihir Agung Kota';
    caster.stats = caster.stats ?? createEmptyNpcStats();
    caster.stats.spellsCast += 2;
    caster.stats.prayersDone += 1;
    caster.bubble = {
      text: 'Perisai Agung, lindungi seluruh kota!',
      topic: 'sacred',
      ttl: 5.8,
      maxTtl: 5.8,
    };

    // Buff EVERY resident inside the city & soften dark effects
    for (const npc of residents) {
      npc.buffTimer = duration;
      npc.energy = 100;
      npc.happiness = Math.min(100, npc.happiness + 14);
      npc.magicColor = npc.abilities[0]?.color ?? pat.primaryColor;
      npc.magicTimer = 4.5;
      if (npc.id !== caster.id && this.rng() < 0.55) {
        npc.bubble = { text: 'Cahaya perisai melindungiku! Buff aktif!', topic: 'sacred', ttl: 4.4, maxTtl: 4.4 };
      }
    }

    // Immediately repel any monster or rebel currently inside the dome
    for (const e of this.enemies) {
      const dx = e.x - cx;
      const dy = e.y - cy;
      const d = Math.hypot(dx, dy);
      if (d < maxDist + 0.8) {
        const ang = Math.atan2(dy || 0.1, dx || 1);
        e.x = cx + Math.cos(ang) * (maxDist + 1.2);
        e.y = cy + Math.sin(ang) * (maxDist + 1.2);
        e.fleeing = !e.isMonster;
        e.bubble = { text: 'Terpental perisai sihir!', topic: 'mood', ttl: 2.8, maxTtl: 2.8 };
        this.spawnBurst(e.x, e.y, pat.primaryColor, 10, 'spark', 3.0);
      }
    }

    this.loyalty = Math.min(100, this.loyalty + 8);
    this.piety = Math.min(100, this.piety + 10);
    this.happiness = Math.min(100, this.happiness + 10);
    this.shakeAmount = Math.max(this.shakeAmount, 4.0);
    this.spawnBurst(cx, cy, '#ffe999', 26, 'spark', 4.5);
    this.spawnBurst(cx, cy, pat.primaryColor, 24, 'circle', 4.2);
    this.checkNpcTitlePromotion(caster);
    this.addChronicle('hero', `${caster.name} merapal Sihir Agung Pelindung Kota! Monster tertolak & warga mendapat buff.`);
    this.showToast(`Perisai Agung aktif oleh ${caster.name.split(' ')[0]}!`);
    sfx.eventChime(true);
  }

  public handlePalaceClick(roomX: number, roomY: number): boolean {
    sfx.unlock();
    if (this.mode !== 'PLAYING' || this.viewMode !== 'palace') return false;
    let hit: NpcEntity | null = null;
    let best = 0.85;
    for (const npc of this.courtNpcs) {
      const d = Math.hypot(npc.x - roomX, npc.y - roomY + 0.2);
      if (d < best) {
        best = d;
        hit = npc;
      }
    }
    if (hit) {
      this.selectedNpcId = hit.id;
      hit.squash = 0.45;
      const lines: Partial<Record<NpcEntity['role'], string[]>> = {
        Putri: [
          'Rakyat tersenyum bila pajak wajar, Paduka.',
          'Semoga Kerajaan Suci selalu memberkahi kita.',
          'Apakah kita perlu membangun Pustaka Agung baru?',
        ],
        Maid: [
          'Teh melati hangat siap disajikan, Paduka!',
          'Aula singgasana baru saja aku bersihkan berkilau.',
          'Istirahatlah sejenak jika lelah membangun.',
        ],
        Penyair: [
          '♫ O takhta benih yang tumbuh megah...',
          '♫ Di pasar ramai, koin berdentang merdu...',
          'Aku menulis syair tentang kejayaan kerajaan kita!',
        ],
        Ksatria: [
          'Perisai siap! Tak ada pemberontak yang lolos.',
          'Loyalitas prajurit sepenuhnya untuk Paduka!',
          'Patroli malam berjalan aman dan terkendali.',
        ],
      };
      const pool = lines[hit.role] ?? ['Salam hormat, Paduka!'];
      const line = pool[Math.floor(this.rng() * pool.length)];
      hit.bubble = {
        text: line,
        topic: hit.role === 'Ksatria' ? 'guard' : hit.role === 'Penyair' ? 'chat' : 'royal',
        ttl: 5.0,
        maxTtl: 5.0,
      };
      hit.recentThought = line;
      this.pushMemory(hit, {
        id: `mem_royal_${Date.now()}_${Math.floor(Math.random() * 999)}`,
        day: this.day,
        kind: 'istana',
        summary: `Berbincang dengan Paduka di Ruang Singgasana.`,
        sentiment: 2,
      });
      sfx.bubble();
      this.emitSnapshot(true);
      return true;
    }
    this.selectedNpcId = null;
    this.emitSnapshot(true);
    return false;
  }

  public royalDecree(kind: 'feast' | 'charity' | 'prayer' | 'recruit_knight') {
    sfx.unlock();
    const princess = this.courtNpcs.find((n) => n.role === 'Putri');
    const poet = this.courtNpcs.find((n) => n.role === 'Penyair');
    const maid = this.courtNpcs.find((n) => n.role === 'Maid');

    if (kind === 'feast') {
      if (this.resources.food < 15 || this.coins < 20) {
        this.showToast('Butuh 15 Pangan & 20 Koin');
        sfx.error();
        return;
      }
      this.resources.food -= 15;
      this.coins -= 20;
      this.happiness = Math.min(100, this.happiness + 12);
      this.loyalty = Math.min(100, this.loyalty + 10);
      for (const n of this.npcs) n.happiness = Math.min(100, n.happiness + 10);
      if (maid) maid.bubble = { text: 'Hidangan pesta siap disajikan!', topic: 'royal', ttl: 4.5, maxTtl: 4.5 };
      if (poet) poet.bubble = { text: '♫ Mari bersorak di pesta rakyat!', topic: 'chat', ttl: 4.5, maxTtl: 4.5 };
      this.addChronicle('royal', 'Dekrit Pesta Rakyat: +12 Bahagia, +10 Loyalitas.');
      this.showToast('Pesta Rakyat digelar! (+10 Loyalitas)');
      sfx.eventChime(true);
    } else if (kind === 'charity') {
      if (this.coins < 30) {
        this.showToast('Butuh 30 Koin untuk sedekah');
        sfx.error();
        return;
      }
      this.coins -= 30;
      this.loyalty = Math.min(100, this.loyalty + 16);
      this.happiness = Math.min(100, this.happiness + 6);
      // Calm down active rebels (gentle coup resolution!)
      let calmed = 0;
      for (const e of this.enemies) {
        if (e.kind === 'rebel' && !e.fleeing) {
          e.fleeing = true;
          e.bubble = { text: 'Baiklah, kami berdamai!', topic: 'royal', ttl: 3.0, maxTtl: 3.0 };
          calmed += 1;
        }
      }
      if (princess) {
        princess.bubble = {
          text: calmed > 0 ? 'Sedekahmu meredakan pemberontakan!' : 'Kemurahan hati Paduka menenangkan rakyat.',
          topic: 'royal',
          ttl: 4.8,
          maxTtl: 4.8,
        };
      }
      this.addChronicle('royal', `Dekrit Sedekah Kerajaan: +16 Loyalitas${calmed > 0 ? `, ${calmed} pemberontak damai` : ''}.`);
      this.showToast(calmed > 0 ? 'Pemberontak berdamai! (+16 Loyalitas)' : 'Sedekah dibagikan! (+16 Loyalitas)');
      sfx.coin();
    } else if (kind === 'prayer') {
      if (this.coins < 15) {
        this.showToast('Butuh 15 Koin untuk persembahan suci');
        sfx.error();
        return;
      }
      this.coins -= 15;
      this.piety = Math.min(100, this.piety + 14);
      this.loyalty = Math.min(100, this.loyalty + 6);
      this.happiness = Math.min(100, this.happiness + 5);
      if (princess) princess.bubble = { text: 'Doa suci menghangatkan istana.', topic: 'sacred', ttl: 4.5, maxTtl: 4.5 };
      this.addChronicle('sacred', 'Doa Suci Kerajaan: +14 Suci, +6 Loyalitas.');
      this.showToast('Doa Suci berkumandang! (+14 Suci)');
      sfx.eventChime(true);
    } else if (kind === 'recruit_knight') {
      if (this.npcs.filter((n) => !n.isVisitor).length >= this.getHousingCap()) {
        this.showToast('Hunian penuh! Bangun rumah baru dulu.');
        sfx.error();
        return;
      }
      if (this.coins < 40 || this.resources.food < 12) {
        this.showToast('Butuh 40 Koin & 12 Pangan');
        sfx.error();
        return;
      }
      this.coins -= 40;
      this.resources.food -= 12;
      const palace = this.buildings.find((b) => b.kind === 'palace') ?? this.buildings.find((b) => b.kind === 'hall');
      const sx = (palace ? palace.tx : 0) + (this.rng() - 0.5) * 1.8;
      const sy = (palace ? palace.ty + 1.2 : 1.2) + (this.rng() - 0.5) * 0.9;
      const knight = createProceduralNpc(this.rng, sx, sy, 'Ksatria', this.day);
      knight.bubble = { text: 'Siap melindungi takhta dari kudeta!', topic: 'guard', ttl: 5.0, maxTtl: 5.0 };
      this.npcs.push(knight);
      this.loyalty = Math.min(100, this.loyalty + 5);
      this.addChronicle('royal', `Ksatria ${knight.name} dilantik di Singgasana.`);
      this.showToast(`Ksatria ${knight.name.split(' ')[0]} bergabung!`);
      sfx.eventChime(true);
    }
    this.emitSnapshot(true);
  }

  // Object-pooled particle emitter (zero GC churn on mobile!)
  public spawnBurst(x: number, y: number, color: string, count = 8, shape: Particle['shape'] = 'square', speed = 2.6) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        const recycled = this.particles.shift();
        if (recycled) this.particlePool.push(recycled);
      }
      const a = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.9) * speed;
      const maxLife = 0.45 + Math.random() * 0.35;
      const p = this.particlePool.pop();
      if (p) {
        p.x = x;
        p.y = y;
        p.vx = Math.cos(a) * spd;
        p.vy = Math.sin(a) * spd * 0.7;
        p.z = 0.25 + Math.random() * 0.25;
        p.vz = 1.4 + Math.random() * 2.2;
        p.size = 3 + Math.random() * 3.5;
        p.color = color;
        p.life = maxLife;
        p.maxLife = maxLife;
        p.gravity = 6.5;
        p.shape = shape;
        this.particles.push(p);
      } else {
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd * 0.7,
          z: 0.25 + Math.random() * 0.25,
          vz: 1.4 + Math.random() * 2.2,
          size: 3 + Math.random() * 3.5,
          color,
          life: maxLife,
          maxLife,
          gravity: 6.5,
          shape,
        });
      }
    }
  }

  // Object-pooled floating text emitter
  public spawnFloatText(x: number, y: number, text: string, color = '#fff7e0') {
    if (this.floatingTexts.length >= MAX_FLOATING_TEXTS) {
      const recycled = this.floatingTexts.shift();
      if (recycled) this.floatingTextPool.push(recycled);
    }
    const ft = this.floatingTextPool.pop();
    if (ft) {
      ft.x = x;
      ft.y = y;
      ft.text = text;
      ft.color = color;
      ft.life = 1.15;
      ft.maxLife = 1.15;
      this.floatingTexts.push(ft);
    } else {
      this.floatingTexts.push({ x, y, text, color, life: 1.15, maxLife: 1.15 });
    }
  }

  public findAdjacentPlayerBuilding(tx: number, ty: number): BuildingInstance | null {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const b = this.buildings.find((item) => item.tx === tx + dx && item.ty === ty + dy && item.builtBy === 'player');
      if (b) return b;
    }
    return null;
  }

  public canBuildAt(tx: number, ty: number, kind: BuildingKind | 'road' | 'wall' | 'bridge' | 'torch'): boolean {
    const tile = this.getTile(tx, ty);
    if (tile.buildingId) return false;
    if (kind === 'bridge') {
      return (tile.biome === 'water' || tile.biome === 'deep_water') && !tile.bridge;
    }
    if (kind === 'dock') {
      return tile.biome === 'water' || tile.biome === 'sand' || tile.biome === 'plains';
    }
    if (tile.biome === 'water' || tile.biome === 'deep_water') return false;
    if (kind === 'torch') return !tile.wall && !tile.torch;
    if (kind === 'road') return !tile.wall && !(tile.road && tile.roadType === 'player');
    if (kind === 'wall') return !tile.wall;
    return !tile.wall;
  }

  public canDemolishAt(tx: number, ty: number): boolean {
    const tile = this.getTile(tx, ty);
    return Boolean(tile.buildingId || tile.road || tile.wall || tile.bridge || tile.torch);
  }

  public triggerNpcMagic(npcId: string, abilityIdx?: number) {
    const npc =
      this.npcs.find((n) => n.id === npcId) ??
      this.courtNpcs.find((n) => n.id === npcId);
    if (!npc || npc.abilities.length === 0) return;
    const ab = npc.abilities[abilityIdx !== undefined ? abilityIdx % npc.abilities.length : Math.floor(this.rng() * npc.abilities.length)];
    npc.magicColor = ab.color;
    npc.magicTimer = 4.6;
    npc.magicLabel = ab.name;
    npc.squash = 0.42;
    npc.bubble = {
      text: `✧ ${ab.name}!`,
      topic: npc.role === 'Pendeta' ? 'sacred' : npc.role === 'Putri' ? 'royal' : 'event',
      ttl: 3.4,
      maxTtl: 3.4,
    };
    if (this.viewMode === 'world') {
      this.spawnBurst(npc.x, npc.y - 0.15, ab.color, 12, 'spark', 2.4);
      this.spawnFloatText(npc.x, npc.y - 0.55, `✧ ${ab.name}`, ab.color);
    }
    sfx.unlock();
    sfx.eventChime(true);
    this.emitSnapshot(true);
  }

  public handleWorldClick(tx: number, ty: number, worldX: number, worldY: number) {
    sfx.unlock();
    if (this.mode !== 'PLAYING') return;

    // Attack enemies/monsters/bosses (hitbox scales with boss size; monsters & bosses fight back!)
    const hitEnemyIdx = this.enemies.findIndex((e) => Math.hypot(e.x - worldX, e.y - worldY) < (e.radius ?? 0.72));
    if (hitEnemyIdx >= 0 && this.activeToolMode !== 'build' && this.activeToolMode !== 'demolish') {
      const enemy = this.enemies[hitEnemyIdx];
      const dmg = Math.max(1, this.getActiveTool()?.power ?? 1) + (this.activeToolMode === 'sword' ? 1 : 0);
      enemy.hp -= dmg;
      enemy.hitFlash = 1;
      enemy.squash = 0.55;
      this.spawnBurst(enemy.x, enemy.y, enemy.color, enemy.isBoss ? 14 : 9, 'circle', 2.8);
      this.spawnFloatText(enemy.x, enemy.y - 0.5, `-${dmg}`, '#fca5a5');
      sfx.chop();
      this.shakeAmount = enemy.isBoss ? 4.2 : 2.6;
      if (enemy.hp <= 0) {
        const coinReward = enemy.coinReward ?? (enemy.isMonster ? 12 : 5);
        this.coins += coinReward;
        if (enemy.isBoss) {
          this.resources.gold += 4;
          this.happiness = Math.min(100, this.happiness + 8);
          this.loyalty = Math.min(100, this.loyalty + 6);
          this.spawnFloatText(enemy.x, enemy.y - 0.35, `BOS KALAH! +${coinReward}c +4 Emas`, '#fde047');
          this.addChronicle('hero', `Kamu menaklukkan ${enemy.name}! (+${coinReward} Koin, +4 Emas).`);
          this.showToast(`${enemy.name} ditaklukkan! (+${coinReward}c)`);
          sfx.eventChime(true);
        } else {
          this.spawnFloatText(enemy.x, enemy.y - 0.2, `+${coinReward} Koin (Dihalau)`, '#ffe38a');
          this.addChronicle('guard', `Kamu menghalau ${enemy.name} dari desa.`);
        }
        // Grant nearby assisting NPCs item/skill reward!
        const nearbyNpc = this.npcs
          .filter((n) => !n.isVisitor && !n.insideBuildingId && Math.hypot(n.x - enemy.x, n.y - enemy.y) < 12)
          .sort((a, b) => Math.hypot(a.x - enemy.x, a.y - enemy.y) - Math.hypot(b.x - enemy.x, b.y - enemy.y))[0];
        if (nearbyNpc && enemy.isBoss) {
          this.grantNpcItem(nearbyNpc, 'epik', undefined, `Loot ${enemy.name}`);
        } else if (nearbyNpc && enemy.isMonster && this.rng() < 0.28) {
          this.grantNpcItem(nearbyNpc, 'langka', undefined, `Loot ${enemy.name}`);
        }
        this.removeEnemyAt(hitEnemyIdx);
      } else if (!enemy.isMonster) {
        enemy.fleeing = true;
        enemy.bubble = { text: 'Aduh! Lari!', topic: 'mood', ttl: 2.2, maxTtl: 2.2 };
      } else {
        enemy.bubble = {
          text: enemy.isBoss ? 'ROAAR! Serangan itu cuma gelitik!' : 'Grrr!',
          topic: 'mood',
          ttl: 2.0,
          maxTtl: 2.0,
        };
      }
      this.emitSnapshot(true);
      return;
    }

    // DEMOLISH / BONGKAR TOOL
    if (this.activeToolMode === 'demolish') {
      const tile = this.getTile(tx, ty);
      if (tile.buildingId) {
        const bIdx = this.buildings.findIndex((b) => b.id === tile.buildingId);
        if (bIdx >= 0) {
          const b = this.buildings[bIdx];
          if (b.kind === 'hall' && this.buildings.filter((x) => x.kind === 'hall').length <= 1) {
            this.showToast('Balai terakhir tidak bisa dihancurkan');
            sfx.error();
            return;
          }
          const bp = this.blueprints[b.kind];
          if (b.builtBy === 'player') {
            const rw = Math.floor(bp.cost.wood * 0.5);
            const rs = Math.floor(bp.cost.stone * 0.5);
            const rc = Math.floor(bp.goldCost * 0.5);
            this.resources.wood += rw;
            this.resources.stone += rs;
            this.coins += rc;
            this.spawnFloatText(tx + 0.5, ty, `Bongkar +${rw}K +${rs}B +${rc}c`, '#f7e0a3');
          } else {
            const refundW = b.kind === 'npc_house_rich' ? 8 : b.kind === 'npc_house_normal' ? 5 : 3;
            this.resources.wood += refundW;
            this.spawnFloatText(tx + 0.5, ty, `${b.name} dibongkar (+${refundW}K)`, '#e8c499');
          }
          this.spawnBurst(tx + 0.5, ty + 0.4, b.roofColor, 14, 'square', 3.1);
          this.spawnBurst(tx + 0.5, ty + 0.4, '#b8a890', 8, 'circle', 2.2);
          this.addChronicle('demolish', `Menghancurkan ${b.name}.`);
          // Clear any dangling fusion references on surviving adjacent buildings
          for (const other of this.buildings) {
            if (other.mergedWithId === b.id) {
              other.mergedWithId = undefined;
              other.mergedKind = undefined;
              other.isCombined = false;
            }
          }
          // Safely eject any NPCs currently inside the demolished building
          for (const npc of this.npcs) {
            if (npc.insideBuildingId === b.id) {
              npc.insideBuildingId = null;
              npc.insideTimer = 0;
              npc.x = tx + 0.5;
              npc.y = ty + 1.05;
              npc.intent = 'idle';
              npc.bubble = { text: 'Bangunannya dibongkar!', topic: 'mood', ttl: 3.0, maxTtl: 3.0 };
            }
          }
          this.buildings.splice(bIdx, 1);
          tile.buildingId = null;
          this.markModified(tile);
          this.shakeAmount = 5.5;
          this.hitstopTimer = 0.036;
          sfx.chop();
          this.emitSnapshot(true);
          return;
        }
      }
      if (tile.wall) {
        tile.wall = false;
        this.resources.stone += 2;
        this.markModified(tile);
        this.spawnBurst(tx + 0.5, ty + 0.4, '#9ea4a8', 9);
        this.spawnFloatText(tx + 0.5, ty, '+2 Batu', '#dfe5e8');
        this.shakeAmount = 3.2;
        sfx.mine();
        this.emitSnapshot(true);
        return;
      }
      if (tile.road) {
        const wasNpc = tile.roadType !== 'player';
        tile.road = false;
        tile.roadType = 'none';
        if (!wasNpc) this.resources.stone += 1;
        this.markModified(tile);
        this.spawnBurst(tx + 0.5, ty + 0.5, wasNpc ? '#9c7f57' : '#b8a993', 6);
        this.spawnFloatText(tx + 0.5, ty, wasNpc ? 'Jalan warga dirapikan' : '+1 Batu', '#f5ebd6');
        sfx.chop();
        this.emitSnapshot(true);
        return;
      }
      if (tile.bridge) {
        tile.bridge = false;
        this.resources.wood += 2;
        this.markModified(tile);
        this.spawnBurst(tx + 0.5, ty + 0.5, '#8c5d32', 7);
        this.spawnFloatText(tx + 0.5, ty, '+2 Kayu', '#f0cba1');
        sfx.chop();
        this.emitSnapshot(true);
        return;
      }
      if (tile.torch) {
        tile.torch = false;
        this.torchKeys.delete(this.tileKey(tx, ty));
        this.resources.wood += 1;
        this.markModified(tile);
        this.spawnBurst(tx + 0.5, ty + 0.5, '#f0b842', 6, 'spark');
        this.spawnFloatText(tx + 0.5, ty, '+1 Kayu', '#f0cba1');
        sfx.chop();
        this.emitSnapshot(true);
        return;
      }
      this.showToast('Tidak ada bangunan/jalan di sini');
      sfx.error();
      return;
    }

    // INSPECT / SELECT / ORDER NPC
    if (this.activeToolMode === 'inspect') {
      let hitNpc: NpcEntity | null = null;
      let bestDist = 0.65;
      for (const npc of this.npcs) {
        const d = Math.hypot(npc.x - worldX, npc.y - worldY + 0.15);
        if (d < bestDist) {
          bestDist = d;
          hitNpc = npc;
        }
      }
      if (hitNpc) {
        this.selectedNpcId = hitNpc.id;
        hitNpc.squash = 0.45;
        sfx.bubble();
        this.emitSnapshot(true);
        return;
      }

      const sel = this.npcs.find((n) => n.id === this.selectedNpcId);
      const tile = this.getTile(tx, ty);
      if (tile.buildingId) {
        const clickedB = this.buildings.find((b) => b.id === tile.buildingId);
        if (clickedB && clickedB.kind === 'palace') {
          this.enterPalace();
          return;
        }
      }
      if (sel && (tile.biome === 'water' || tile.biome === 'deep_water')) {
        const spot = this.findNearestFishingSpot(tx, ty, 8);
        if (spot) {
          sel.intent = 'fish';
          sel.orderedByKing = true;
          sel.targetX = spot.shoreX + 0.5;
          sel.targetY = spot.shoreY + 0.58;
          sel.fishingWaterTile = { x: spot.waterX, y: spot.waterY };
          sel.fishingTimer = 0;
          sel.intentLabel = 'Memancing (Titah 50/50)';
          sel.bubble = {
            text: 'Siap memancing! 50% hasil untuk Paduka!',
            topic: 'royal',
            ttl: 3.6,
            maxTtl: 3.6,
          };
          this.spawnBurst(spot.shoreX + 0.5, spot.shoreY + 0.5, '#38bdf8', 8, 'circle', 1.8);
          sfx.click();
          this.emitSnapshot(true);
          return;
        }
      }
      if (sel && tile.biome !== 'water' && tile.biome !== 'deep_water') {
        sel.intent = 'player_order';
        sel.orderedByKing = tile.prop !== 'none';
        sel.targetX = tx + 0.5;
        sel.targetY = ty + 0.5;
        sel.targetTile = { x: tx, y: ty };
        sel.intentLabel = tile.prop !== 'none' ? 'Panen titah (50% Raja / 50% NPC)' : 'Menuju lokasi';
        sel.bubble = {
          text: tile.prop !== 'none' ? 'Siap! Hasilnya 50% untuk Raja, 50% untukku.' : 'Baik, aku ke sana!',
          topic: tile.prop !== 'none' ? 'royal' : 'work',
          ttl: 3.6,
          maxTtl: 3.6,
        };
        this.spawnBurst(tx + 0.5, ty + 0.5, '#e8bc4a', 5, 'circle', 1.5);
        sfx.click();
        this.emitSnapshot(true);
        return;
      }

      this.selectedNpcId = null;
      this.emitSnapshot(true);
      return;
    }

    // Build road (upgrades wild NPC dirt path automatically!)
    if (this.activeToolMode === 'road') {
      if (!this.canBuildAt(tx, ty, 'road')) { sfx.error(); return; }
      if (this.resources.stone < 1) { this.showToast('Butuh 1 Batu untuk jalan batu'); sfx.error(); return; }
      this.resources.stone -= 1;
      const t = this.getTile(tx, ty);
      const upgraded = t.road && t.roadType !== 'player';
      t.prop = 'none';
      t.road = true;
      t.roadType = 'player';
      this.markModified(t);
      this.spawnBurst(tx + 0.5, ty + 0.5, '#d6ccb8', 6);
      this.spawnFloatText(tx + 0.5, ty, upgraded ? 'Jalan diperbagus!' : '+Jalan Batu', '#f7efe0');
      sfx.build();
      this.emitSnapshot(true);
      return;
    }

    if (this.activeToolMode === 'wall') {
      if (!this.canBuildAt(tx, ty, 'wall')) { sfx.error(); return; }
      if (this.resources.stone < 3) { this.showToast('Butuh 3 Batu untuk tembok'); sfx.error(); return; }
      this.resources.stone -= 3;
      const t = this.getTile(tx, ty);
      t.prop = 'none';
      t.wall = true;
      t.road = false;
      t.roadType = 'none';
      t.torch = false;
      const wKey = this.tileKey(tx, ty);
      this.torchKeys.delete(wKey);
      this.regrowKeys.delete(wKey);
      this.markModified(t);
      this.spawnBurst(tx + 0.5, ty + 0.5, '#9ea4a8', 9);
      this.spawnFloatText(tx + 0.5, ty, '+Tembok', '#f7efe0');
      this.shakeAmount = 3.5;
      sfx.build();
      this.emitSnapshot(true);
      return;
    }

    if (this.activeToolMode === 'bridge') {
      if (!this.canBuildAt(tx, ty, 'bridge')) { sfx.error(); return; }
      if (this.resources.wood < 4) { this.showToast('Butuh 4 Kayu untuk jembatan'); sfx.error(); return; }
      this.resources.wood -= 4;
      const t = this.getTile(tx, ty);
      t.bridge = true;
      this.markModified(t);
      this.spawnBurst(tx + 0.5, ty + 0.5, '#a87643', 8);
      this.spawnFloatText(tx + 0.5, ty, '+Jembatan', '#f7efe0');
      sfx.build();
      this.emitSnapshot(true);
      return;
    }

    if (this.activeToolMode === 'torch') {
      if (!this.canBuildAt(tx, ty, 'torch')) { sfx.error(); return; }
      if (this.resources.wood < 2) { this.showToast('Butuh 2 Kayu untuk obor'); sfx.error(); return; }
      this.resources.wood -= 2;
      const t = this.getTile(tx, ty);
      t.torch = true;
      const tk = this.tileKey(tx, ty);
      this.torchKeys.add(tk);
      this.regrowKeys.delete(tk);
      this.markModified(t);
      this.spawnBurst(tx + 0.5, ty + 0.5, '#ffca42', 8, 'spark');
      this.spawnFloatText(tx + 0.5, ty, '+Obor Malam', '#ffe699');
      sfx.build();
      this.emitSnapshot(true);
      return;
    }

    // Build kingdom building (with Rotation + Procedural Fusion if next to an existing building!)
    if (this.activeToolMode === 'build') {
      const bp = this.blueprints[this.activeBuildKind];
      if (!this.canBuildAt(tx, ty, this.activeBuildKind)) {
        this.showToast('Lokasi tidak bisa dibangun');
        sfx.error();
        return;
      }
      if (
        this.resources.wood < bp.cost.wood ||
        this.resources.stone < bp.cost.stone ||
        this.resources.food < bp.cost.food ||
        this.resources.gold < bp.cost.gold ||
        this.coins < bp.goldCost
      ) {
        this.showToast(`Sumber daya kurang untuk ${bp.name}`);
        sfx.error();
        return;
      }

      this.resources.wood -= bp.cost.wood;
      this.resources.stone -= bp.cost.stone;
      this.resources.food -= bp.cost.food;
      this.resources.gold -= bp.cost.gold;
      this.coins -= bp.goldCost;

      const t = this.getTile(tx, ty);
      t.prop = 'none';
      t.road = false;
      t.roadType = 'none';
      t.torch = false;
      if (this.activeBuildKind === 'dock') t.bridge = false;
      const bKey = this.tileKey(tx, ty);
      this.torchKeys.delete(bKey);
      this.regrowKeys.delete(bKey);
      const id = this.genId(`b_${this.activeBuildKind}`);
      t.buildingId = id;
      this.markModified(t);

      // Check for adjacent player building to trigger Procedural Building Fusion!
      const neighbor = this.findAdjacentPlayerBuilding(tx, ty);
      const fused = neighbor ? fuseBuildingWithNeighbor(bp, neighbor) : null;

      this.buildings.push({
        id,
        kind: this.activeBuildKind,
        name: fused ? fused.name : bp.name,
        tx,
        ty,
        level: 1,
        rotation: this.buildRotation,
        builtBy: 'player',
        isCombined: Boolean(fused),
        secondaryRoofColor: fused?.secondaryRoofColor,
        mergedWithId: neighbor?.id,
        mergedKind: neighbor?.kind,
        compoundTag: fused?.compoundTag,
        roofColor: bp.roofColor,
        trimColor: bp.trimColor,
        bannerColor: bp.bannerColor,
        bonusStat: bp.bonusStat,
        bonusLabel: fused ? fused.bonusLabel : bp.bonusLabel,
        popScale: 0.25,
        prodTimer: 0,
        builtDay: this.day,
      });

      this.happiness = Math.min(100, this.happiness + (bp.happinessBonus ?? 1) + (fused ? 2 : 0));
      this.market.wood.demand = Math.min(120, this.market.wood.demand + 3);
      this.market.stone.demand = Math.min(120, this.market.stone.demand + 2);

      if (this.activeBuildKind === 'palace') {
        this.ensureRoyalGrounds(false);
      }

      this.spawnBurst(tx + 0.5, ty + 0.4, bp.roofColor, 14, 'square', 3.2);
      if (fused) {
        this.spawnBurst(tx + 0.5, ty + 0.4, '#ffd966', 12, 'spark', 3.0);
        this.spawnFloatText(tx + 0.5, ty - 0.15, fused.name, '#ffe680');
        this.addChronicle('build', `Menggabungkan bangunan: ${fused.name}.`);
      } else {
        this.spawnFloatText(tx + 0.5, ty - 0.1, bp.name, '#ffe8a3');
        this.addChronicle('build', `Membangun ${bp.name} (${bp.bonusLabel}).`);
      }
      this.shakeAmount = 5.5;
      this.hitstopTimer = 0.032;
      sfx.build();
      this.emitSnapshot(true);
      return;
    }

    // Harvesting with procedural tool
    const tile = this.getTile(tx, ty);
    if (tile.prop === 'none') {
      sfx.click();
      return;
    }

    const tool = this.getActiveTool();
    const power = tool ? tool.power : 1;
    tile.propHp -= power;
    this.markModified(tile);

    const prop = tile.prop;
    const isTree = prop === 'tree_oak' || prop === 'tree_pine' || prop === 'tree_palm' || prop === 'tree_swamp' || prop === 'cactus';
    const isStone = prop === 'rock' || prop === 'ore_gold' || prop === 'ruin';
    const isFood = prop === 'berry' || prop === 'wheat_wild' || prop === 'flower' || prop === 'reeds';

    if (isTree) {
      sfx.chop();
      this.spawnBurst(tx + 0.5, ty + 0.35, '#8a5a32', 7);
    } else if (isStone) {
      sfx.mine();
      this.spawnBurst(tx + 0.5, ty + 0.35, prop === 'ore_gold' ? '#e8b938' : '#a0a6ab', 8, 'spark');
    } else {
      sfx.forage();
      this.spawnBurst(tx + 0.5, ty + 0.35, prop === 'berry' ? '#d14343' : '#d6b447', 6);
    }

    this.shakeAmount = 3.2;
    if (tile.propHp <= 0) {
      this.hitstopTimer = 0.028;
      if (isTree) {
        const gain = 3 + (tool?.kind === 'axe' ? tool.power : 0);
        this.resources.wood += gain;
        this.spawnFloatText(tx + 0.5, ty, `+${gain} Kayu`, '#f0cba1');
      } else if (prop === 'ore_gold') {
        const goldGain = 2 + (tool?.kind === 'pickaxe' && this.rng() < 0.5 ? 1 : 0);
        this.resources.gold += goldGain;
        this.resources.stone += 2;
        this.spawnFloatText(tx + 0.5, ty, `+${goldGain} Emas · +2 Batu`, '#ffe17d');
      } else if (prop === 'ruin') {
        const coinGain = 25 + Math.floor(this.rng() * 35);
        this.coins += coinGain;
        this.resources.gold += 2;
        this.spawnFloatText(tx + 0.5, ty, `+${coinGain} Koin · +2 Emas`, '#ffe17d');
        this.addChronicle('event', `Menemukan harta reruntuhan kuno (+${coinGain} koin).`);
        sfx.coin();
      } else if (isStone) {
        const gain = 3 + (tool?.kind === 'pickaxe' ? tool.power : 0);
        this.resources.stone += gain;
        this.spawnFloatText(tx + 0.5, ty, `+${gain} Batu`, '#dfe5e8');
      } else if (isFood) {
        const gain = prop === 'flower' ? 1 : 3 + (tool?.kind === 'hoe' ? 1 : 0);
        this.resources.food += gain;
        this.spawnFloatText(tx + 0.5, ty, `+${gain} Pangan`, '#b8ed8c');
      }

      if (tool && this.rng() < tool.bonusChance) {
        if (tool.bonusResource === 'coins') {
          this.coins += 4;
          this.spawnFloatText(tx + 0.5, ty - 0.35, '+4 Koin (bonus)', '#ffd86b');
        } else {
          this.resources[tool.bonusResource] += 2;
          this.spawnFloatText(tx + 0.5, ty - 0.35, `+2 ${RESOURCE_LABELS[tool.bonusResource]} (bonus)`, '#ffd86b');
        }
      }

      tile.prop = 'none';
      tile.regrowTimer = 38 + this.rng() * 30;
      this.regrowKeys.add(this.tileKey(tile.x, tile.y));
      this.markModified(tile);
      this.emitSnapshot(true);
    }
  }

  public craftProceduralTool() {
    sfx.unlock();
    if (this.resources.wood < 10 || this.resources.stone < 10 || this.resources.gold < 2 || this.coins < 25) {
      this.showToast('Butuh 10 Kayu, 10 Batu, 2 Emas, 25 Koin');
      sfx.error();
      return;
    }
    this.resources.wood -= 10;
    this.resources.stone -= 10;
    this.resources.gold -= 2;
    this.coins -= 25;

    const smithyCount = this.buildings.filter((b) => b.kind === 'smithy').length;
    const libraryCount = this.buildings.filter((b) => b.kind === 'library').length;
    const tool = generateProceduralTool(this.rng, undefined, smithyCount * 0.14 + libraryCount * 0.08);
    this.tools.push(tool);
    this.activeToolId = tool.id;
    this.activeToolMode = tool.kind;
    this.addChronicle('craft', `Merakit alat ${tool.rarity}: ${tool.name} (${tool.affixLabel}).`);
    this.showToast(`Alat baru: ${tool.name}`);
    sfx.coin();
    this.emitSnapshot(true);
  }

  public recruitNpc(forcedRole?: NpcEntity['role']) {
    sfx.unlock();
    if (this.npcs.filter((n) => !n.isVisitor).length >= this.getHousingCap()) {
      this.showToast('Hunian penuh! Bangun Wisma baru dulu.');
      sfx.error();
      return;
    }
    const costCoins = forcedRole === 'Penjaga' ? 32 : 28;
    if (this.coins < costCoins || this.resources.food < 10) {
      this.showToast(`Butuh ${costCoins} Koin & 10 Pangan`);
      sfx.error();
      return;
    }
    this.coins -= costCoins;
    this.resources.food -= 10;
    const hall = this.buildings.find((b) => b.kind === 'hall');
    const sx = (hall ? hall.tx : 0) + (this.rng() - 0.5) * 2.4;
    const sy = (hall ? hall.ty + 1.2 : 1.2) + (this.rng() - 0.5) * 1.4;
    const npc = createProceduralNpc(this.rng, sx, sy, forcedRole, this.day);
    npc.bubble = {
      text: forcedRole === 'Penjaga' ? 'Siap berpatroli menjaga warga!' : `Salam! Aku ${npc.name.split(' ')[0]}.`,
      topic: forcedRole === 'Penjaga' ? 'guard' : 'chat',
      ttl: 5,
      maxTtl: 5,
    };
    this.npcs.push(npc);
    this.selectedNpcId = npc.id;
    this.spawnBurst(sx, sy, '#f0d073', 12, 'spark', 2.4);
    this.addChronicle('npc', `${npc.name} (${npc.role}) bergabung ke kerajaan.`);
    sfx.eventChime(true);
    this.emitSnapshot(true);
  }

  public spawnVisitingMerchant() {
    if (this.npcs.filter((n) => n.isVisitor).length >= 2) return;
    const angle = this.rng() * Math.PI * 2;
    const mx = Math.cos(angle) * 11;
    const my = Math.sin(angle) * 9;
    const merchant = createProceduralNpc(this.rng, mx, my, 'Saudagar', this.day, true);
    const marketB = this.buildings.find((b) => b.kind === 'market') ?? this.buildings.find((b) => b.kind === 'hall');
    merchant.targetX = (marketB ? marketB.tx : 0) + 0.5 + (this.rng() - 0.5) * 1.1;
    merchant.targetY = (marketB ? marketB.ty + 1.15 : 1.15);
    merchant.bubble = {
      text: 'Kafilah saudagar datang membawa kabar!',
      topic: 'merchant',
      ttl: 5.5,
      maxTtl: 5.5,
    };
    this.npcs.push(merchant);
    this.addChronicle('trade', `Saudagar tamu ${merchant.name} tiba di kerajaan.`);
    this.showToast(`Saudagar ${merchant.name.split(' ')[0]} tiba!`);
    sfx.coin();
  }

  public tradeMarket(res: ResourceKey, action: 'buy' | 'sell', amount = 5) {
    sfx.unlock();
    const item = this.market[res];
    if (action === 'buy') {
      const totalCost = Math.ceil(item.price * amount);
      if (this.coins < totalCost) {
        this.showToast(`Koin tidak cukup (butuh ${totalCost})`);
        sfx.error();
        return;
      }
      this.coins -= totalCost;
      this.resources[res] += amount;
      item.supply = Math.max(4, item.supply - amount);
      item.demand = Math.min(130, item.demand + amount * 0.9);
      this.recalcPrice(item);
      this.addChronicle('trade', `Membeli ${amount} ${item.name} seharga ${totalCost} koin.`);
      sfx.coin();
    } else {
      if (this.resources[res] < amount) {
        this.showToast(`${item.name} kurang untuk dijual`);
        sfx.error();
        return;
      }
      const totalGain = Math.floor(item.price * amount);
      this.resources[res] -= amount;
      this.coins += totalGain;
      item.supply = Math.min(160, item.supply + amount);
      item.demand = Math.max(8, item.demand - amount * 0.5);
      this.recalcPrice(item);
      this.addChronicle('trade', `Menjual ${amount} ${item.name} senilai ${totalGain} koin.`);
      sfx.coin();
    }
    this.emitSnapshot(true);
  }

  private recalcPrice(item: MarketItem) {
    const ratio = (item.demand + 8) / (item.supply + 12);
    const raw = item.basePrice * Math.pow(ratio, 0.72) * item.eventMultiplier;
    const clamped = Math.max(item.basePrice * 0.45, Math.min(item.basePrice * 3.1, raw));
    item.price = +(item.price * 0.45 + clamped * 0.55).toFixed(1);
  }

  public triggerDarkEvent(kind?: EventKind) {
    const darkKinds: EventKind[] = [
      'dark_eclipse',
      'dark_execution',
      'dark_plague',
      'dark_riot',
      'dark_ritual',
      'coup_attempt',
    ];
    const picked = kind ?? darkKinds[Math.floor(this.rng() * darkKinds.length)];
    this.triggerRandomEvent(picked);
  }

  public triggerRandomEvent(forcedKind?: EventKind) {
    sfx.unlock();
    if (this.activeEvent?.affectedResource) {
      this.market[this.activeEvent.affectedResource].eventMultiplier = 1;
    }

    const evt = generateProceduralEvent(this.rng, this.day, this.market, this.loyalty, this.government, forcedKind);
    this.activeEvent = evt;
    this.nextEventIn = 90 + this.rng() * 35;

    if (evt.affectedResource) {
      const m = this.market[evt.affectedResource];
      m.demand = Math.max(8, Math.min(140, m.demand + (evt.demandDelta ?? 0)));
      m.eventMultiplier = evt.priceMultiplier ?? 1;
      this.recalcPrice(m);
    }

    if (evt.kind === 'heroic_awakening') {
      const residents = this.npcs.filter((n) => !n.isVisitor);
      const chosen = residents.length > 0 ? residents[Math.floor(this.rng() * residents.length)] : null;
      if (chosen) {
        chosen.stats = chosen.stats ?? createEmptyNpcStats();
        chosen.stats.monstersSlain += 3;
        chosen.magicColor = '#f5c242';
        chosen.magicTimer = 6.5;
        chosen.buffTimer = 36;
        this.checkNpcTitlePromotion(chosen);
      }
      this.happiness = Math.min(100, this.happiness + 12);
      this.loyalty = Math.min(100, this.loyalty + 10);
      this.coins += 25;
      this.coordinateEventFormation(evt);
    } else if (evt.kind === 'city_barrier') {
      this.castGrandCityBarrier();
      this.emitSnapshot(true);
      return;
    } else if (evt.kind === 'sacred_blessing') {
      this.loyalty = Math.min(100, this.loyalty + 10);
      this.piety = Math.min(100, this.piety + 12);
      this.happiness = Math.min(100, this.happiness + 8);
      this.resources.food += 10;
    } else if (evt.kind === 'coup_attempt') {
      this.loyalty = Math.max(15, this.loyalty - 8);
      this.shakeAmount = Math.max(this.shakeAmount, 4.5);
      this.spawnLowThreatEnemyOutskirt('rebel');
      this.spawnLowThreatEnemyOutskirt('rebel');
      this.pendingDilemma = {
        id: `dil_${evt.id}`,
        eventKind: 'coup_attempt',
        title: 'Kudeta di Gerbang Istana!',
        description: 'Pemberontak bersenjata berkumpul menuntut perubahan kepemimpinan. Apa titah Paduka?',
        choices: [
          { id: 'crush_coup', label: 'Tumpas Tegas (-15c)', hint: '+8 Loyal, -8 Bahagia', tone: 'dark' },
          { id: 'bribe_rebels', label: 'Damai & Bayar (-35c)', hint: '+10 Loyal, +4 Bahagia', tone: 'gold' },
          { id: 'switch_democracy', label: 'Buka Demokrasi', hint: '+12 Loyal, +10 Bahagia', tone: 'wood' },
        ],
      };
    } else if (evt.kind === 'dark_eclipse') {
      this.happiness = Math.max(15, this.happiness - 6);
      this.darknessOverlay = Math.max(this.darknessOverlay, 0.72);
      this.spawnWildMonsterFar();
      if (!this.enemies.some((e) => e.isBoss && !e.fleeing)) {
        this.spawnBossMonster('lich_king');
      }
    } else if (evt.kind === 'dark_execution') {
      const candidates = this.npcs.filter((n) => !n.isVisitor);
      const accused = candidates.length > 1 ? candidates[Math.floor(this.rng() * candidates.length)] : null;
      if (accused) {
        this.pendingDilemma = {
          id: `dil_${evt.id}`,
          eventKind: 'dark_execution',
          title: `Sidang Kelam: ${accused.name}`,
          description: `${accused.name} (${accused.role}) dituduh menyebarkan hasutan rahasia terhadap takhta. Tentukan vonis Paduka.`,
          targetNpcId: accused.id,
          targetNpcName: accused.name,
          choices: [
            { id: 'execute', label: 'Eksekusi Pemenggalan', hint: 'Otoriter +6 Loyal · Rakyat takut', tone: 'dark' },
            { id: 'exile', label: 'Asingkan Keluar Desa', hint: '+4 Loyal, -4 Bahagia', tone: 'wood' },
            { id: 'pardon', label: 'Ampuni di Alun-alun', hint: '+8 Bahagia, +6 Suci', tone: 'gold' },
          ],
        };
      } else {
        this.showToast('Tidak cukup warga untuk sidang pemenggalan.');
      }
    } else if (evt.kind === 'dark_plague') {
      const priests = this.npcs.filter((n) => n.role === 'Pendeta').length;
      const loss = Math.max(2, 8 - priests * 2);
      this.resources.food = Math.max(0, this.resources.food - loss);
      this.happiness = Math.max(15, this.happiness - Math.max(3, 8 - priests * 2));
    } else if (evt.kind === 'dark_riot') {
      this.loyalty = Math.max(10, this.loyalty - 7);
      this.happiness = Math.max(15, this.happiness - 6);
      this.spawnLowThreatEnemyOutskirt('rebel');
      this.spawnLowThreatEnemyOutskirt('rebel');
    } else if (evt.kind === 'dark_ritual') {
      this.darknessOverlay = Math.max(this.darknessOverlay, 0.45);
      this.pendingDilemma = {
        id: `dil_${evt.id}`,
        eventKind: 'dark_ritual',
        title: 'Ritual Terlarang Ditemukan!',
        description: 'Lingkaran sihir kelam memancarkan energi emas di luar perbatasan. Apa keputusan Paduka?',
        choices: [
          { id: 'harvest_dark', label: 'Biarkan Demi Harta', hint: '+45c, +6 Emas, -14 Suci', tone: 'dark' },
          { id: 'banish_ritual', label: 'Bubarkan & Sucikan', hint: '+14 Suci, +6 Bahagia', tone: 'gold' },
        ],
      };
    } else if (evt.kind === 'meteor') {
      for (let i = 0; i < 6; i++) {
        const angle = this.rng() * Math.PI * 2;
        const dist = 5 + this.rng() * 8;
        const mx = Math.round(Math.cos(angle) * dist);
        const my = Math.round(Math.sin(angle) * dist);
        const t = this.getTile(mx, my);
        if (!t.buildingId && t.biome !== 'water' && t.biome !== 'deep_water') {
          t.prop = i % 2 === 0 ? 'ore_gold' : 'rock';
          t.propHp = 5;
          t.maxPropHp = 5;
          this.markModified(t);
          this.spawnBurst(mx + 0.5, my + 0.5, '#f0b842', 14, 'spark', 3.4);
        }
      }
    } else if (evt.kind === 'harvest') {
      this.resources.food += 12;
      this.happiness = Math.min(100, this.happiness + 4);
      this.market.food.supply = Math.min(150, this.market.food.supply + 15);
    } else if (evt.kind === 'festival') {
      this.happiness = Math.min(100, this.happiness + 10);
      this.loyalty = Math.min(100, this.loyalty + 5);
      for (const npc of this.npcs) {
        npc.happiness = Math.min(100, npc.happiness + 14);
        npc.socialCooldown = 0.5;
      }
    } else if (evt.kind === 'merchant_visit') {
      this.spawnVisitingMerchant();
    } else if (evt.kind === 'pest_raid') {
      this.spawnLowThreatEnemyOutskirt();
      this.spawnLowThreatEnemyOutskirt();
    } else if (evt.kind === 'wanderer') {
      const curPop = this.npcs.filter((n) => !n.isVisitor).length;
      if (curPop >= this.getHousingCap()) {
        this.coins += 18;
        this.resources.food += 8;
        this.addChronicle('event', 'Pengembara mampir memberi hadiah (+18 Koin, +8 Pangan) karena hunian penuh.');
      } else {
        const hall = this.buildings.find((b) => b.kind === 'hall');
        const wx = (hall ? hall.tx : 0) + (this.rng() - 0.5) * 3;
        const wy = (hall ? hall.ty + 1.5 : 1.5) + (this.rng() - 0.5) * 1.5;
        const wanderer = createProceduralNpc(this.rng, wx, wy, undefined, this.day);
        wanderer.bubble = { text: 'Kabar kerajaan ini terdengar jauh!', topic: 'event', ttl: 6, maxTtl: 6 };
        this.npcs.push(wanderer);
        this.spawnBurst(wx, wy, '#d6b458', 14, 'spark', 2.6);
        this.addChronicle('npc', `Pengembara ${wanderer.name} (${wanderer.role}) bergabung.`);
      }
    } else if (evt.kind === 'bard_troupe') {
      this.happiness = Math.min(100, this.happiness + 14);
      this.loyalty = Math.min(100, this.loyalty + 8);
      for (const npc of this.npcs) {
        npc.happiness = Math.min(100, npc.happiness + 18);
        npc.energy = Math.min(100, npc.energy + 30);
        npc.socialCooldown = 0.5;
      }
    } else if (evt.kind === 'aurora_mist') {
      this.piety = Math.min(100, this.piety + 8);
      for (const npc of this.npcs) {
        npc.maxHp = npc.maxHp ?? getRoleMaxHp(npc.role);
        if (!npc.isDowned) {
          npc.hp = Math.min(npc.maxHp, (npc.hp ?? npc.maxHp) + Math.ceil(npc.maxHp * 0.45));
          npc.energy = Math.min(100, npc.energy + 45);
          npc.buffTimer = Math.max(npc.buffTimer ?? 0, 22);
          npc.magicColor = '#2dd4bf';
          npc.magicTimer = 4.2;
        }
      }
      this.autoManageRescues();
    } else if (evt.kind === 'royal_tournament') {
      const fighters = this.npcs.filter(
        (n) => !n.isVisitor && !n.isDowned && (n.role === 'Ksatria' || n.role === 'Penjaga' || n.role === 'Petualang'),
      );
      const pool = fighters.length > 0 ? fighters : this.npcs.filter((n) => !n.isVisitor && !n.isDowned);
      const winner = pool.length > 0 ? pool[Math.floor(this.rng() * pool.length)] : null;
      if (winner) {
        winner.coins += 28;
        winner.buffTimer = Math.max(winner.buffTimer ?? 0, 35);
        if (this.rng() < 0.55) this.grantNpcItem(winner, 'langka', 'weapon', 'Hadiah Turnamen');
        else this.grantNpcSkill(winner, 'Juara Turnamen');
        winner.bubble = { text: 'Juara turnamen kerajaan!', topic: 'sacred', ttl: 4.5, maxTtl: 4.5 };
      }
      this.happiness = Math.min(100, this.happiness + 10);
      this.coins += 18;
    } else if (evt.kind === 'fish_migration') {
      this.resources.food += 14;
      this.market.food.supply = Math.min(150, this.market.food.supply + 20);
      this.happiness = Math.min(100, this.happiness + 6);
    } else if (evt.kind === 'ancient_ruins') {
      this.pendingDilemma = {
        id: `dil_${evt.id}`,
        eventKind: 'ancient_ruins',
        title: 'Penemuan Reruntuhan Kuno!',
        description: 'Penjelajah menemukan peti peninggalan dan prasasti kuno di luar desa. Apa titah Paduka?',
        choices: [
          { id: 'claim_ruins', label: 'Ambil Harta & Relik', hint: '+45c, +4 Emas, +Item Epik', tone: 'gold' },
          { id: 'study_ruins', label: 'Pelajari Prasasti', hint: '+10 Suci, +Skill baru', tone: 'wood' },
          { id: 'seal_ruins', label: 'Segel Demi Keamanan', hint: '+12 Loyal, +8 Bahagia', tone: 'dark' },
        ],
      };
    } else if (evt.kind === 'timber_boom') {
      this.resources.wood += 14;
      this.resources.stone += 10;
      this.market.wood.demand = Math.min(150, this.market.wood.demand + 18);
      this.market.stone.demand = Math.min(150, this.market.stone.demand + 12);
    } else if (evt.kind === 'royal_tribute') {
      this.ensureRoyalGrounds(false);
      const tributeCoins = 12 + Math.min(35, this.npcs.filter((n) => !n.isVisitor).length * 3);
      this.coins += tributeCoins;
      this.resources.food += 6;
      this.loyalty = Math.min(100, this.loyalty + 14);
      this.happiness = Math.min(100, this.happiness + 10);
      this.spawnBurst(this.plazaCenter.x + 0.5, this.plazaCenter.y - 2.2, '#f5c242', 20, 'spark', 3.2);
      this.addChronicle('royal', `Upeti warga terkumpul di lantai kastil (+${tributeCoins}c, +6 Pangan, +14 Loyal).`);
    } else if (evt.kind === 'royal_parade') {
      this.ensureRoyalGrounds(false);
      this.loyalty = Math.min(100, this.loyalty + 12);
      this.happiness = Math.min(100, this.happiness + 12);
      this.coins += 16;
      this.spawnBurst(this.plazaCenter.x + 0.5, this.plazaCenter.y + 0.5, '#ef4444', 18, 'spark', 3.0);
    } else if (evt.kind === 'plaza_feast') {
      this.ensureRoyalGrounds(false);
      this.happiness = Math.min(100, this.happiness + 16);
      this.loyalty = Math.min(100, this.loyalty + 8);
      for (const npc of this.npcs) {
        if (npc.isVisitor || npc.isDowned) continue;
        npc.energy = Math.min(100, npc.energy + 45);
        npc.happiness = Math.min(100, npc.happiness + 20);
        npc.hp = Math.min(npc.maxHp ?? getRoleMaxHp(npc.role), (npc.hp ?? 10) + 3);
      }
      this.spawnBurst(this.plazaCenter.x + 0.5, this.plazaCenter.y + 0.5, '#fbbf24', 22, 'spark', 3.4);
    } else if (evt.kind === 'royal_assembly') {
      this.ensureRoyalGrounds(false);
      this.pendingDilemma = {
        id: `dil_${evt.id}`,
        eventKind: 'royal_assembly',
        title: 'Sidang Agung Rakyat di Alun-Alun',
        description: 'Warga berkumpul rapi menghadap istana menunggu kebijakan kerajaan hari ini. Apa titah Paduka?',
        choices: [
          { id: 'subsidy', label: 'Subsidi Pangan Rakyat', hint: '-12 Pangan, +14 Bahagia, +10 Loyal', tone: 'gold' },
          { id: 'public_works', label: 'Proyek Kerja Bakti', hint: '-25c, +12 Kayu, +10 Batu', tone: 'wood' },
          { id: 'feast_tax', label: 'Pungut Pajak Perayaan', hint: '+40c, -6 Bahagia, +4 Loyal', tone: 'dark' },
        ],
      };
    }

    const isDarkEvt = Boolean(evt.isDark);
    for (const npc of this.npcs) {
      this.pushMemory(npc, {
        id: `mem_evt_${evt.id}_${npc.id}`,
        day: this.day,
        kind: 'event',
        subjectName: evt.title,
        summary: `Menyaksikan ${evt.title}.`,
        sentiment: isDarkEvt || evt.kind === 'storm' || evt.kind === 'drought' ? -2 : 1,
      });
      if (this.rng() < 0.58) {
        npc.bubble = {
          text:
            evt.kind === 'storm' ? 'Hujan deras! Hati-hati.'
              : evt.kind === 'festival' ? 'Ayo berkumpul merayakan!'
                : evt.kind === 'coup_attempt' ? 'Ksatria! Ada pemberontak!'
                  : evt.kind === 'dark_eclipse' ? 'Langit gelap gulita! Nyalakan obor!'
                    : evt.kind === 'dark_execution' ? 'Suasana alun-alun begitu mencekam...'
                      : evt.kind === 'dark_plague' ? 'Kabut bayangan melemahkan warga!'
                        : evt.kind === 'dark_riot' ? 'Waspada kerusuhan di pinggiran!'
                          : evt.kind === 'dark_ritual' ? 'Ada aura sihir gelap di luar!'
                            : evt.kind === 'sacred_blessing' ? 'Berkah suci telah tiba!'
                              : `Ada ${evt.title}!`,
          topic: evt.kind === 'sacred_blessing' ? 'sacred' : 'event',
          ttl: 5,
          maxTtl: 5,
        };
      }
    }

    this.coordinateEventFormation(evt);

    const positive = !isDarkEvt && evt.kind !== 'storm' && evt.kind !== 'drought' && evt.kind !== 'pest_raid';
    sfx.eventChime(positive);
    this.addChronicle(
      isDarkEvt ? 'dark' : evt.kind === 'heroic_awakening' ? 'hero' : evt.kind === 'sacred_blessing' ? 'sacred' : 'event',
      `${evt.title}: ${evt.description}`,
    );
    this.showToast(evt.title);
    this.emitSnapshot(true);
  }

  private spawnLowThreatEnemyOutskirt(forcedKind?: EnemyEntity['kind']) {
    const nonMonsters = this.enemies.filter((e) => !e.isMonster).length;
    if (nonMonsters >= 4) return;
    const angle = this.rng() * Math.PI * 2;
    const dist = 8 + this.rng() * 5;
    const ex = Math.cos(angle) * dist;
    const ey = Math.sin(angle) * dist;
    const tile = this.getTile(Math.floor(ex), Math.floor(ey));
    if (tile.biome === 'water' || tile.biome === 'deep_water') return;
    this.enemies.push(createLowThreatEnemy(this.rng, ex, ey, forcedKind));
  }

  private pushMemory(npc: NpcEntity, entry: MemoryEntry) {
    const cap = npc.abilities.some((a) => a.id === 'sharp_memory') ? 16 : 10;
    npc.memories.unshift(entry);
    if (npc.memories.length > cap) {
      npc.memories.length = cap;
    }
  }

  private updateRelationship(a: NpcEntity, b: NpcEntity, delta: number, topic: string) {
    const bonus = a.abilities.some((ab) => ab.id === 'sharp_memory') ? 1.35 : 1;
    const prev = a.relationships[b.id] ?? {
      targetId: b.id,
      targetName: b.name,
      score: 0,
      interactions: 0,
      lastDay: this.day,
      lastTopic: topic,
      label: 'Kenalan',
    };
    prev.score = Math.max(-100, Math.min(100, Math.round(prev.score + delta * bonus)));
    prev.interactions += 1;
    prev.lastDay = this.day;
    prev.lastTopic = topic;
    prev.label = relationshipLabel(prev.score);
    a.relationships[b.id] = prev;
  }

  public update(rawDt: number) {
    const clamped = Math.min(rawDt, 0.05);
    this.time += clamped;

    if (this.shakeAmount > 0.05) {
      this.shakeAmount *= Math.pow(0.002, clamped);
    } else {
      this.shakeAmount = 0;
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= clamped;
      if (this.toastTimer <= 0) {
        this.toastText = null;
        this.emitSnapshot(true);
      }
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= clamped;
      return;
    }

    // Swap-pop pooled particle update (O(1) removal, zero GC allocations)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= clamped;
      if (p.life <= 0) {
        const lastIdx = this.particles.length - 1;
        this.particles[i] = this.particles[lastIdx];
        this.particles.pop();
        if (this.particlePool.length < MAX_PARTICLES) this.particlePool.push(p);
        continue;
      }
      p.x += p.vx * clamped;
      p.y += p.vy * clamped;
      p.vz -= p.gravity * clamped;
      p.z = Math.max(0, p.z + p.vz * clamped);
      if (p.z === 0) {
        p.vx *= 0.6;
        p.vy *= 0.6;
        p.vz *= -0.35;
      }
    }

    // Swap-pop pooled floating text update
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.life -= clamped;
      f.y -= 0.75 * clamped;
      if (f.life <= 0) {
        const lastIdx = this.floatingTexts.length - 1;
        this.floatingTexts[i] = this.floatingTexts[lastIdx];
        this.floatingTexts.pop();
        if (this.floatingTextPool.length < MAX_FLOATING_TEXTS) this.floatingTextPool.push(f);
      }
    }

    for (const b of this.buildings) {
      if (b.popScale < 1) {
        b.popScale = Math.min(1, b.popScale + clamped * 4.5);
      }
    }

    if (this.mode === 'PAUSED') return;

    const dt = this.mode === 'TITLE_MENU' ? clamped * 0.85 : clamped * this.speedMultiplier;

    if (this.mode === 'TITLE_MENU') {
      this.titleAngle += clamped * 0.14;
      this.camX = Math.sin(this.titleAngle) * 3.8;
      this.camY = Math.cos(this.titleAngle * 0.75) * 2.2;
    }

    if (this.mode === 'PLAYING') {
      this.dayTime += dt / DAY_LENGTH_SEC;
      if (this.dayTime >= 1) {
        this.dayTime -= 1;
        this.day += 1;
        const upkeepFood = Math.max(1, Math.floor(this.npcs.filter((n) => !n.isVisitor).length * 0.8));
        if (this.resources.food >= upkeepFood) {
          this.resources.food -= upkeepFood;
          this.happiness = Math.min(100, this.happiness + 1);
        } else {
          this.resources.food = 0;
          this.happiness = Math.max(15, this.happiness - 6);
          this.showToast('Stok Pangan menipis! Warga lapar.');
        }
        this.addChronicle('event', `Hari ke-${this.day} dimulai (Konsumsi -${upkeepFood} Pangan).`);
      }

      if (this.activeEvent) {
        this.activeEvent.remaining -= dt;
        if (this.activeEvent.remaining <= 0) {
          if (this.activeEvent.affectedResource) {
            this.market[this.activeEvent.affectedResource].eventMultiplier = 1;
          }
          this.addChronicle('event', `${this.activeEvent.title} telah berakhir.`);
          this.activeEvent = null;
          this.nextEventIn = 85 + this.rng() * 35;
        }
      } else {
        this.nextEventIn -= dt;
        if (this.nextEventIn <= 0) this.triggerRandomEvent();
      }

      // Periodic visiting merchant arrival (unhurried pace)
      this.merchantTimer -= dt;
      if (this.merchantTimer <= 0) {
        this.merchantTimer = 68 + this.rng() * 30;
        this.spawnVisitingMerchant();
      }

      // Smooth darkness overlay for Dark Eclipse / Ritual / Execution (softened by City Barrier!)
      const rawTargetDark =
        this.activeEvent?.kind === 'dark_eclipse'
          ? 0.92
          : this.activeEvent?.kind === 'dark_ritual'
            ? 0.52
            : 0;
      const targetDark = this.cityBarrier ? rawTargetDark * 0.35 : rawTargetDark;
      this.darknessOverlay += (targetDark - this.darknessOverlay) * Math.min(1, clamped * 1.4);
      if (Math.abs(this.darknessOverlay) < 0.005) this.darknessOverlay = 0;

      // Update Grand City Magic Barrier expansion & expiry
      if (this.cityBarrier) {
        this.cityBarrier.radius += (this.cityBarrier.maxRadius - this.cityBarrier.radius) * Math.min(1, clamped * 3.0);
        this.cityBarrier.remaining -= dt;
        if (this.cityBarrier.remaining <= 0) {
          this.addChronicle('hero', `Perisai Agung milik ${this.cityBarrier.casterName.split(' ')[0]} meredup perlahan.`);
          this.cityBarrier = null;
        }
      }

      // Periodic monster boss spawns (big XP & rewards!) + organic squad rallying
      this.bossSpawnTimer -= dt;
      if (this.bossSpawnTimer <= 0) {
        this.bossSpawnTimer = 145 + this.rng() * 55;
        this.spawnBossMonster();
      }
      this.squadAutoTimer -= dt;
      if (this.squadAutoTimer <= 0) {
        this.squadAutoTimer = 12 + this.rng() * 6;
        this.autoManageSquads();
      }
      this.rescueTimer -= dt;
      if (this.rescueTimer <= 0) {
        this.rescueTimer = 2.5;
        this.autoManageRescues();
      }

      // Periodic very-low-threat enemy on outskirts (gentle pace)
      this.enemySpawnTimer -= dt;
      if (this.enemySpawnTimer <= 0) {
        this.enemySpawnTimer = 85 + this.rng() * 45;
        this.spawnLowThreatEnemyOutskirt();
      }

      // Periodic wilderness monster far from village so Adventurers always have targets
      this.monsterSpawnTimer -= dt;
      if (this.monsterSpawnTimer <= 0) {
        this.monsterSpawnTimer = 28 + this.rng() * 18;
        this.spawnWildMonsterFar();
      }
    }

    // Update pooled procedural magic bolts
    for (let i = this.spellBolts.length - 1; i >= 0; i--) {
      const sb = this.spellBolts[i];
      sb.life -= clamped;
      sb.x += sb.vx * clamped;
      sb.y += sb.vy * clamped;
      if (sb.life <= 0) {
        const lastIdx = this.spellBolts.length - 1;
        this.spellBolts[i] = this.spellBolts[lastIdx];
        this.spellBolts.pop();
        if (this.spellBoltPool.length < 48) this.spellBoltPool.push(sb);
      }
    }

    this.marketTickTimer += dt;
    if (this.marketTickTimer >= 3.0) {
      this.marketTickTimer = 0;
      this.stepMarketEconomy();
    }

    this.passiveTickTimer += dt;
    if (this.passiveTickTimer >= 6.0 && this.mode === 'PLAYING') {
      this.passiveTickTimer = 0;
      let loyaltyDrift = 0;
      let pietyDrift = 0;
      const coinMult = this.government === 'authoritarian' ? 1.35 : 0.85;
      for (const b of this.buildings) {
        const bp = this.blueprints[b.kind];
        if (bp.coinRate) {
          const gained = Math.max(1, Math.round(bp.coinRate * coinMult));
          this.coins += gained;
          if (this.viewMode === 'world') {
            this.spawnFloatText(b.tx + 0.5, b.ty - 0.1, `+${gained} Koin`, '#ffe38a');
          }
        }
        if (bp.loyaltyBonus) loyaltyDrift += bp.loyaltyBonus * 0.04;
        if (bp.pietyBonus) pietyDrift += bp.pietyBonus * 0.05;
        if (!bp.passiveRate) continue;
        for (const [k, v] of Object.entries(bp.passiveRate)) {
          const rk = k as ResourceKey;
          const amt = +(v ?? 0);
          if (amt <= 0) continue;
          if (rk === 'gold' && this.rng() > amt) continue;
          const gain = (rk === 'gold' ? 1 : Math.round(amt)) + (b.isCombined && rk !== 'gold' ? 1 : 0);
          this.resources[rk] += gain;
          this.market[rk].supply = Math.min(180, this.market[rk].supply + gain * 0.4);
          if (this.viewMode === 'world') {
            this.spawnFloatText(b.tx + 0.5, b.ty - 0.15, `+${gain} ${RESOURCE_LABELS[rk]}`, '#f7e5ad');
          }
        }
      }

      // Tax & regime effects
      const villagers = Math.max(1, this.npcs.filter((n) => !n.isVisitor).length);
      const taxPerCitizen = this.taxLevel === 'high' ? 1.8 : this.taxLevel === 'normal' ? 0.9 : 0.35;
      const taxBonus = Math.round(villagers * taxPerCitizen * (this.government === 'authoritarian' ? 1.4 : 0.9));
      if (taxBonus > 0) this.coins += taxBonus;

      if (this.government === 'authoritarian') {
        if (this.taxLevel === 'high') this.happiness = Math.max(12, this.happiness - 1.2);
        if (this.curfewActive) this.happiness = Math.max(12, this.happiness - 0.5);
        if (this.happiness < 55) this.loyalty = Math.max(10, this.loyalty - 0.8);
      } else {
        this.happiness = Math.min(100, this.happiness + (this.taxLevel === 'low' ? 1.2 : 0.45));
        if (this.taxLevel === 'high') this.happiness = Math.max(18, this.happiness - 0.8);
      }

      // Active dark plague gentle pressure (mitigated by priests)
      if (this.activeEvent?.kind === 'dark_plague') {
        const priests = this.npcs.filter((n) => n.role === 'Pendeta').length;
        if (this.resources.food > 0 && priests < 2) this.resources.food -= 1;
        if (priests < 2) this.happiness = Math.max(15, this.happiness - 0.7);
      }

      if (loyaltyDrift > 0) this.loyalty = Math.min(100, this.loyalty + loyaltyDrift);
      if (pietyDrift > 0) this.piety = Math.min(100, this.piety + pietyDrift);
      // Very gentle drift down if no palace/temple/barracks exists
      if (loyaltyDrift === 0 && this.loyalty > 65) this.loyalty = Math.max(60, this.loyalty - 0.4);
    }

    // Only iterate tiles actively waiting to regrow (fast O(regrowing)!)
    for (const key of this.regrowKeys) {
      const t = this.tiles.get(key);
      if (!t || t.prop !== 'none' || t.buildingId || t.road || t.wall || t.torch || (t.floor && t.floor !== 'none')) {
        this.regrowKeys.delete(key);
        continue;
      }
      if (t.regrowTimer > 0) {
        t.regrowTimer -= dt;
        if (t.regrowTimer <= 0) {
          const base = generateBaseTile(t.x, t.y, this.seedNum);
          if (base.prop !== 'none' && base.prop !== 'ruin') {
            t.prop = base.prop;
            t.propHp = base.maxPropHp;
            t.maxPropHp = base.maxPropHp;
          }
          this.regrowKeys.delete(key);
        }
      } else {
        this.regrowKeys.delete(key);
      }
    }

    // Periodically evict unmodified distant tiles to keep mobile RAM lean
    this.tilePruneTimer += clamped;
    if (this.tilePruneTimer >= 12) {
      this.tilePruneTimer = 0;
      this.unloadDistantChunks(false);
    }

    // Update low-threat enemies
    this.updateEnemies(dt);

    // Update Royal Court inside Istana Singgasana
    this.updateCourtNpcs(dt);

    // Update NPC AI (remove departed visitors cleanly & clear dangling targetNpcId references)
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const npc = this.npcs[i];
      this.updateNpc(npc, dt);
      if (npc.isVisitor && npc.intent === 'leave_map' && Math.hypot(npc.x, npc.y) > 13.5) {
        const goneId = npc.id;
        this.npcs.splice(i, 1);
        if (this.selectedNpcId === goneId) this.selectedNpcId = null;
        for (const other of this.npcs) {
          if (other.targetNpcId === goneId) {
            other.targetNpcId = null;
            other.intent = 'idle';
          }
        }
      }
    }

    if (this.mode === 'PLAYING') {
      this.saveTimer += clamped;
      if (this.saveTimer >= 25) {
        this.saveTimer = 0;
        this.saveWorld(true);
      }
    }

    this.snapshotTimer += clamped;
    if (this.snapshotTimer >= 0.16) {
      this.snapshotTimer = 0;
      this.emitSnapshot(false);
    }
  }

  private updateEnemies(dt: number) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.bobPhase += dt * 5.2;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 4);
      if (e.squash > 0) e.squash = Math.max(0, e.squash - dt * 3);
      if (e.bubble) {
        e.bubble.ttl -= dt;
        if (e.bubble.ttl <= 0) e.bubble = null;
      }
      e.actionCooldown -= dt;

      if (e.fleeing) {
        const ang = Math.atan2(e.y, e.x);
        e.x += Math.cos(ang) * e.speed * 1.9 * dt;
        e.y += Math.sin(ang) * e.speed * 1.9 * dt;
        if (Math.hypot(e.x, e.y) > (e.isMonster ? 28 : 16)) {
          this.removeEnemyAt(i);
        }
        continue;
      }

      // Grand City Magic Barrier: NO monster or hostile unit can cross inside!
      if (this.cityBarrier) {
        const bdx = e.x - this.cityBarrier.centerX;
        const bdy = e.y - this.cityBarrier.centerY;
        const bdist = Math.hypot(bdx, bdy);
        if (bdist < this.cityBarrier.radius + 0.5) {
          const ang = Math.atan2(bdy || 0.1, bdx || 1);
          e.x = this.cityBarrier.centerX + Math.cos(ang) * (this.cityBarrier.radius + 0.95);
          e.y = this.cityBarrier.centerY + Math.sin(ang) * (this.cityBarrier.radius + 0.95);
          e.targetX = this.cityBarrier.centerX + Math.cos(ang) * (this.cityBarrier.radius + 6.0);
          e.targetY = this.cityBarrier.centerY + Math.sin(ang) * (this.cityBarrier.radius + 6.0);
          if (!e.bubble) {
            e.bubble = { text: 'Perisai sihir menghalangi!', topic: 'mood', ttl: 2.2, maxTtl: 2.2 };
          }
          this.spawnBurst(e.x, e.y, this.cityBarrier.color, 5, 'spark', 2.2);
          continue;
        }
      }

      // Monster attacks nearby outdoor NPCs when aggressive (night/eclipse/raid/close contact)!
      const nightOrDark = this.dayTime < 0.2 || this.dayTime > 0.82 || this.darknessOverlay > 0.25 || this.activeEvent?.kind === 'pest_raid' || this.activeEvent?.isDark;
      const aggroRange = e.kind === 'golem' || e.kind === 'wraith' ? (nightOrDark ? 7.5 : 5.4) : nightOrDark ? 5.8 : 4.2;
      const victim = this.npcs.find(
        (n) => !n.insideBuildingId && !n.isVisitor && !n.isDowned && !n.carriedByNpcId && Math.hypot(n.x - e.x, n.y - e.y) < aggroRange,
      );
      if (victim) {
        const vDist = Math.hypot(victim.x - e.x, victim.y - e.y);
        e.targetX = victim.x;
        e.targetY = victim.y;
        if (vDist > 0.95) {
          e.x += ((victim.x - e.x) / vDist) * e.speed * 1.15 * dt;
          e.y += ((victim.y - e.y) / vDist) * e.speed * 1.15 * dt;
        }
        if (vDist < (e.isBoss ? 1.65 : 1.2) && e.actionCooldown <= 0) {
          const baseDmg = e.damage ?? (e.kind === 'golem' ? 3 : e.kind === 'wraith' ? 3 : e.kind === 'wolf' || e.kind === 'goblin' ? 2 : 1);
          const hasAllyDefense = victim.squadId
            ? this.npcs.some((m) => m.id !== victim.id && !m.isDowned && m.squadId === victim.squadId && Math.hypot(m.x - victim.x, m.y - victim.y) < 4.5)
            : false;
          const hasCommander = victim.squadId
            ? this.npcs.some((m) => !m.isDowned && m.squadId === victim.squadId && m.rareRole?.id === 'komandan_regu')
            : false;
          const dmg = Math.max(1, baseDmg - (hasAllyDefense ? 1 : 0) - (hasCommander ? 1 : 0));
          victim.maxHp = victim.maxHp ?? getRoleMaxHp(victim.role);
          victim.hp = (victim.hp ?? victim.maxHp) - dmg;
          victim.hitFlash = 1;
          victim.squash = 0.45;
          victim.attackedCooldown = 2.5;
          e.squash = 0.35;
          e.actionCooldown = e.isBoss ? 1.85 : 1.65;
          this.spawnBurst(victim.x, victim.y - 0.2, '#d43f3a', e.isBoss ? 12 : 7, 'circle', 2.4);
          this.spawnFloatText(victim.x, victim.y - 0.45, `-${dmg} HP`, '#ff8080');
          if (victim.hp <= 0) {
            this.downNpc(victim, e.name);
          } else {
            const hpRatio = victim.hp / Math.max(1, victim.maxHp);
            const isFighter = victim.role === 'Penjaga' || victim.role === 'Ksatria' || victim.role === 'Petualang';
            const canRetreat = (victim.retreatCooldown ?? 0) <= 0 && !victim.carryingNpcId && victim.intent !== 'rescue_npc' && victim.intent !== 'carry_npc';
            if (canRetreat && ((e.isBoss && hpRatio <= 0.42) || (!e.isBoss && hpRatio <= 0.28))) {
              this.retreatFromBoss(victim, e);
            } else if (isFighter && !victim.carryingNpcId && victim.intent !== 'rescue_npc' && victim.intent !== 'carry_npc' && victim.intent !== 'retreat_boss') {
              victim.intent = 'chase_enemy';
              victim.targetEnemyId = e.id;
              victim.bubble = { text: e.isBoss ? 'Bos kuat! Bertahan!' : 'Bertahan! Monster menyerang!', topic: 'guard', ttl: 2.8, maxTtl: 2.8 };
            } else if (victim.intent !== 'retreat_boss' && victim.intent !== 'carry_npc') {
              const shelter = this.findShelterBuilding(victim);
              if (shelter) {
                this.sendNpcToEnterBuilding(victim, shelter, 8 + this.rng() * 4, 'Lari berlindung dari monster');
              } else {
                const fAng = Math.atan2(victim.y - e.y, victim.x - e.x);
                victim.intent = 'flee_monster';
                victim.targetX = victim.x + Math.cos(fAng) * 5;
                victim.targetY = victim.y + Math.sin(fAng) * 5;
                victim.actionTimer = 3.0;
              }
              victim.bubble = { text: 'Tolong! Monster menyerangku!', topic: 'mood', ttl: 3.2, maxTtl: 3.2 };
            }
          }
        }
        continue;
      }

      // Wilderness monsters normally stay OUTSIDE the village when peaceful!
      if (e.isMonster && !nightOrDark) {
        const distFromCenter = Math.hypot(e.x, e.y);
        let nearestBldgDist = distFromCenter;
        let repelX = e.x;
        let repelY = e.y;
        for (const b of this.buildings) {
          const d = Math.hypot(e.x - (b.tx + 0.5), e.y - (b.ty + 0.5));
          if (d < nearestBldgDist) {
            nearestBldgDist = d;
            repelX = e.x - (b.tx + 0.5);
            repelY = e.y - (b.ty + 0.5);
          }
        }
        if (nearestBldgDist < 10.2 || distFromCenter < 11.2) {
          const ang = Math.atan2(repelY || e.y || 0.1, repelX || e.x || 1);
          e.targetX = e.x + Math.cos(ang) * 7.5;
          e.targetY = e.y + Math.sin(ang) * 7.5;
          e.x += Math.cos(ang) * e.speed * 1.35 * dt;
          e.y += Math.sin(ang) * e.speed * 1.35 * dt;
          if (this.rng() < dt * 0.25 && !e.bubble) {
            e.bubble = { text: 'Grr... menjauh dari desa!', topic: 'mood', ttl: 2.2, maxTtl: 2.2 };
          }
          continue;
        }
      }

      const dx = e.targetX - e.x;
      const dy = e.targetY - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.25) {
        e.x += (dx / dist) * e.speed * dt;
        e.y += (dy / dist) * e.speed * dt;
      } else if (e.actionCooldown <= 0) {
        if (e.isMonster) {
          // Roam peacefully in the outer wilderness ring (14–25 tiles)
          const a = Math.atan2(e.y, e.x) + (this.rng() - 0.5) * 1.7;
          const r = 15 + this.rng() * 10;
          e.targetX = Math.cos(a) * r;
          e.targetY = Math.sin(a) * r;
        } else {
          // Gentle mischievous wander near outskirts (very low threat!)
          const farm = this.buildings.find((b) => b.kind === 'farm');
          if (farm && this.rng() < 0.35 && Math.hypot(e.x - farm.tx, e.y - farm.ty) > 1.8) {
            e.targetX = farm.tx + 0.5;
            e.targetY = farm.ty + 0.8;
          } else {
            const a = this.rng() * Math.PI * 2;
            const r = 3.5 + this.rng() * 5.5;
            e.targetX = Math.cos(a) * r;
            e.targetY = Math.sin(a) * r;
          }
          // Very minor mischief: occasionally nibble 1 food
          if (farm && Math.hypot(e.x - farm.tx, e.y - farm.ty) < 1.3 && this.resources.food > 5) {
            this.resources.food -= 1;
            e.bubble = { text: 'Nom nom... 1 pangan!', topic: 'mood', ttl: 2.8, maxTtl: 2.8 };
            e.fleeing = true;
          }
        }
        e.actionCooldown = 3.2 + this.rng() * 2.8;
      }
    }
  }

  private stepMarketEconomy() {
    const pop = this.npcs.length;
    const keys: ResourceKey[] = ['wood', 'stone', 'food', 'gold'];
    for (const k of keys) {
      const m = this.market[k];
      m.prevPrice = m.price;
      const baseDemand = k === 'food' ? pop * 6 + 18 : k === 'wood' ? pop * 5 + 20 : k === 'stone' ? pop * 4 + 18 : pop * 3 + 12;
      m.demand += (baseDemand - m.demand) * 0.08 + (this.rng() - 0.48) * 3.8;
      if (this.activeEvent?.affectedResource === k && this.activeEvent.demandDelta) {
        m.demand += this.activeEvent.demandDelta * 0.08;
      }
      m.demand = Math.max(8, Math.min(150, m.demand));
      m.supply = Math.max(6, m.supply - (k === 'food' ? 1.1 : 0.45) + (this.rng() - 0.5) * 1.4);
      this.recalcPrice(m);
      m.history.push(m.price);
      if (m.history.length > 26) m.history.shift();
    }
  }

  private getHottestResource(): MarketItem {
    const items = Object.values(this.market);
    return items.reduce((best, cur) => {
      const curRatio = cur.price / Math.max(0.1, cur.basePrice);
      const bestRatio = best.price / Math.max(0.1, best.basePrice);
      return curRatio > bestRatio ? cur : best;
    }, items[0]);
  }

  private updateNpc(npc: NpcEntity, dt: number) {
    if (npc.bubble) {
      npc.bubble.ttl -= dt;
      if (npc.bubble.ttl <= 0) npc.bubble = null;
    }
    if (npc.socialCooldown > 0) npc.socialCooldown -= dt;
    if (npc.buildCooldown && npc.buildCooldown > 0) npc.buildCooldown -= dt;
    if (npc.squash > 0) npc.squash = Math.max(0, npc.squash - dt * 3.2);
    if (npc.hitFlash > 0) npc.hitFlash = Math.max(0, npc.hitFlash - dt * 4);
    if (npc.magicTimer && npc.magicTimer > 0) {
      npc.magicTimer = Math.max(0, npc.magicTimer - dt);
    }
    if (npc.talkTimer && npc.talkTimer > 0) {
      npc.talkTimer = Math.max(0, npc.talkTimer - dt);
    }
    if (npc.buffTimer && npc.buffTimer > 0) {
      npc.buffTimer = Math.max(0, npc.buffTimer - dt);
    }
    if (npc.saluteTimer && npc.saluteTimer > 0) {
      npc.saluteTimer = Math.max(0, npc.saluteTimer - dt);
      if (npc.saluteTimer <= 0 && npc.intent === 'salute_line') {
        npc.intent = 'idle';
        npc.eventAction = 'none';
        npc.actionTimer = 0.4;
      }
    }
    if (npc.eventActionTimer && npc.eventActionTimer > 0) {
      npc.eventActionTimer = Math.max(0, npc.eventActionTimer - dt);
      if (npc.eventActionTimer <= 0) {
        npc.eventAction = 'none';
        npc.eventActionTimer = 0;
      } else if (npc.eventAction && npc.eventAction !== 'none' && Math.hypot(npc.targetX - npc.x, npc.targetY - npc.y) < 0.45) {
        // Lively periodic event action VFX right in the Alun-Alun / Castle Floor!
        if (npc.eventAction === 'cheer' && this.rng() < dt * 1.1) {
          const colors = ['#fbbf24', '#ef4444', '#38bdf8', '#4ade80'];
          this.spawnBurst(npc.x, npc.y - 0.35, colors[Math.floor(this.rng() * colors.length)], 3, 'spark', 1.8);
        } else if (npc.eventAction === 'dance' && this.rng() < dt * 0.9) {
          this.spawnBurst(npc.x, npc.y - 0.25, '#f472b6', 2, 'circle', 1.4);
        } else if (npc.eventAction === 'spar' && this.rng() < dt * 1.6) {
          this.spawnBurst(npc.x + npc.facing * 0.3, npc.y - 0.25, '#fef08a', 4, 'spark', 2.4);
          npc.squash = Math.max(npc.squash, 0.22);
        } else if (npc.eventAction === 'present_gift' && this.rng() < dt * 0.85) {
          this.spawnBurst(npc.x + npc.facing * 0.25, npc.y - 0.2, '#facc15', 3, 'spark', 1.6);
        } else if (npc.eventAction === 'pray' && this.rng() < dt * 0.8) {
          this.spawnBurst(npc.x, npc.y - 0.2, '#fef08a', 2, 'circle', 1.2);
        }
      }
    }

    // Visiting merchant countdown
    if (npc.isVisitor && npc.visitTimer !== undefined) {
      npc.visitTimer -= dt;
      if (npc.visitTimer <= 0 && npc.intent !== 'leave_map') {
        npc.intent = 'leave_map';
        npc.intentLabel = 'Berpamitan meninggalkan desa';
        const ang = Math.atan2(npc.y, npc.x);
        npc.targetX = Math.cos(ang) * 15;
        npc.targetY = Math.sin(ang) * 15;
        npc.bubble = { text: 'Terima kasih, aku lanjut berniaga!', topic: 'merchant', ttl: 4.5, maxTtl: 4.5 };
      }
    }

    if (npc.attackedCooldown && npc.attackedCooldown > 0) {
      npc.attackedCooldown = Math.max(0, npc.attackedCooldown - dt);
    }
    if (npc.attackCooldown && npc.attackCooldown > 0) {
      npc.attackCooldown = Math.max(0, npc.attackCooldown - dt);
    }
    if (npc.retreatCooldown && npc.retreatCooldown > 0) {
      npc.retreatCooldown = Math.max(0, npc.retreatCooldown - dt);
    }

    // Downed NPC lies flat on the ground waiting to be carried & rescued!
    if (npc.isDowned) {
      npc.intent = 'downed';
      npc.hp = 0;
      if (npc.carriedByNpcId) {
        const carrier = this.npcs.find((c) => c.id === npc.carriedByNpcId && !c.isDowned);
        if (carrier) {
          npc.x = carrier.x;
          npc.y = carrier.y;
          npc.targetX = carrier.x;
          npc.targetY = carrier.y;
          npc.facing = carrier.facing;
          npc.intentLabel = `Dibopong ${carrier.name.split(' ')[0]}`;
        } else {
          npc.carriedByNpcId = null;
          npc.intentLabel = 'Pingsan (menunggu diselamatkan)';
        }
      } else {
        npc.targetX = npc.x;
        npc.targetY = npc.y;
        npc.intentLabel = npc.downedBy ? `Pingsan (serangan ${npc.downedBy})` : 'Pingsan (menunggu diselamatkan)';
        if (!npc.bubble && this.rng() < dt * 0.25) {
          npc.bubble = { text: 'Tolong... bopong aku!', topic: 'mood', ttl: 3.2, maxTtl: 3.2 };
        }
      }
      return;
    }

    // NPC resting / praying / sheltering INSIDE a building!
    if (npc.insideBuildingId) {
      npc.insideTimer = (npc.insideTimer ?? 0) - dt;
      npc.energy = Math.min(100, npc.energy + dt * 11);
      npc.maxHp = npc.maxHp ?? getRoleMaxHp(npc.role);
      npc.hp = Math.min(npc.maxHp, (npc.hp ?? npc.maxHp) + dt * 1.2);
      if (npc.insideTimer <= 0) {
        const b = this.buildings.find((x) => x.id === npc.insideBuildingId);
        npc.insideBuildingId = null;
        npc.insideTimer = 0;
        if (b) {
          npc.x = b.tx + 0.5 + (this.rng() - 0.5) * 0.4;
          npc.y = b.ty + 1.08;
          npc.targetX = npc.x;
          npc.targetY = npc.y + 0.35;
          npc.bubble = {
            text: `Keluar dari ${b.name}, segar kembali!`,
            topic: 'work',
            ttl: 3.0,
            maxTtl: 3.0,
          };
        }
        npc.intent = 'idle';
        npc.actionTimer = 0.6;
      }
      return;
    }

    // NOTE: NPCs do NOT scatter random roads while walking! Roads are created ONLY by connectTileToMainRoad when building a house.
    const currentTile = this.getTile(Math.floor(npc.x), Math.floor(npc.y));

    // Effective protocol (local override or town-wide)
    const proto = !npc.localProtocol || npc.localProtocol === 'inherit' ? this.npcProtocol : npc.localProtocol;

    const isRescueOrRetreat =
      npc.intent === 'rescue_npc' || npc.intent === 'carry_npc' || npc.intent === 'retreat_boss' || Boolean(npc.carryingNpcId);

    // Rescue & carry state updates
    if (npc.intent === 'rescue_npc') {
      const target = npc.targetNpcId ? this.npcs.find((x) => x.id === npc.targetNpcId && x.isDowned) : null;
      if (!target || (target.carriedByNpcId && target.carriedByNpcId !== npc.id)) {
        npc.targetNpcId = null;
        npc.intent = 'idle';
        npc.actionTimer = 0.5;
      } else {
        npc.targetX = target.x;
        npc.targetY = target.y;
        npc.intentLabel = `Menolong ${target.name.split(' ')[0]}`;
        if (Math.hypot(target.x - npc.x, target.y - npc.y) < 1.05) {
          npc.carryingNpcId = target.id;
          target.carriedByNpcId = npc.id;
          npc.intent = 'carry_npc';
          const shelter = this.findShelterBuilding(npc);
          if (shelter) {
            npc.targetBuildingId = shelter.id;
            npc.targetX = shelter.tx + 0.5;
            npc.targetY = shelter.ty + 1.05;
            npc.intentLabel = `Membopong ${target.name.split(' ')[0]} ke ${shelter.name}`;
          } else {
            npc.targetBuildingId = null;
            npc.targetX = 0;
            npc.targetY = 0;
            npc.intentLabel = `Membopong ${target.name.split(' ')[0]} ke balai`;
          }
          npc.bubble = {
            text: `Kugendong ${target.name.split(' ')[0]}! Bawa ke tempat aman!`,
            topic: 'guard',
            ttl: 3.6,
            maxTtl: 3.6,
          };
          sfx.click();
        }
      }
    } else if (npc.intent === 'carry_npc') {
      const carried = npc.carryingNpcId ? this.npcs.find((x) => x.id === npc.carryingNpcId && x.isDowned) : null;
      if (!carried) {
        npc.carryingNpcId = null;
        npc.targetNpcId = null;
        npc.targetBuildingId = null;
        npc.intent = 'idle';
      } else {
        carried.x = npc.x;
        carried.y = npc.y;
        carried.facing = npc.facing;
        const shelter = npc.targetBuildingId ? this.buildings.find((b) => b.id === npc.targetBuildingId) : this.findShelterBuilding(npc);
        if (shelter) {
          npc.targetBuildingId = shelter.id;
          npc.targetX = shelter.tx + 0.5;
          npc.targetY = shelter.ty + 1.05;
          npc.intentLabel = `Membopong ${carried.name.split(' ')[0]} ke ${shelter.name}`;
        }
        if (Math.hypot(npc.targetX - npc.x, npc.targetY - npc.y) < 1.15) {
          this.reviveDownedNpc(npc, carried);
          return;
        }
      }
    } else if (npc.intent === 'retreat_boss') {
      const shelter = npc.targetBuildingId ? this.buildings.find((b) => b.id === npc.targetBuildingId) : this.findShelterBuilding(npc);
      if (shelter) {
        npc.targetBuildingId = shelter.id;
        npc.targetX = shelter.tx + 0.5;
        npc.targetY = shelter.ty + 1.05;
      }
      if (Math.hypot(npc.targetX - npc.x, npc.targetY - npc.y) < 1.1) {
        if (shelter) {
          npc.insideBuildingId = shelter.id;
          npc.insideTimer = 9 + this.rng() * 4;
          npc.targetBuildingId = null;
          npc.intent = 'shelter_indoor';
          npc.intentLabel = `Pulih di dalam ${shelter.name}`;
          npc.bubble = { text: 'Fuh... istirahat dulu memulihkan luka.', topic: 'mood', ttl: 3.2, maxTtl: 3.2 };
          return;
        }
        npc.intent = 'rest';
        npc.intentLabel = 'Pulih dari pertarungan';
        npc.actionTimer = 3.5;
      }
    }

    // Squad focus-fire & Priest gentle heal aura
    if (npc.squadId && !npc.isVisitor && proto !== 'idle' && !isRescueOrRetreat) {
      if (npc.role === 'Pendeta' && this.rng() < dt * 0.45) {
        const hurt = this.npcs.find(
          (m) => m.squadId === npc.squadId && !m.insideBuildingId && !m.isDowned && (m.hp ?? 10) < (m.maxHp ?? 10) && Math.hypot(m.x - npc.x, m.y - npc.y) < 5.5,
        );
        if (hurt) {
          hurt.hp = Math.min(hurt.maxHp ?? getRoleMaxHp(hurt.role), (hurt.hp ?? 10) + 2);
          this.spawnBurst(hurt.x, hurt.y - 0.15, '#86efac', 5, 'circle', 1.6);
          this.spawnFloatText(hurt.x, hurt.y - 0.5, '+2 HP (Doa Regu)', '#86efac');
        }
      }
      if (npc.intent !== 'chase_enemy') {
        const allyChasing = this.npcs.find(
          (m) => m.id !== npc.id && !m.isDowned && m.squadId === npc.squadId && m.intent === 'chase_enemy' && m.targetEnemyId,
        );
        if (allyChasing?.targetEnemyId) {
          const e = this.enemies.find((x) => x.id === allyChasing.targetEnemyId && !x.fleeing);
          if (e && (npc.hp ?? npc.maxHp ?? 10) > (npc.maxHp ?? 10) * 0.45) {
            npc.intent = 'chase_enemy';
            npc.targetEnemyId = e.id;
            npc.intentLabel = e.isBoss ? `Regu serbu ${e.name}` : `Regu bantu ${e.name}`;
          }
        }
      }
    }

    // Guards, Knights & Adventurers proactively spot nearby enemies/rebels/monsters!
    if (
      !isRescueOrRetreat &&
      (npc.role === 'Penjaga' || npc.role === 'Ksatria' || npc.role === 'Petualang' || npc.rareRole?.id === 'komandan_regu') &&
      npc.intent !== 'chase_enemy' &&
      this.enemies.length > 0 &&
      proto !== 'idle' &&
      (npc.hp ?? npc.maxHp ?? 10) > (npc.maxHp ?? 10) * 0.45
    ) {
      const range = npc.role === 'Petualang' || npc.rareRole?.id === 'komandan_regu' ? 28 : 13;
      const target =
        npc.role === 'Petualang' || npc.rareRole?.id === 'komandan_regu'
          ? this.enemies.find((e) => e.isBoss && !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < range)
            ?? this.enemies.find((e) => e.isMonster && !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < range)
            ?? this.enemies.find((e) => !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < 14)
          : this.enemies.find((e) => !e.isMonster && !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < range)
            ?? this.enemies.find((e) => e.isBoss && !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < 18)
            ?? this.enemies.find((e) => !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < range);
      if (target) {
        npc.intent = 'chase_enemy';
        npc.targetEnemyId = target.id;
        npc.intentLabel = target.isBoss ? `Menyerbu ${target.name}` : target.isMonster ? `Memburu ${target.name}` : `Menghalau ${target.name}`;
        npc.bubble = {
          text: target.kind === 'rebel'
            ? 'Hentikan kudeta itu!'
            : target.isBoss
              ? `Bos ${target.name} muncul!`
              : target.isMonster
                ? `Monster ${target.name} terdeteksi!`
                : 'Hei, jangan ganggu warga!',
          topic: 'guard',
          ttl: 3.0,
          maxTtl: 3.0,
        };
      }
    }

    if (npc.intent === 'chase_enemy' && npc.targetEnemyId) {
      const enemy = this.enemies.find((e) => e.id === npc.targetEnemyId);
      if (!enemy || enemy.fleeing) {
        npc.targetEnemyId = null;
        npc.intent = 'patrol';
      } else {
        // Smart NPC knows when to surrender & retreat from a boss when HP is low!
        const hpRatio = (npc.hp ?? npc.maxHp ?? 10) / Math.max(1, npc.maxHp ?? getRoleMaxHp(npc.role));
        if ((npc.retreatCooldown ?? 0) <= 0 && ((enemy.isBoss && hpRatio <= 0.4) || (!enemy.isBoss && hpRatio <= 0.25))) {
          this.retreatFromBoss(npc, enemy);
        } else {
        npc.targetX = enemy.x;
        npc.targetY = enemy.y;
        const atkRange = enemy.isBoss ? 1.85 : 1.35;
        if (Math.hypot(enemy.x - npc.x, enemy.y - npc.y) < atkRange) {
          // Real attack cooldown (fixes 60-hits/sec bug!)
          if ((npc.attackCooldown ?? 0) > 0) return;

          const itemBonus = getNpcItemBonuses(npc);
          const nearbyAllies = npc.squadId
            ? this.npcs.filter((m) => m.id !== npc.id && m.squadId === npc.squadId && !m.insideBuildingId && Math.hypot(m.x - npc.x, m.y - npc.y) < 5.5).length
            : 0;
          const hasCommander = npc.squadId
            ? this.npcs.some((m) => m.squadId === npc.squadId && m.rareRole?.id === 'komandan_regu')
            : false;
          const skillAtkBonus = npc.abilities.some((a) => a.id === 'steady_shield') ? 1 : 0;
          const soloBonus = !npc.squadId && npc.combatMode === 'solo' ? 1.25 : 1;
          const squadMult = 1 + nearbyAllies * 0.15 + (hasCommander ? 0.3 : 0);
          const baseDmg = (npc.role === 'Petualang' || npc.role === 'Ksatria' ? 2 : 1) + ((npc.buffTimer ?? 0) > 0 ? 1 : 0) + itemBonus.atk + skillAtkBonus;
          const dmg = Math.max(1, Math.round(baseDmg * soloBonus * squadMult));

          enemy.hp -= dmg;
          enemy.hitFlash = 1;
          enemy.squash = 0.5;
          npc.squash = 0.35;
          npc.attackCooldown = npc.abilities.some((a) => a.id === 'swift_hands') ? 0.8 : 1.05;

          const pat = npc.magicPattern ?? generateMagicPattern(this.rng, npc.abilities[0]?.color ?? '#e07a5f', npc.role);
          npc.magicPattern = pat;
          npc.magicColor = pat.primaryColor;
          npc.magicTimer = 1.6;
          npc.magicLabel = enemy.isBoss ? 'Serbu Bos!' : enemy.isMonster ? 'Buru!' : 'Serang!';
          this.spawnSpellBolt(npc.x, npc.y, enemy.x, enemy.y, pat);
          npc.stats = npc.stats ?? createEmptyNpcStats();
          npc.stats.spellsCast += 1;
          this.spawnBurst(enemy.x, enemy.y, pat.primaryColor, enemy.isBoss ? 10 : 7, 'spark', 2.6);
          this.spawnFloatText(enemy.x, enemy.y - 0.5, `-${dmg}`, npc.squadId ? '#38bdf8' : '#fef08a');

          if (enemy.hp <= 0) {
            if (enemy.isBoss) {
              npc.stats.monstersSlain += 1;
              npc.stats.bossesSlain = (npc.stats.bossesSlain ?? 0) + 1;
              const coinLoot = enemy.coinReward ?? 95;
              this.coins += coinLoot;
              this.resources.gold += 5;
              npc.coins += Math.round(coinLoot * 0.4);
              this.happiness = Math.min(100, this.happiness + 10);
              this.loyalty = Math.min(100, this.loyalty + 8);
              this.spawnBurst(enemy.x, enemy.y, '#fde047', 26, 'spark', 4.4);
              this.spawnFloatText(enemy.x, enemy.y - 0.35, `BOS KALAH! +${coinLoot}c +5 Emas`, '#fde047');
              this.grantNpcItem(npc, 'epik', undefined, `Loot ${enemy.name}`);
              if (this.rng() < 0.65) this.grantNpcSkill(npc, `Menaklukkan ${enemy.name}`);
              if (npc.squadId) {
                for (const ally of this.npcs) {
                  if (ally.id !== npc.id && ally.squadId === npc.squadId && !ally.isDowned) {
                    ally.coins += Math.round(coinLoot * 0.25);
                    if (this.rng() < 0.6) this.grantNpcItem(ally, 'langka', undefined, `Loot Regu ${enemy.name}`);
                  }
                }
              }
              this.addChronicle(
                'hero',
                `${npc.squadName ? `${npc.squadName} (${npc.name.split(' ')[0]})` : npc.name} menaklukkan ${enemy.name}! (+${coinLoot}c, +5 Emas, Item Epik!)`,
              );
              this.showToast(`${enemy.name} kalah! +${coinLoot}c & Item Epik!`);
              npc.bubble = { text: `BOS ${enemy.name} TUMBANG! Dapat relik!`, topic: 'sacred', ttl: 5.0, maxTtl: 5.0 };
              sfx.eventChime(true);
            } else if (enemy.isMonster) {
              npc.stats.monstersSlain += 1;
              const coinLoot = enemy.coinReward ?? (8 + Math.floor(this.rng() * 8));
              this.coins += coinLoot;
              npc.coins += 5;
              const lootRoll = this.rng();
              let extraText = '';
              if (lootRoll < 0.3) { this.resources.gold += 1; extraText = ' · +1 Emas'; }
              else if (lootRoll < 0.6) { this.resources.stone += 3; extraText = ' · +3 Batu'; }
              else { this.resources.food += 3; extraText = ' · +3 Pangan'; }
              if (this.rng() < 0.22) this.grantNpcItem(npc, this.rng() < 0.35 ? 'langka' : 'biasa', undefined, `Buruan ${enemy.name}`);
              else if (this.rng() < 0.14) this.grantNpcSkill(npc, `Buruan ${enemy.name}`);
              this.spawnFloatText(enemy.x, enemy.y - 0.25, `+${coinLoot}c${extraText}`, '#ffd97d');
              this.addChronicle('guard', `${npc.name.split(' ')[0]} mengalahkan ${enemy.name} (+${coinLoot}c${extraText}).`);
              npc.bubble = { text: 'Buruan berhasil!', topic: 'guard', ttl: 3.6, maxTtl: 3.6 };
            } else {
              npc.stats.enemiesRepelled += 1;
              this.coins += 3;
              this.spawnFloatText(enemy.x, enemy.y - 0.2, '+3 Koin keamanan', '#ffe38a');
              this.addChronicle('guard', `Penjaga ${npc.name.split(' ')[0]} menghalau ${enemy.name}.`);
              npc.bubble = { text: 'Aman! Desa kembali tenang.', topic: 'guard', ttl: 3.5, maxTtl: 3.5 };
            }
            this.checkNpcTitlePromotion(npc);
            this.pushMemory(npc, {
              id: `mem_g_${Date.now()}_${Math.floor(Math.random() * 999)}`,
              day: this.day,
              kind: 'patroli',
              summary: enemy.isBoss
                ? `Menaklukkan bos ${enemy.name} dan meraih item epik!`
                : enemy.isMonster
                  ? `Berhasil mengalahkan monster ${enemy.name}.`
                  : `Berhasil menghalau ${enemy.name} dari desa.`,
              sentiment: enemy.isBoss ? 3 : 2,
            });
            const idx = this.enemies.indexOf(enemy);
            if (idx >= 0) this.removeEnemyAt(idx);
          } else if (!enemy.isMonster) {
            enemy.fleeing = true;
            enemy.bubble = { text: 'Ampun penjaga!', topic: 'mood', ttl: 2.5, maxTtl: 2.5 };
          } else {
            enemy.bubble = { text: enemy.isBoss ? 'ROAAR!' : 'Grrr!', topic: 'mood', ttl: 1.6, maxTtl: 1.6 };
          }
          if (!enemy.isMonster || enemy.hp <= 0) {
            npc.targetEnemyId = null;
            npc.intent = 'patrol';
          }
          npc.actionTimer = 0.65;
          return;
        }
        }
      }
    }

    const energyDecay = npc.abilities.some((a) => a.id === 'iron_will') ? 0.55 : 0.9;
    if (npc.intent === 'rest' || npc.intent === 'idle' || npc.intent === 'group_gather') {
      npc.energy = Math.min(100, npc.energy + dt * 7);
    } else if (npc.intent === 'gather' || npc.intent === 'haul_sell') {
      npc.energy = Math.max(5, npc.energy - dt * energyDecay);
    }

    const stormSlow =
      this.activeEvent?.kind === 'storm' && !npc.abilities.some((a) => a.id === 'weatherproof') ? 0.72 : 1;
    const buffBoost = (npc.buffTimer ?? 0) > 0 ? 1.35 : 1;

    // Stop walking completely while actively talking!
    if ((npc.talkTimer ?? 0) > 0 && npc.intent !== 'chase_enemy') {
      return;
    }

    const dx = npc.targetX - npc.x;
    const dy = npc.targetY - npc.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.14) {
      const roadBoost = currentTile.floor && currentTile.floor !== 'none'
        ? 1.38
        : currentTile.road
          ? currentTile.roadType === 'player' ? 1.4
            : currentTile.roadType === 'npc_rich' ? 1.32
              : currentTile.roadType === 'npc_normal' ? 1.2
                : 1.1
          : currentTile.bridge ? 1.28 : 1;
      const actionSpeedMult = npc.intent === 'carry_npc' ? 0.85 : npc.intent === 'retreat_boss' ? 1.24 : npc.intent === 'rescue_npc' ? 1.15 : 1;
      const step = Math.min(dist, npc.speed * stormSlow * buffBoost * roadBoost * actionSpeedMult * dt);
      npc.x += (dx / dist) * step;
      npc.y += (dy / dist) * step;
      npc.facing = dx >= 0 ? 1 : -1;
      npc.walkPhase += dt * (7.5 + npc.speed * 1.5);
      return;
    }

    // Hold ceremonial formation while saluting or casting Grand City Barrier
    if (npc.intent === 'salute_line' && (npc.saluteTimer ?? 0) > 0) return;
    if (npc.intent === 'cast_grand_magic' && this.cityBarrier && this.cityBarrier.casterId === npc.id) {
      npc.magicTimer = Math.max(npc.magicTimer ?? 0, 1.5);
      return;
    }

    // Enter target building when reaching its doorway!
    if (npc.intent === 'enter_building' && npc.targetBuildingId) {
      const b = this.buildings.find((x) => x.id === npc.targetBuildingId);
      if (b) {
        npc.insideBuildingId = b.id;
        npc.targetBuildingId = null;
        npc.intent = 'shelter_indoor';
        npc.intentLabel = `Di dalam ${b.name}`;
        npc.actionTimer = 0.5;
        return;
      }
      npc.targetBuildingId = null;
      npc.intent = 'idle';
    }

    npc.actionTimer -= dt;
    if (npc.actionTimer > 0) return;

    // Quiet idle protocol -> stay calm and occasionally exchange soft remarks
    if (proto === 'idle' && !npc.isVisitor && !isRescueOrRetreat) {
      npc.intent = 'idle';
      npc.intentLabel = 'Diam beristirahat';
      npc.actionTimer = 4.0;
      if (npc.socialCooldown <= 0 && this.rng() < 0.3) {
        npc.bubble = { text: 'Suasana desa cukup tenang hari ini.', topic: 'chat', ttl: 3.4, maxTtl: 3.4 };
        npc.socialCooldown = 16;
      }
      return;
    }

    // Never overwrite active rescue, carry, or retreat states with routine gathering/wandering
    if (isRescueOrRetreat) {
      npc.actionTimer = 0.25;
      return;
    }

    // Gather circle protocol -> linger and chat together!
    if ((proto === 'gather' || npc.intent === 'group_gather') && !npc.isVisitor) {
      const nearPeer = this.npcs.find((o) => o.id !== npc.id && Math.hypot(o.x - npc.x, o.y - npc.y) < 3.5);
      if (nearPeer && npc.socialCooldown <= 0) {
        const dlg = buildSocialDialogue(npc, nearPeer, this.rng, this.activeEvent, this.getHottestResource());
        npc.bubble = { text: dlg.speakerLine, topic: 'chat', ttl: 4.2, maxTtl: 4.2 };
        npc.facing = nearPeer.x >= npc.x ? 1 : -1;
        this.updateRelationship(npc, nearPeer, 4, 'Berkumpul bersama');
        npc.socialCooldown = 9 + this.rng() * 7;
      }
      npc.intent = 'group_gather';
      npc.intentLabel = 'Berkumpul mengobrol';
      npc.actionTimer = 3.5;
      return;
    }

    // Station jobs: Merajut, Merakit, Memasak, Berdagang
    if (npc.intent === 'work_station') {
      const job = npc.assignedJob ?? 'auto';
      npc.squash = 0.28;
      const primaryAb = npc.abilities[0];
      if (primaryAb) {
        npc.magicColor = primaryAb.color;
        npc.magicTimer = 3.6;
        npc.magicLabel = primaryAb.name;
      }
      if (job === 'weaver') {
        const gain = 5 + (npc.abilities.some((a) => a.id === 'swift_hands') ? 2 : 0);
        this.coins += gain;
        this.happiness = Math.min(100, this.happiness + 0.5);
        npc.coins += 2;
        npc.recentThought = 'Hasil rajutan kain laku dijual di pasar.';
        npc.bubble = { text: `Rajutan selesai! (+${gain} koin)`, topic: 'trade', ttl: 3.4, maxTtl: 3.4 };
        this.spawnFloatText(npc.x, npc.y - 0.3, `+${gain} Koin (Merajut)`, '#f2d98a');
        this.spawnBurst(npc.x, npc.y - 0.1, '#d9b58a', 5, 'circle', 1.4);
      } else if (job === 'crafter') {
        const bonusWood = this.rng() < 0.5 ? 1 : 0;
        const gain = 4;
        this.coins += gain;
        if (bonusWood) this.resources.wood += 1;
        else this.resources.stone += 1;
        npc.coins += 2;
        npc.recentThought = 'Merakit perkakas kayu & batu untuk warga.';
        npc.bubble = { text: `Rakit selesai! (+${gain} koin)`, topic: 'work', ttl: 3.4, maxTtl: 3.4 };
        this.spawnFloatText(npc.x, npc.y - 0.3, `+${gain} Koin · +1 Bahan`, '#e6d8b8');
      } else if (job === 'cook') {
        const foodGain = 2 + (npc.abilities.some((a) => a.id === 'green_thumb') ? 1 : 0);
        this.resources.food += foodGain;
        this.happiness = Math.min(100, this.happiness + 1);
        npc.recentThought = 'Masakan hangat bikin warga makin semangat!';
        npc.bubble = { text: `Hidangan siap! (+${foodGain} pangan)`, topic: 'work', ttl: 3.4, maxTtl: 3.4 };
        this.spawnFloatText(npc.x, npc.y - 0.3, `+${foodGain} Pangan (Masak)`, '#b8ed8c');
      } else if (job === 'trader') {
        const bonus = npc.abilities.some((a) => a.id === 'merchant_tongue') ? 2 : 0;
        const gain = 5 + bonus;
        this.coins += gain;
        npc.coins += 3;
        const hot = this.getHottestResource();
        hot.demand = Math.min(140, hot.demand + 1.5);
        this.recalcPrice(hot);
        npc.recentThought = `Menjajakan ${hot.name} di pasar desa.`;
        npc.bubble = { text: `Niaga lancar! (+${gain} koin)`, topic: 'trade', ttl: 3.4, maxTtl: 3.4 };
        this.spawnFloatText(npc.x, npc.y - 0.3, `+${gain} Koin (Dagang)`, '#ffe38a');
      }
      npc.actionTimer = 5.4 + this.rng() * 1.8;
      return;
    }

    // NPC building wealth-tiered autonomous house (poor / normal / rich)!
    if (npc.intent === 'build_wild' && npc.targetTile) {
      const tile = this.getTile(npc.targetTile.x, npc.targetTile.y);
      if (!tile.buildingId && !tile.wall && tile.biome !== 'water' && tile.biome !== 'deep_water') {
        const tier = getWealthTier(npc.coins);
        const buildCost = tier === 'rich' ? 32 : tier === 'normal' ? 16 : 4;
        npc.coins = Math.max(0, npc.coins - buildCost);
        const houseKind: BuildingKind =
          tier === 'rich' ? 'npc_house_rich' : tier === 'normal' ? 'npc_house_normal' : 'npc_house_poor';
        const bp = this.blueprints[houseKind];
        const id = this.genId(`b_npc_${tier}`);
        tile.prop = 'none';
        tile.road = false;
        tile.roadType = 'none';
        tile.torch = false;
        const tk = this.tileKey(tile.x, tile.y);
        this.torchKeys.delete(tk);
        this.regrowKeys.delete(tk);
        tile.buildingId = id;
        this.markModified(tile);
        this.buildings.push({
          id,
          kind: houseKind,
          name: bp.name,
          tx: tile.x,
          ty: tile.y,
          level: 1,
          rotation: (Math.floor(this.rng() * 4) as 0 | 1 | 2 | 3),
          builtBy: 'npc',
          wealthTier: tier,
          roofColor: bp.roofColor,
          trimColor: bp.trimColor,
          bannerColor: bp.bannerColor,
          bonusStat: bp.bonusStat,
          bonusLabel: bp.bonusLabel,
          popScale: 0.3,
          prodTimer: 0,
          builtDay: this.day,
        });
        npc.bubble = {
          text:
            tier === 'rich' ? 'Rumah mewahku akhirnya jadi!'
              : tier === 'normal' ? 'Senang bisa bangun rumah yang nyaman!'
                : 'Lumayan, akhirnya punya gubuk sendiri!',
          topic: 'work',
          ttl: 4.5,
          maxTtl: 4.5,
        };
        this.pushMemory(npc, {
          id: `mem_b_${Date.now()}`,
          day: this.day,
          kind: 'bangun',
          summary: `Mendirikan ${bp.baseName} (${tier === 'rich' ? 'kaya' : tier === 'normal' ? 'normal' : 'miskin'}).`,
          sentiment: 1,
        });
        // Automatically connect the new NPC house to the player's main road via BFS!
        const roadTier: RoadType =
          tier === 'rich' ? 'npc_rich' : tier === 'normal' ? 'npc_normal' : 'npc_poor';
        const roadTilesLaid = this.connectTileToMainRoad(tile.x, tile.y, roadTier);
        npc.stats = npc.stats ?? createEmptyNpcStats();
        npc.stats.buildingsBuilt += 1;
        this.checkNpcTitlePromotion(npc);
        this.spawnBurst(tile.x + 0.5, tile.y + 0.4, bp.roofColor, 10);
        this.addChronicle(
          'npc',
          `${npc.name.split(' ')[0]} mendirikan ${bp.baseName} di (${tile.x}, ${tile.y})${roadTilesLaid > 0 ? ` beserta ${roadTilesLaid} jalan penghubung.` : '.'}`,
        );
      }
      npc.buildCooldown = 52 + this.rng() * 28;
      npc.intent = 'idle';
      npc.actionTimer = 1.6;
      return;
    }

    // Visiting merchant lingering at market
    if (npc.intent === 'visit_market' && npc.isVisitor) {
      const peer = this.npcs.find((o) => o.id !== npc.id && !o.isVisitor && Math.hypot(o.x - npc.x, o.y - npc.y) < 3.6);
      if (peer && npc.socialCooldown <= 0) {
        const dlg = buildSocialDialogue(npc, peer, this.rng, this.activeEvent, this.getHottestResource());
        npc.bubble = { text: dlg.speakerLine, topic: 'merchant', ttl: 4.8, maxTtl: 4.8 };
        peer.bubble = { text: dlg.listenerLine, topic: 'trade', ttl: 4.8, maxTtl: 4.8 };
        this.coins += 6;
        this.spawnFloatText(npc.x, npc.y - 0.3, '+6 Koin niaga tamu', '#ffe38a');
        this.pushMemory(peer, {
          id: `mem_m_${Date.now()}_${Math.floor(Math.random() * 999)}`,
          day: this.day,
          kind: 'dagang',
          subjectId: npc.id,
          subjectName: npc.name,
          summary: dlg.summary,
          sentiment: 2,
        });
        npc.socialCooldown = 11;
      }
      npc.intentLabel = 'Berdagang di Pasar';
      npc.actionTimer = 2.6;
      return;
    }

    if (npc.intent === 'fish') {
      if (npc.fishingWaterTile) {
        npc.facing = npc.fishingWaterTile.x + 0.5 >= npc.x ? 1 : -1;
        this.performFishingCatch(npc, npc.fishingWaterTile);
        return;
      }
      npc.intent = 'idle';
      npc.actionTimer = 0.6;
      return;
    }

    if (npc.intent === 'gather' && npc.targetTile) {
      const tile = this.getTile(npc.targetTile.x, npc.targetTile.y);
      if (tile.prop !== 'none') {
        const res = this.propToResource(tile.prop);
        const speedBonus = npc.abilities.some((a) => a.id === 'swift_hands') ? 1.35 : 1;
        let amount = 1 + (this.rng() < 0.35 * speedBonus ? 1 : 0);
        if (res === 'food' && npc.abilities.some((a) => a.id === 'green_thumb')) amount += 1;
        if (npc.rareRole?.id === 'pandai_bintang') amount *= 2;
        if (npc.rareRole?.id === 'alkemis_fajar' && this.rng() < 0.28) {
          this.resources.gold += 1;
          npc.bag.gold += 1;
          this.spawnFloatText(npc.x, npc.y - 0.5, 'Alkimia: +1 Emas!', '#fb7185');
        }

        // Royal Command 50/50 split: 50% goes directly to Kingdom, 50% goes to NPC's own bag!
        const bagCap = npc.bagCap ?? npc.rareRole?.bagCap ?? 4;
        if (npc.orderedByKing) {
          let kingShare = Math.floor(amount / 2);
          let npcShare = Math.floor(amount / 2);
          if (amount % 2 === 1) {
            if (npc.royalSplitToggle) {
              npcShare += 1;
            } else {
              kingShare += 1;
            }
            npc.royalSplitToggle = !npc.royalSplitToggle;
          }
          if (kingShare > 0) this.resources[res] += kingShare;
          if (npcShare > 0) npc.bag[res] += npcShare;
          this.spawnFloatText(
            npc.x,
            npc.y - 0.42,
            `50/50 ${RESOURCE_LABELS[res]}: +${kingShare} Raja · +${npcShare} NPC`,
            '#ffe58f',
          );
          if (this.rng() < 0.35) {
            npc.bubble = {
              text: `Titah 50/50! +${kingShare} ${RESOURCE_LABELS[res]} ke kas Raja.`,
              topic: 'royal',
              ttl: 3.4,
              maxTtl: 3.4,
            };
          }
        } else {
          // Automatic 30% kingdom share on all autonomous NPC gathering (70% stays with NPC)
          const { kingShare, npcShare } = this.applyAutoTithe(res, amount);
          if (kingShare > 0) this.resources[res] += kingShare;
          if (npcShare > 0) npc.bag[res] += npcShare;
          if (kingShare > 0) {
            this.spawnFloatText(
              npc.x,
              npc.y - 0.42,
              `+${kingShare} ${RESOURCE_LABELS[res]} ke Kerajaan (30%)`,
              '#ffe08a',
            );
          }
        }

        npc.stats = npc.stats ?? createEmptyNpcStats();
        npc.stats.resourcesGathered += amount;
        this.checkNpcTitlePromotion(npc);
        if (tile.prop === 'rock' && npc.abilities.some((a) => a.id === 'golden_eye') && this.rng() < 0.28) {
          if (npc.orderedByKing) {
            this.resources.gold += 1;
            this.spawnFloatText(npc.x, npc.y - 0.6, 'Mata Emas: +1 Emas Raja', '#ffd54f');
          } else {
            const { kingShare, npcShare } = this.applyAutoTithe('gold', 1);
            if (kingShare > 0) {
              this.resources.gold += kingShare;
              this.spawnFloatText(npc.x, npc.y - 0.6, 'Mata Emas: +1 Emas Kerajaan (30%)', '#ffd54f');
            }
            if (npcShare > 0) npc.bag.gold += npcShare;
          }
        }
        npc.squash = 0.32;
        this.spawnBurst(tile.x + 0.5, tile.y + 0.4, res === 'wood' ? '#8a5a32' : res === 'gold' ? '#e8b938' : res === 'food' ? '#6ca842' : '#969da3', 4, 'square', 1.8);
        tile.propHp = Math.max(0, tile.propHp - 1);
        if (tile.propHp <= 0) {
          tile.prop = 'none';
          tile.regrowTimer = 42 + this.rng() * 25;
          this.regrowKeys.add(this.tileKey(tile.x, tile.y));
          this.markModified(tile);
        }
        const totalBag = npc.bag.wood + npc.bag.stone + npc.bag.food + npc.bag.gold;
        if (totalBag >= bagCap) this.sendNpcToSell(npc);
        else npc.actionTimer = npc.rareRole?.id === 'pandai_bintang' ? 0.55 : 0.85;
        return;
      }
    }

    if (npc.intent === 'haul_sell') {
      const marketBonus = this.buildings.some((b) => b.kind === 'market') ? 1.08 : 1;
      const tongueBonus = npc.abilities.some((a) => a.id === 'merchant_tongue') ? 1.22 : 1;
      const taxRate = this.getNpcTaxRate();
      let earned = 0;
      let soldDesc = '';
      let priceNotice = '';
      for (const k of ['wood', 'stone', 'food', 'gold'] as ResourceKey[]) {
        const qty = npc.bag[k];
        if (qty <= 0) continue;
        const m = this.market[k];
        const prevP = m.price;
        const val = Math.max(1, Math.round(m.price * marketBonus * tongueBonus * qty));
        earned += val;
        // Goods harvested by NPCs go into the DYNAMIC MARKET (NOT gifted free to player stockpile!)
        // Player buys from market while collecting TAX on every NPC trade.
        m.supply = Math.min(200, m.supply + qty * 1.65);
        this.recalcPrice(m);
        if (m.price < prevP - 0.05) {
          priceNotice = ` Harga ${m.name} turun jadi ${m.price.toFixed(1)}c!`;
        }
        soldDesc = `${qty} ${m.name}`;
        npc.bag[k] = 0;
      }
      if (earned > 0) {
        const tax = Math.max(1, Math.round(earned * taxRate));
        this.coins += tax;
        this.totalTaxCollected += tax;
        npc.coins += Math.max(1, earned - tax);
        npc.tradesCount += 1;
        npc.stats = npc.stats ?? createEmptyNpcStats();
        npc.stats.tradesDone += 1;
        this.checkNpcTitlePromotion(npc);
        npc.happiness = Math.min(100, npc.happiness + 4);
        npc.bubble = {
          text: `Jual ${soldDesc} (${earned}c, pajak ${tax}c).${priceNotice}`,
          topic: 'trade',
          ttl: 4.4,
          maxTtl: 4.4,
        };
        npc.recentThought = `Menjual ${soldDesc} ke pasar dinamis & membayar pajak ${tax} koin.${priceNotice}`;
        this.spawnFloatText(npc.x, npc.y - 0.3, `+${tax}c Pajak (${Math.round(taxRate * 100)}%)`, '#ffe38a');

        const peer = this.npcs.find((other) => other.id !== npc.id && !other.insideBuildingId && Math.hypot(other.x - npc.x, other.y - npc.y) < 3.5);
        if (peer) {
          this.pushMemory(npc, {
            id: `mem_tr_${Date.now()}_${Math.floor(Math.random() * 999)}`,
            day: this.day,
            kind: 'dagang',
            subjectId: peer.id,
            subjectName: peer.name,
            summary: `Menjual ${soldDesc} ke pasar (${earned}c, pajak ${tax}c).${priceNotice}`,
            sentiment: 1,
          });
          this.updateRelationship(npc, peer, 5, 'Dagang pasar');
        }
      }
      npc.intent = 'idle';
      npc.actionTimer = 1.2;
      return;
    }

    if (npc.intent === 'socialize' && npc.targetNpcId) {
      const other = this.npcs.find((o) => o.id === npc.targetNpcId);
      if (other && Math.hypot(other.x - npc.x, other.y - npc.y) < 2.2) {
        const dlg = buildSocialDialogue(npc, other, this.rng, this.activeEvent, this.getHottestResource());
        npc.bubble = { text: dlg.speakerLine, topic: dlg.topic === 'perselisihan' ? 'mood' : 'chat', ttl: 4.8, maxTtl: 4.8 };
        other.bubble = { text: dlg.listenerLine, topic: 'chat', ttl: 4.8, maxTtl: 4.8 };
        npc.facing = other.x >= npc.x ? 1 : -1;
        other.facing = npc.x >= other.x ? 1 : -1;
        npc.talkTimer = 3.4;
        other.talkTimer = 3.4;
        npc.stats = npc.stats ?? createEmptyNpcStats();
        other.stats = other.stats ?? createEmptyNpcStats();
        npc.stats.socialChats += 1;
        other.stats.socialChats += 1;
        this.checkNpcTitlePromotion(npc);
        this.checkNpcTitlePromotion(other);
        npc.squash = 0.25;
        other.squash = 0.25;
        const aAb = npc.abilities[0];
        const bAb = other.abilities[0];
        if (aAb) { npc.magicColor = aAb.color; npc.magicTimer = 3.8; npc.magicLabel = aAb.name; }
        if (bAb) { other.magicColor = bAb.color; other.magicTimer = 3.8; other.magicLabel = bAb.name; }

        const storyBonus = npc.abilities.some((a) => a.id === 'storyteller') || other.abilities.some((a) => a.id === 'storyteller') ? 6 : 0;
        const moodDelta = dlg.sentiment * 4 + storyBonus;
        npc.happiness = Math.max(20, Math.min(100, npc.happiness + moodDelta));
        other.happiness = Math.max(20, Math.min(100, other.happiness + moodDelta));

        this.pushMemory(npc, {
          id: `mem_s_${Date.now()}_${Math.floor(Math.random() * 999)}`,
          day: this.day,
          kind: dlg.topic,
          subjectId: other.id,
          subjectName: other.name,
          summary: dlg.summary,
          sentiment: dlg.sentiment,
        });
        this.pushMemory(other, {
          id: `mem_o_${Date.now()}_${Math.floor(Math.random() * 999)}`,
          day: this.day,
          kind: dlg.topic,
          subjectId: npc.id,
          subjectName: npc.name,
          summary: dlg.summary,
          sentiment: dlg.sentiment,
        });
        this.updateRelationship(npc, other, dlg.sentiment * 10 + storyBonus, dlg.topic);
        this.updateRelationship(other, npc, dlg.sentiment * 10 + storyBonus, dlg.topic);
        npc.recentThought = dlg.summary;
        other.recentThought = dlg.summary;
        npc.socialCooldown = 14 + this.rng() * 10;
        other.socialCooldown = 12 + this.rng() * 8;
        if (this.mode === 'PLAYING' && this.rng() < 0.35) {
          this.addChronicle('social', `${npc.name.split(' ')[0]} & ${other.name.split(' ')[0]}: ${dlg.summary}`);
        }
      }
      npc.intent = 'idle';
      npc.targetNpcId = null;
      npc.actionTimer = 2.6;
      return;
    }

    if (npc.intent === 'player_order' && npc.targetTile) {
      const tile = this.getTile(npc.targetTile.x, npc.targetTile.y);
      if (tile.prop !== 'none') {
        npc.intent = 'gather';
        npc.orderedByKing = true;
        npc.intentLabel = 'Panen titah (50% Raja / 50% NPC)';
        npc.actionTimer = 0.4;
        return;
      }
      npc.intent = 'idle';
      npc.actionTimer = 1.0;
      return;
    }

    this.chooseNextIntent(npc);
  }

  private findNearestFishingSpot(
    cx: number,
    cy: number,
    radius = 22,
  ): { shoreX: number; shoreY: number; waterX: number; waterY: number } | null {
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    let best: { shoreX: number; shoreY: number; waterX: number; waterY: number } | null = null;
    let bestDist = Infinity;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = ix + dx;
        const ty = iy + dy;
        const tile = this.getTile(tx, ty);
        if (tile.biome === 'water' || tile.biome === 'deep_water' || tile.wall) continue;
        if (tile.buildingId) {
          const b = this.buildings.find((x) => x.id === tile.buildingId);
          if (!b || b.kind !== 'dock') continue;
        }
        for (const [ox, oy] of dirs) {
          const nb = this.getTile(tx + ox, ty + oy);
          if (nb.biome === 'water' || nb.biome === 'deep_water') {
            const d = dx * dx + dy * dy;
            if (d < bestDist) {
              bestDist = d;
              best = { shoreX: tx, shoreY: ty, waterX: tx + ox, waterY: ty + oy };
            }
            break;
          }
        }
      }
    }
    return best;
  }

  private applyAutoTithe(res: ResourceKey, amount: number): { kingShare: number; npcShare: number } {
    if (amount <= 0) return { kingShare: 0, npcShare: 0 };
    const raw = amount * 0.3 + this.autoTithePool[res];
    const kingShare = Math.min(amount, Math.floor(raw + 1e-9));
    this.autoTithePool[res] = Math.max(0, raw - kingShare);
    return { kingShare, npcShare: amount - kingShare };
  }

  private performFishingCatch(npc: NpcEntity, waterTile: { x: number; y: number }) {
    const isMasterAngler = npc.rareRole?.id === 'raja_kail';
    const nearDock = this.buildings.some(
      (b) => b.kind === 'dock' && Math.hypot(b.tx - npc.x, b.ty - npc.y) < 3.5,
    );
    const bigCatchChance = (isMasterAngler ? 0.52 : 0.28) + (nearDock ? 0.12 : 0) + (this.activeEvent?.kind === 'fish_migration' ? 0.22 : 0);
    const roll = this.rng();
    npc.stats = npc.stats ?? createEmptyNpcStats();
    npc.stats.fishCaught = (npc.stats.fishCaught ?? 0) + 1;

    this.spawnBurst(waterTile.x + 0.5, waterTile.y + 0.5, '#7dd3fc', 7, 'circle', 2.0);

    if (roll < bigCatchChance) {
      const foodQty = 3;
      const coinGain = 4 + Math.floor(this.rng() * 5);
      if (npc.orderedByKing) {
        this.resources.food += 2;
        npc.bag.food += 1;
        this.coins += Math.floor(coinGain / 2);
        npc.coins += Math.ceil(coinGain / 2);
        this.spawnFloatText(npc.x, npc.y - 0.45, `Ikan Besar! 50/50 (+${coinGain}c)`, '#7dd3fc');
      } else {
        const { kingShare, npcShare } = this.applyAutoTithe('food', foodQty);
        if (kingShare > 0) this.resources.food += kingShare;
        if (npcShare > 0) npc.bag.food += npcShare;
        const kingCoins = Math.round(coinGain * 0.3);
        this.coins += kingCoins;
        npc.coins += coinGain - kingCoins;
        this.spawnFloatText(
          npc.x,
          npc.y - 0.45,
          kingShare > 0 ? `Ikan Besar! +${kingShare} Pangan & +${kingCoins}c Kerajaan (30%)` : `Ikan Besar! +${foodQty} Pangan · +${coinGain}c`,
          '#7dd3fc',
        );
      }
      npc.bubble = { text: 'Dapat ikan segar berukuran besar!', topic: 'work', ttl: 3.4, maxTtl: 3.4 };
      sfx.coin();
    } else {
      const foodQty = 2;
      if (npc.orderedByKing) {
        this.resources.food += 1;
        npc.bag.food += 1;
        this.spawnFloatText(npc.x, npc.y - 0.4, 'Pancing 50/50: +1 Raja · +1 NPC', '#bae6fd');
      } else {
        const { kingShare, npcShare } = this.applyAutoTithe('food', foodQty);
        if (kingShare > 0) this.resources.food += kingShare;
        if (npcShare > 0) npc.bag.food += npcShare;
        this.spawnFloatText(
          npc.x,
          npc.y - 0.4,
          kingShare > 0 ? `Ikan 30%: +${kingShare} Kerajaan · +${npcShare} NPC` : `+${foodQty} Ikan`,
          '#bae6fd',
        );
      }
      if (this.rng() < 0.35) {
        npc.bubble = { text: 'Strike! Dapat ikan segar.', topic: 'work', ttl: 3.0, maxTtl: 3.0 };
      }
    }

    const bagCap = npc.bagCap ?? npc.rareRole?.bagCap ?? 4;
    const bagTotal = npc.bag.wood + npc.bag.stone + npc.bag.food + npc.bag.gold;
    if (bagTotal >= bagCap) {
      this.sendNpcToSell(npc);
      return;
    }
    npc.actionTimer = isMasterAngler ? 2.0 : 3.1;
  }

  private propToResource(prop: TileData['prop']): ResourceKey {
    if (prop === 'tree_oak' || prop === 'tree_pine' || prop === 'tree_palm' || prop === 'tree_swamp' || prop === 'cactus') return 'wood';
    if (prop === 'ore_gold' || prop === 'ruin') return 'gold';
    if (prop === 'rock') return 'stone';
    return 'food';
  }

  private sendNpcToSell(npc: NpcEntity) {
    const marketB = this.buildings.find((b) => b.kind === 'market') ?? this.buildings.find((b) => b.kind === 'hall');
    npc.intent = 'haul_sell';
    npc.intentLabel = marketB ? `Menjual ke ${marketB.name}` : 'Menuju pasar';
    npc.targetX = (marketB ? marketB.tx : 0) + 0.5 + (this.rng() - 0.5) * 0.9;
    npc.targetY = (marketB ? marketB.ty + 1.05 : 1.0) + (this.rng() - 0.5) * 0.35;
    npc.targetTile = null;
    npc.actionTimer = 0.5;
  }

  private findSpotForWildShack(): { x: number; y: number } | null {
    for (let attempt = 0; attempt < 20; attempt++) {
      const angle = this.rng() * Math.PI * 2;
      const dist = 3.5 + this.rng() * 5.0;
      const tx = Math.round(Math.cos(angle) * dist);
      const ty = Math.round(Math.sin(angle) * dist);
      const t = this.getTile(tx, ty);
      if (t.buildingId || t.wall || t.road || (t.floor && t.floor !== 'none') || t.biome === 'water' || t.biome === 'deep_water' || t.biome === 'mountain') continue;
      return { x: tx, y: ty };
    }
    return null;
  }

  private chooseNextIntent(npc: NpcEntity) {
    // Respect player-assigned job FIRST!
    const job = npc.assignedJob ?? 'auto';
    if (job === 'guard' || (job === 'auto' && npc.role === 'Penjaga')) {
      const a = this.rng() * Math.PI * 2;
      const r = 3.2 + this.rng() * 4.5;
      npc.intent = 'patrol';
      npc.intentLabel = 'Berpatroli desa';
      npc.targetX = Math.cos(a) * r;
      npc.targetY = Math.sin(a) * r;
      npc.actionTimer = 2.0 + this.rng() * 2;
      return;
    }

    if (job === 'weaver' || job === 'crafter' || job === 'cook' || job === 'trader') {
      const station =
        job === 'trader'
          ? this.buildings.find((b) => b.kind === 'market') ?? this.buildings.find((b) => b.kind === 'hall')
          : job === 'crafter'
            ? this.buildings.find((b) => b.kind === 'smithy') ?? this.buildings.find((b) => b.kind === 'hall')
            : this.buildings.find((b) => b.kind === 'house') ?? this.buildings.find((b) => b.kind === 'hall');
      npc.intent = 'work_station';
      npc.intentLabel = `Bekerja: ${NPC_JOB_LABELS[job]}`;
      npc.targetX = (station ? station.tx : 0) + 0.5 + (this.rng() - 0.5) * 1.1;
      npc.targetY = (station ? station.ty + 1.05 : 1.0) + (this.rng() - 0.5) * 0.4;
      npc.actionTimer = 4.2;
      return;
    }

    if (job === 'fisher') {
      const spot = this.findNearestFishingSpot(npc.x, npc.y, npc.rareRole?.wanderRadius ?? 28);
      if (spot) {
        npc.intent = 'fish';
        npc.targetX = spot.shoreX + 0.5;
        npc.targetY = spot.shoreY + 0.58;
        npc.fishingWaterTile = { x: spot.waterX, y: spot.waterY };
        npc.intentLabel = npc.orderedByKing ? 'Memancing (Titah 50/50)' : 'Memancing di tepi air';
        npc.actionTimer = 1.2;
        return;
      }
    }

    if (job === 'lumberjack' || job === 'miner' || job === 'farmer') {
      const targetRes: ResourceKey =
        job === 'lumberjack' ? 'wood' : job === 'farmer' ? 'food' : (this.rng() < 0.42 ? 'gold' : 'stone');
      const node = this.findNearestResourceTile(npc.x, npc.y, targetRes, npc.rareRole?.wanderRadius ?? 14);
      if (node) {
        npc.intent = 'gather';
        npc.targetTile = { x: node.x, y: node.y };
        npc.targetX = node.x + 0.5;
        npc.targetY = node.y + 0.62;
        npc.intentLabel = `${NPC_JOB_LABELS[job]} (${RESOURCE_LABELS[targetRes]})${npc.orderedByKing ? ' · 50/50' : ''}`;
        npc.actionTimer = 0.7;
        return;
      }
    }

    if (npc.energy < 24) {
      const home = this.buildings.find((b) => b.kind === 'house') ?? this.buildings.find((b) => b.kind === 'hall');
      npc.intent = 'rest';
      npc.intentLabel = 'Beristirahat';
      npc.targetX = (home ? home.tx : 0) + (this.rng() - 0.5) * 1.8;
      npc.targetY = (home ? home.ty + 1 : 0.5) + (this.rng() - 0.5) * 1.2;
      npc.actionTimer = 3.5;
      npc.recentThought = 'Perlu istirahat sejenak.';
      return;
    }

    const bagTotal = npc.bag.wood + npc.bag.stone + npc.bag.food + npc.bag.gold;
    const bagCap = npc.bagCap ?? npc.rareRole?.bagCap ?? 4;
    if (bagTotal >= bagCap) {
      this.sendNpcToSell(npc);
      return;
    }

    // Rare role autonomous special powers!
    if (npc.rareRole?.id === 'raja_kail' && this.rng() < 0.65) {
      const spot = this.findNearestFishingSpot(npc.x, npc.y, 28);
      if (spot) {
        npc.intent = 'fish';
        npc.targetX = spot.shoreX + 0.5;
        npc.targetY = spot.shoreY + 0.58;
        npc.fishingWaterTile = { x: spot.waterX, y: spot.waterY };
        npc.intentLabel = 'Memancing (Kaisar Kail Emas)';
        npc.actionTimer = 1.0;
        return;
      }
    }
    if (npc.rareRole?.id === 'pengembara' && this.rng() < 0.42) {
      const a = this.rng() * Math.PI * 2;
      const dist = 16 + this.rng() * 22;
      const tx = Math.max(-42, Math.min(42, Math.round(Math.cos(a) * dist)));
      const ty = Math.max(-42, Math.min(42, Math.round(Math.sin(a) * dist)));
      const t = this.getTile(tx, ty);
      if (t.biome !== 'water' && t.biome !== 'deep_water') {
        npc.intent = 'wander';
        npc.targetX = tx + 0.5;
        npc.targetY = ty + 0.5;
        npc.intentLabel = `Mengembara jauh ke ${BIOME_LABELS[t.biome]}`;
        const coinFind = 10 + Math.floor(this.rng() * 18);
        npc.coins += coinFind;
        npc.bag.gold += this.rng() < 0.4 ? 1 : 0;
        npc.bubble = {
          text: `Berangkat jauh ke ${BIOME_LABELS[t.biome]}! (+${coinFind}c oleh-oleh)`,
          topic: 'event',
          ttl: 4.5,
          maxTtl: 4.5,
        };
        npc.actionTimer = 2.6;
        return;
      }
    }
    if (npc.rareRole?.id === 'pengintai' && this.rng() < 0.35) {
      const a = this.rng() * Math.PI * 2;
      const dist = 12 + this.rng() * 16;
      const tx = Math.max(-34, Math.min(34, Math.round(Math.cos(a) * dist)));
      const ty = Math.max(-34, Math.min(34, Math.round(Math.sin(a) * dist)));
      // Reveal surrounding chunks
      for (let cy = -1; cy <= 1; cy++) {
        for (let cx = -1; cx <= 1; cx++) {
          this.getTile(tx + cx * 8, ty + cy * 8);
        }
      }
      npc.intent = 'wander';
      npc.targetX = tx + 0.5;
      npc.targetY = ty + 0.5;
      npc.intentLabel = 'Mengintai wilayah jauh';
      if (this.rng() < 0.45) {
        const loot = 8 + Math.floor(this.rng() * 12);
        this.coins += loot;
        npc.coins += loot;
        this.spawnFloatText(npc.x, npc.y - 0.45, `Pengintai: +${loot}c harta`, '#38bdf8');
      }
      npc.actionTimer = 2.0;
      return;
    }
    if (npc.rareRole?.id === 'alkemis_fajar' && this.rng() < 0.25) {
      for (const peer of this.npcs) {
        if (Math.hypot(peer.x - npc.x, peer.y - npc.y) < 5) {
          peer.energy = Math.min(100, peer.energy + 18);
          peer.maxHp = peer.maxHp ?? getRoleMaxHp(peer.role);
          peer.hp = Math.min(peer.maxHp, (peer.hp ?? peer.maxHp) + 2);
        }
      }
      this.spawnBurst(npc.x, npc.y - 0.2, '#fb7185', 8, 'spark', 2.2);
    }

    // Occasional autonomous fishing for normal citizens near water!
    if (this.rng() < 0.16) {
      const spot = this.findNearestFishingSpot(npc.x, npc.y, 12);
      if (spot) {
        npc.intent = 'fish';
        npc.targetX = spot.shoreX + 0.5;
        npc.targetY = spot.shoreY + 0.58;
        npc.fishingWaterTile = { x: spot.waterX, y: spot.waterY };
        npc.intentLabel = 'Memancing santai';
        npc.actionTimer = 1.2;
        return;
      }
    }

    // Autonomous NPC wealth-tiered house building!
    const npcHouseCount = this.buildings.filter(
      (b) => b.kind === 'wild_shack' || b.kind.startsWith('npc_house_'),
    ).length;
    const isBuilder = npc.abilities.some((a) => a.id === 'master_builder');
    if (
      npcHouseCount < 8 &&
      (!npc.buildCooldown || npc.buildCooldown <= 0) &&
      this.rng() < (isBuilder ? 0.38 : 0.16)
    ) {
      const spot = this.findSpotForWildShack();
      if (spot) {
        const tier = getWealthTier(npc.coins);
        npc.intent = 'build_wild';
        npc.targetTile = spot;
        npc.targetX = spot.x + 0.5;
        npc.targetY = spot.y + 0.65;
        npc.intentLabel =
          tier === 'rich' ? 'Membangun rumah mewah'
            : tier === 'normal' ? 'Membangun rumah warga'
              : 'Membangun gubuk miskin';
        npc.actionTimer = 1.6;
        return;
      }
    }

    // Social gathering / chat
    if (npc.socialCooldown <= 0 && this.npcs.length > 1 && this.rng() < 0.44) {
      const candidate = this.npcs
        .filter((o) => o.id !== npc.id && o.intent !== 'haul_sell')
        .sort((a, b) => Math.hypot(a.x - npc.x, a.y - npc.y) - Math.hypot(b.x - npc.x, b.y - npc.y))[0];
      if (candidate && Math.hypot(candidate.x - npc.x, candidate.y - npc.y) < 11) {
        npc.intent = 'socialize';
        npc.targetNpcId = candidate.id;
        npc.targetX = candidate.x + (npc.x < candidate.x ? -0.7 : 0.7);
        npc.targetY = candidate.y + 0.1;
        npc.intentLabel = `Menyapa ${candidate.name.split(' ')[0]}`;
        npc.recentThought = `Ingin mengobrol dengan ${candidate.name}.`;
        npc.actionTimer = 0.6;
        return;
      }
    }

    // Spontaneous quick gathering near Market/Hall
    if (this.rng() < 0.12) {
      const hall = this.buildings.find((b) => b.kind === 'market') ?? this.buildings.find((b) => b.kind === 'hall');
      if (hall) {
        npc.intent = 'group_gather';
        npc.targetX = hall.tx + 0.5 + (this.rng() - 0.5) * 2.2;
        npc.targetY = hall.ty + 1.1 + (this.rng() - 0.5) * 1.1;
        npc.intentLabel = 'Berkumpul santai';
        npc.actionTimer = 4.5;
        return;
      }
    }

    // NPC enters homes/inns/bathhouses to rest & heal HP when tired, injured, or late at night!
    const isNightNow = this.dayTime < 0.18 || this.dayTime > 0.85;
    if ((npc.energy < 30 || (npc.hp !== undefined && npc.maxHp !== undefined && npc.hp < npc.maxHp * 0.7) || (isNightNow && this.rng() < 0.25)) && !npc.isVisitor) {
      const shelter = this.findShelterBuilding(npc);
      if (shelter) {
        this.sendNpcToEnterBuilding(npc, shelter, 6 + this.rng() * 5, `Masuk ${shelter.name} (istirahat)`);
        return;
      }
    }

    // Autonomous NPC Market AI: buy food when hungry & holding coins (raises demand & yields kingdom tax!)
    if (npc.energy < 52 && npc.coins >= Math.ceil(this.market.food.price) && this.rng() < 0.32) {
      const fm = this.market.food;
      const buyCost = Math.max(1, Math.round(fm.price));
      if (npc.coins >= buyCost && fm.supply > 6) {
        npc.coins -= buyCost;
        const tax = Math.max(1, Math.round(buyCost * this.getNpcTaxRate()));
        this.coins += tax;
        this.totalTaxCollected += tax;
        fm.supply = Math.max(4, fm.supply - 1.2);
        fm.demand = Math.min(150, fm.demand + 1.4);
        this.recalcPrice(fm);
        npc.energy = Math.min(100, npc.energy + 35);
        npc.happiness = Math.min(100, npc.happiness + 6);
        npc.bubble = {
          text: `Beli pangan ${buyCost}c di pasar (pajak ${tax}c).`,
          topic: 'trade',
          ttl: 3.8,
          maxTtl: 3.8,
        };
      }
    }

    // Autonomous Dynamic Economy AI: pick the most profitable resource relative to basePrice (avoid flooded cheap ones!)
    const keys: ResourceKey[] = ['wood', 'stone', 'food', 'gold'];
    const sortedByProfit = [...keys].sort(
      (a, b) => (this.market[b].price / this.market[b].basePrice) - (this.market[a].price / this.market[a].basePrice),
    );
    const bestRes = sortedByProfit[0];
    const rolePreferred: ResourceKey =
      npc.role === 'Penebang'
        ? 'wood'
        : npc.role === 'Penambang'
          ? (this.rng() < 0.45 ? 'gold' : 'stone')
          : npc.role === 'Petani'
            ? 'food'
            : bestRes;
    const prefRatio = this.market[rolePreferred].price / this.market[rolePreferred].basePrice;
    const wantRes: ResourceKey = prefRatio < 0.72 || this.rng() < 0.58 ? bestRes : rolePreferred;
    const switchedAway = prefRatio < 0.72 && wantRes !== rolePreferred;

    const searchRadius = npc.rareRole?.wanderRadius ?? (npc.abilities.some((a) => a.id === 'curious_mind') ? 14 : 10);
    const found = this.findNearestResourceTile(npc.x, npc.y, wantRes, Math.min(20, searchRadius));
    if (found) {
      npc.intent = 'gather';
      npc.targetTile = { x: found.x, y: found.y };
      npc.targetX = found.x + 0.5;
      npc.targetY = found.y + 0.62;
      npc.intentLabel = `Mencari ${RESOURCE_LABELS[wantRes]}${npc.orderedByKing ? ' · 50/50' : ''}`;
      npc.recentThought = switchedAway
        ? `Harga ${RESOURCE_LABELS[rolePreferred]} turun, beralih ke ${RESOURCE_LABELS[wantRes]}!`
        : `Harga ${RESOURCE_LABELS[wantRes]} (${this.market[wantRes].price.toFixed(1)}c) menguntungkan!`;
      if (switchedAway && !npc.bubble && this.rng() < 0.45) {
        npc.bubble = {
          text: `${RESOURCE_LABELS[rolePreferred]} lagi murah, aku cari ${RESOURCE_LABELS[wantRes]}!`,
          topic: 'trade',
          ttl: 3.8,
          maxTtl: 3.8,
        };
      }
      npc.actionTimer = 0.7;
      return;
    }

    const wanderMax = npc.rareRole?.wanderRadius ?? 14;
    npc.intent = 'wander';
    npc.intentLabel = npc.rareRole?.id === 'pengembara' ? 'Mengembara jauh' : 'Berjalan-jalan';
    const angle = this.rng() * Math.PI * 2;
    const dist = (npc.rareRole?.id === 'pengembara' ? 10 : 2) + this.rng() * (npc.rareRole?.id === 'pengembara' ? 18 : 5.5);
    npc.targetX = Math.max(-wanderMax, Math.min(wanderMax, npc.x + Math.cos(angle) * dist));
    npc.targetY = Math.max(-wanderMax, Math.min(wanderMax, npc.y + Math.sin(angle) * dist));
    npc.actionTimer = 1.6;
  }

  private findNearestResourceTile(cx: number, cy: number, res: ResourceKey, radius: number): TileData | null {
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    let best: TileData | null = null;
    let bestDist = Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const t = this.getTile(ix + dx, iy + dy);
        if (t.prop === 'none' || t.prop === 'flower') continue;
        if (this.propToResource(t.prop) !== res) continue;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          best = t;
        }
      }
    }
    return best;
  }

  private updateCourtNpcs(dt: number) {
    const anchors: Array<{ x: number; y: number; spreadX: number; spreadY: number }> = [
      { x: 0, y: -2.0, spreadX: 0.45, spreadY: 0.15 }, // Putri near throne
      { x: -2.2, y: -0.6, spreadX: 0.9, spreadY: 0.7 }, // Maid
      { x: 2.3, y: -0.5, spreadX: 0.85, spreadY: 0.7 }, // Penyair
      { x: -1.7, y: 1.3, spreadX: 0.35, spreadY: 0.25 }, // Ksatria 1
      { x: 1.7, y: 1.3, spreadX: 0.35, spreadY: 0.25 }, // Ksatria 2
    ];
    this.courtNpcs.forEach((npc, idx) => {
      if (npc.bubble) {
        npc.bubble.ttl -= dt;
        if (npc.bubble.ttl <= 0) npc.bubble = null;
      }
      if (npc.squash > 0) npc.squash = Math.max(0, npc.squash - dt * 3);
      if (npc.socialCooldown > 0) npc.socialCooldown -= dt;
      if (npc.magicTimer && npc.magicTimer > 0) npc.magicTimer = Math.max(0, npc.magicTimer - dt);

      const anchor = anchors[idx] ?? { x: 0, y: 0, spreadX: 1, spreadY: 0.8 };
      const dx = npc.targetX - npc.x;
      const dy = npc.targetY - npc.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.08) {
        const step = Math.min(dist, dt * 1.15);
        npc.x += (dx / dist) * step;
        npc.y += (dy / dist) * step;
        npc.facing = dx >= 0 ? 1 : -1;
        npc.walkPhase += dt * 6;
      } else {
        npc.actionTimer -= dt;
        if (npc.actionTimer <= 0) {
          npc.targetX = anchor.x + (this.rng() - 0.5) * anchor.spreadX * 2;
          npc.targetY = anchor.y + (this.rng() - 0.5) * anchor.spreadY * 2;
          npc.actionTimer = 3.0 + this.rng() * 3.5;
        }
      }

      if (this.viewMode === 'palace' && !npc.bubble && npc.socialCooldown <= 0 && this.rng() < dt * 0.25) {
        const lines: Partial<Record<NpcEntity['role'], string>> = {
          Putri: this.loyalty < 65 ? 'Rakyat mulai gelisah, beri sedekah ya.' : 'Kerajaan tampak makmur hari ini.',
          Maid: 'Semua perabotan berkilau rapi!',
          Penyair: '♫ Takhta Benih, cahayanya abadi...',
          Ksatria: this.enemies.some((e) => e.kind === 'rebel') ? 'Waspada, ada pemberontak di luar!' : 'Istana aman terkendali.',
        };
        const text = lines[npc.role];
        if (text) {
          npc.bubble = {
            text,
            topic: npc.role === 'Ksatria' ? 'guard' : npc.role === 'Penyair' ? 'chat' : 'royal',
            ttl: 4.5,
            maxTtl: 4.5,
          };
          npc.socialCooldown = 12 + this.rng() * 8;
        }
      }
    });
  }

  public getSnapshot(): HudSnapshot {
    const selNpc = this.selectedNpcId
      ? this.npcs.find((n) => n.id === this.selectedNpcId)
        ?? this.courtNpcs.find((n) => n.id === this.selectedNpcId)
        ?? null
      : null;
    const hoverT = this.getTile(this.hoverTile.x, this.hoverTile.y);
    return {
      mode: this.mode,
      viewMode: this.viewMode,
      seed: this.seed,
      day: this.day,
      timeText: this.getTimeText(),
      dayPhase: this.getDayPhase(),
      speedMultiplier: this.speedMultiplier,
      coins: Math.floor(this.coins),
      resources: {
        wood: Math.floor(this.resources.wood),
        stone: Math.floor(this.resources.stone),
        food: Math.floor(this.resources.food),
        gold: Math.floor(this.resources.gold),
      },
      happiness: Math.round(this.happiness),
      loyalty: Math.round(this.loyalty),
      piety: Math.round(this.piety),
      government: this.government,
      taxLevel: this.taxLevel,
      curfewActive: this.curfewActive,
      darknessOverlay: this.darknessOverlay,
      cityBarrier: this.cityBarrier ? { ...this.cityBarrier } : null,
      heroCount: this.npcs.filter((n) => n.titleTier === 'hero' || n.titleTier === 'legend').length,
      rareNpcCount: this.npcs.filter((n) => Boolean(n.rareRole)).length,
      pendingDilemma: this.pendingDilemma,
      population: this.npcs.filter((n) => !n.isVisitor).length,
      housingCap: this.getHousingCap(),
      activeToolMode: this.activeToolMode,
      activeToolId: this.activeToolId,
      activeBuildKind: this.activeBuildKind,
      buildRotation: this.buildRotation,
      npcProtocol: this.npcProtocol,
      enemyCount: this.enemies.filter((e) => !e.isMonster).length,
      monsterCount: this.enemies.filter((e) => e.isMonster && !e.isBoss).length,
      bossCount: this.enemies.filter((e) => e.isBoss && !e.fleeing).length,
      activeBosses: this.enemies
        .filter((e) => e.isBoss && !e.fleeing)
        .map((b) => ({
          id: b.id,
          name: b.name,
          bossTitle: b.bossTitle ?? 'BOS',
          hp: Math.max(0, b.hp),
          maxHp: b.maxHp,
          coinReward: b.coinReward ?? 95,
          color: b.color,
          x: b.x,
          y: b.y,
        })),
      squads: this.getActiveSquads(),
      merchantCount: this.npcs.filter((n) => n.isVisitor).length,
      guardCount: this.npcs.filter((n) => n.role === 'Penjaga' || n.role === 'Ksatria').length,
      adventurerCount: this.npcs.filter((n) => n.role === 'Petualang').length,
      blueprints: this.blueprints,
      tools: [...this.tools],
      market: {
        wood: { ...this.market.wood, history: [...this.market.wood.history] },
        stone: { ...this.market.stone, history: [...this.market.stone.history] },
        food: { ...this.market.food, history: [...this.market.food.history] },
        gold: { ...this.market.gold, history: [...this.market.gold.history] },
      },
      activeEvent: this.activeEvent ? { ...this.activeEvent } : null,
      nextEventIn: Math.max(0, Math.ceil(this.nextEventIn)),
      selectedNpc: selNpc ? { ...selNpc, memories: [...selNpc.memories], relationships: { ...selNpc.relationships }, bag: { ...selNpc.bag } } : null,
      npcDeathCount: this.npcDeathCount,
      downedCount: this.npcs.filter((n) => Boolean(n.isDowned)).length,
      indoorNpcCount: this.npcs.filter((n) => Boolean(n.insideBuildingId)).length,
      npcTaxRate: Math.round(this.getNpcTaxRate() * 100),
      totalTaxCollected: Math.floor(this.totalTaxCollected),
      npcList: this.npcs.map((n) => ({
        id: n.id,
        name: n.name,
        role: n.role,
        intentLabel: n.intentLabel,
        happiness: Math.round(n.happiness),
        coins: Math.floor(n.coins),
        tunicColor: n.tunicColor,
        abilityCount: n.abilities.length,
        isVisitor: n.isVisitor,
        assignedJob: n.assignedJob ?? 'auto',
        wealthTier: getWealthTier(n.coins),
        title: n.title,
        titleTier: n.titleTier ?? 'none',
        titleColor: n.titleColor,
        hasBuff: (n.buffTimer ?? 0) > 0,
        magicPatternLabel: n.magicPattern?.label,
        hp: n.hp ?? getRoleMaxHp(n.role),
        maxHp: n.maxHp ?? getRoleMaxHp(n.role),
        insideBuilding: Boolean(n.insideBuildingId),
        rareRole: n.rareRole ?? null,
        bagCount: n.bag.wood + n.bag.stone + n.bag.food + n.bag.gold,
        bagCap: n.bagCap ?? n.rareRole?.bagCap ?? 4,
        orderedByKing: Boolean(n.orderedByKing),
        itemCount: n.items?.length ?? 0,
        squadId: n.squadId ?? null,
        squadName: n.squadName ?? null,
        squadRole: n.squadRole ?? 'solo',
        combatMode: n.combatMode ?? 'auto',
        isDowned: Boolean(n.isDowned),
        carriedByNpcId: n.carriedByNpcId ?? null,
        carryingNpcId: n.carryingNpcId ?? null,
        isRetreating: n.intent === 'retreat_boss',
      })),
      courtNpcList: this.courtNpcs.map((n) => ({
        id: n.id,
        name: n.name,
        role: n.role,
        recentThought: n.recentThought,
        tunicColor: n.tunicColor,
      })),
      chronicle: this.chronicle.slice(0, 28),
      muted: sfx.isMuted(),
      hasSavedWorld: this.hasSavedWorld(),
      biomeAtCursor: BIOME_LABELS[hoverT.biome],
      coordsAtCursor: { x: this.hoverTile.x, y: this.hoverTile.y },
      exploredChunks: this.exploredChunks.size,
      buildingCount: this.buildings.filter((b) => b.builtBy === 'player').length,
      wildShackCount: this.buildings.filter((b) => b.kind === 'wild_shack' || b.kind.startsWith('npc_house_')).length,
      hasPalace: this.buildings.some((b) => b.kind === 'palace'),
      plazaCenter: { ...this.plazaCenter },
      toast: this.toastText,
    };
  }

  public emitSnapshot(_force: boolean) {
    this.onSnapshot(this.getSnapshot());
  }

  public worldToScreen(wx: number, wy: number, width: number, height: number): { sx: number; sy: number } {
    const scale = TILE_PX * this.zoom;
    return {
      sx: (wx - this.camX) * scale + width / 2,
      sy: (wy - this.camY) * scale + height / 2,
    };
  }

  public screenToWorld(sx: number, sy: number, width: number, height: number): { wx: number; wy: number } {
    const scale = TILE_PX * this.zoom;
    return {
      wx: (sx - width / 2) / scale + this.camX,
      wy: (sy - height / 2) / scale + this.camY,
    };
  }
}
