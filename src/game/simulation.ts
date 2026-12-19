import { sfx } from './audio';
import {
  BIOME_LABELS,
  buildSocialDialogue,
  computeNpcTitle,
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
  getRoleMaxHp,
  getWealthTier,
  relationshipLabel,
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
    this.camY = 0;
    this.zoom = startPlaying ? 1.12 : 1.02;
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

    // Build starter town plaza, Palace, Hall, House, Market, Farm, Tower
    this.placeStarterBuilding('palace', 0, -3, 'player');
    this.placeStarterBuilding('hall', 0, 0, 'player');
    this.placeStarterBuilding('market', 2, 1, 'player');
    this.placeStarterBuilding('house', -2, 1, 'player');
    this.placeStarterBuilding('farm', -2, -2, 'player');
    this.placeStarterBuilding('tower', 2, -2, 'player');

    // Add 1 starter poor NPC house & crooked muddy path so player immediately sees wealth-tier contrast!
    this.placeStarterBuilding('npc_house_poor', -4, 2, 'npc', 'poor');
    const wildPathCoords = [[-3, 2], [-3, 1], [-3, 0]];
    for (const [wx, wy] of wildPathCoords) {
      const wt = this.getTile(wx, wy);
      if (!wt.buildingId && wt.biome !== 'water' && wt.biome !== 'deep_water') {
        wt.prop = 'none';
        wt.road = true;
        wt.roadType = 'npc_poor';
        this.markModified(wt);
      }
    }

    // Clean player cobblestone roads
    for (let rx = -2; rx <= 2; rx++) {
      const t = this.getTile(rx, 0);
      if (!t.buildingId) {
        t.prop = 'none';
        t.road = true;
        t.roadType = 'player';
        this.markModified(t);
      }
    }
    for (let ry = -2; ry <= 2; ry++) {
      const t = this.getTile(0, ry);
      if (!t.buildingId) {
        t.prop = 'none';
        t.road = true;
        t.roadType = 'player';
        this.markModified(t);
      }
    }
    for (const [rx, ry] of [[1, 1], [-1, 1], [2, 0], [-2, 0], [0, 1], [0, -1]]) {
      const t = this.getTile(rx, ry);
      if (!t.buildingId) {
        t.prop = 'none';
        t.road = true;
        t.roadType = 'player';
        this.markModified(t);
      }
    }

    // Spawn 9 distinct procedural starter villagers INCLUDING Penjaga, Petualang & Pendeta!
    const starterRoles: Array<NpcEntity['role']> = [
      'Penebang', 'Penambang', 'Petani', 'Pedagang', 'Pengrajin', 'Penjelajah', 'Penjaga', 'Petualang', 'Pendeta',
    ];
    for (let i = 0; i < starterRoles.length; i++) {
      const angle = (i / starterRoles.length) * Math.PI * 2;
      const nx = Math.cos(angle) * 2.35;
      const ny = Math.sin(angle) * 2.2 + 0.55;
      const npc = createProceduralNpc(this.rng, nx, ny, starterRoles[i], 1);
      if (i === 0) npc.bubble = { text: 'Tanah ini subur untuk kerajaan baru!', topic: 'chat', ttl: 5.5, maxTtl: 5.5 };
      if (i === 3) npc.bubble = { text: 'Pasar siap dibuka hari ini!', topic: 'trade', ttl: 6, maxTtl: 6 };
      if (i === 6) npc.bubble = { text: 'Aku jaga keamanan desa!', topic: 'guard', ttl: 6, maxTtl: 6 };
      if (i === 8) npc.bubble = { text: 'Berkah suci menaungi takhta!', topic: 'sacred', ttl: 6.2, maxTtl: 6.2 };
      this.npcs.push(npc);
    }

    // Create the Royal Court inside Istana Singgasana (Putri, Maid, Penyair, 2 Ksatria)
    this.courtNpcs = createRoyalCourt(this.rng, 1);

    // Add 3 wilderness monsters far outside the village so Adventurers can hunt real beasts!
    this.spawnWildMonsterFar();
    this.spawnWildMonsterFar();
    this.spawnWildMonsterFar();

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
          hp: sanitizeNum(n.hp, getRoleMaxHp(n.role), 1, 40),
          maxHp: sanitizeNum(n.maxHp, getRoleMaxHp(n.role), 6, 40),
          insideBuildingId: null,
          insideTimer: 0,
          attackedCooldown: 0,
          targetNpcId: null,
          targetEnemyId: null,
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
        t.bridge = Boolean(m.bridge);
        t.wall = Boolean(m.wall);
        t.torch = Boolean(m.torch);
        // Reconcile buildingId so deleted buildings never leave invisible blockers
        t.buildingId = m.buildingId && validBuildingIds.has(m.buildingId) ? m.buildingId : null;
        t.regrowTimer = sanitizeNum(m.regrowTimer, 0, 0, 120);
        if (t.torch) this.torchKeys.add(m.key);
        if (t.prop === 'none' && !t.buildingId && !t.road && !t.wall && !t.torch && t.regrowTimer > 0) {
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

      // Ensure wilderness has monsters for Adventurers after loading a save
      this.spawnWildMonsterFar();
      this.spawnWildMonsterFar();
      this.spawnWildMonsterFar();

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
        const monster = this.enemies.find((e) => e.isMonster && !e.fleeing) ?? this.enemies.find((e) => !e.fleeing);
        npc.localProtocol = 'free';
        if (monster) {
          npc.intent = 'chase_enemy';
          npc.targetEnemyId = monster.id;
          npc.targetX = monster.x;
          npc.targetY = monster.y;
          npc.intentLabel = `Memburu ${monster.name}`;
          if (idx < 2) npc.bubble = { text: `Ayo buru ${monster.name}!`, topic: 'guard', ttl: 3.5, maxTtl: 3.5 };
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
        const label = NPC_JOB_LABELS[job];
        if (job === 'weaver' || job === 'crafter' || job === 'cook' || job === 'trader') {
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
        const palace = this.buildings.find((b) => b.kind === 'palace') ?? hall;
        const side = idx % 2 === 0 ? -1 : 1;
        const row = Math.floor(idx / 2);
        npc.localProtocol = 'free';
        npc.intent = 'salute_line';
        npc.targetX = (palace ? palace.tx : 0) + 0.5 + side * (1.25 + (row >= 5 ? 0.95 : 0));
        npc.targetY = (palace ? palace.ty : 0) + 1.5 + (row % 5) * 0.85;
        npc.facing = side === -1 ? 1 : -1;
        npc.saluteTimer = 9.5;
        npc.talkTimer = 0;
        npc.intentLabel = 'Berbaris menyambut Raja';
        if (idx < 2) npc.bubble = { text: 'Hormat kepada Paduka!', topic: 'royal', ttl: 4.0, maxTtl: 4.0 };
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
    while (queue.length > 0 && steps < 140) {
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

      if (Math.abs(cur.x - startX) + Math.abs(cur.y - startY) > 12) continue;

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
    const label = NPC_JOB_LABELS[job];
    if (job === 'weaver' || job === 'crafter' || job === 'cook' || job === 'trader') {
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
        text: job === 'auto' ? 'Kembali bekerja bebas sesuai pasar.' : `Siap! Fokus ${label.toLowerCase()}.`,
        topic: 'work',
        ttl: 3.2,
        maxTtl: 3.2,
      };
    }
    this.addChronicle('npc', `Menugaskan ${npc.name.split(' ')[0]} untuk ${label.toLowerCase()}.`);
    this.showToast(`${npc.name.split(' ')[0]} → ${label}`);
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
    this.camY = 0;
    this.zoom = 1.15;
    sfx.click();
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

    // Prioritize knights & guards in front rows, civilians behind
    const ordered = [...residents].sort((a, b) => {
      const rank = (r: NpcEntity['role']) => (r === 'Ksatria' ? 0 : r === 'Penjaga' ? 1 : r === 'Petualang' ? 2 : 3);
      return rank(a.role) - rank(b.role);
    });

    ordered.forEach((npc, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      const row = Math.floor(idx / 2);
      const tx = centerX + side * (1.25 + (row >= 5 ? 0.95 : 0));
      const ty = baseY + (row % 5) * 0.85;
      npc.intent = 'salute_line';
      npc.targetX = tx;
      npc.targetY = ty;
      npc.facing = side === -1 ? 1 : -1;
      npc.saluteTimer = 9.5;
      npc.talkTimer = 0;
      npc.actionTimer = 1.0;
      npc.intentLabel = 'Berbaris menyambut Raja';
      if (idx < 3) {
        npc.bubble = {
          text: idx === 0 ? 'Hormat kepada Paduka!' : idx === 1 ? 'Barisan siap, Yang Mulia!' : 'Selamat datang, Raja kami!',
          topic: 'royal',
          ttl: 4.6,
          maxTtl: 4.6,
        };
      }
    });

    if (!silentIfEmpty) {
      sfx.eventChime(true);
      this.addChronicle('royal', `${ordered.length} warga & ksatria berbaris hormat menyambut kedatangan Raja.`);
      this.showToast('Warga berbaris hormat kepada Raja!');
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

  private killNpc(npc: NpcEntity, attackerName: string) {
    const idx = this.npcs.indexOf(npc);
    if (idx < 0) return;
    this.npcDeathCount += 1;
    this.npcs.splice(idx, 1);
    if (this.selectedNpcId === npc.id) this.selectedNpcId = null;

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
    const residents = this.npcs.filter((n) => !n.isVisitor);
    if (residents.length === 0) return;
    const hall = this.buildings.find((b) => b.kind === 'hall') ?? this.buildings[0];
    const market = this.buildings.find((b) => b.kind === 'market') ?? hall;
    const palace = this.buildings.find((b) => b.kind === 'palace') ?? hall;
    const temple = this.buildings.find((b) => b.kind === 'temple') ?? hall;
    const farm = this.buildings.find((b) => b.kind === 'farm') ?? hall;
    const mine = this.buildings.find((b) => b.kind === 'mine_gold' || b.kind === 'quarry') ?? market;
    const waterB = this.buildings.find((b) => b.kind === 'fountain' || b.kind === 'bathhouse') ?? hall;
    const cx = (hall ? hall.tx : 0) + 0.5;
    const cy = (hall ? hall.ty : 0) + 1.15;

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

    if (evt.kind === 'festival' || evt.kind === 'heroic_awakening') {
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const a = (i / residents.length) * Math.PI * 2;
        const r = 2.0 + (i % 2) * 0.65;
        npc.intent = 'event_coord';
        npc.targetX = cx + Math.cos(a) * r;
        npc.targetY = cy + Math.sin(a) * (r * 0.8);
        npc.facing = Math.cos(a) >= 0 ? -1 : 1;
        npc.actionTimer = 6.2;
        npc.intentLabel = evt.kind === 'festival' ? 'Menari di festival' : 'Mengelilingi pahlawan';
        if (npc.abilities[0]) {
          npc.magicColor = npc.abilities[0].color;
          npc.magicTimer = 4.2;
        }
        if (i % 3 === 0) {
          npc.bubble = {
            text: evt.kind === 'festival' ? 'Hidup kerajaan kita!' : 'Pahlawan sejati telah bangkit!',
            topic: 'event',
            ttl: 4.2,
            maxTtl: 4.2,
          };
        }
      });
    } else if (evt.kind === 'sacred_blessing') {
      const tx = (temple ? temple.tx : 0) + 0.5;
      const ty = (temple ? temple.ty : 0) + 1.5;
      residents.forEach((npc, i) => {
        pullOutside(npc);
        const col = (i % 4) - 1.5;
        const row = Math.floor(i / 4);
        npc.intent = 'event_coord';
        npc.targetX = tx + col * 0.85;
        npc.targetY = ty + row * 0.8;
        npc.facing = 1;
        npc.actionTimer = 6.5;
        npc.intentLabel = 'Berdoa bersama di Kuil';
        npc.magicColor = '#f2c94c';
        npc.magicTimer = 4.0;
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
          npc.intentLabel = 'Berkumpul menyaksikan eksekusi';
          if (civIdx % 3 === 0) {
            npc.bubble = { text: 'Mengerikan... sidang digelar di alun-alun!', topic: 'mood', ttl: 4.5, maxTtl: 4.5 };
          }
          civIdx += 1;
        }
        npc.actionTimer = 7.5;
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

    // Shoo/bonk low-threat enemies if clicked directly!
    const hitEnemyIdx = this.enemies.findIndex((e) => Math.hypot(e.x - worldX, e.y - worldY) < 0.65);
    if (hitEnemyIdx >= 0 && this.activeToolMode !== 'build' && this.activeToolMode !== 'demolish') {
      const enemy = this.enemies[hitEnemyIdx];
      const dmg = Math.max(1, this.getActiveTool()?.power ?? 1);
      enemy.hp -= dmg;
      enemy.hitFlash = 1;
      enemy.squash = 0.55;
      this.spawnBurst(enemy.x, enemy.y, enemy.color, 9, 'circle', 2.6);
      sfx.chop();
      this.shakeAmount = 2.6;
      if (enemy.hp <= 0) {
        this.coins += 5;
        this.spawnFloatText(enemy.x, enemy.y - 0.2, '+5 Koin (Dihalau)', '#ffe38a');
        this.addChronicle('guard', `Kamu menghalau ${enemy.name} dari desa.`);
        this.enemies.splice(hitEnemyIdx, 1);
      } else {
        enemy.fleeing = true;
        enemy.bubble = { text: 'Aduh! Lari!', topic: 'mood', ttl: 2.2, maxTtl: 2.2 };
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
      if (sel && tile.biome !== 'water' && tile.biome !== 'deep_water') {
        sel.intent = 'player_order';
        sel.targetX = tx + 0.5;
        sel.targetY = ty + 0.5;
        sel.targetTile = { x: tx, y: ty };
        sel.intentLabel = tile.prop !== 'none' ? 'Menuju tugas perintah' : 'Menuju lokasi';
        sel.bubble = {
          text: tile.prop !== 'none' ? 'Siap! Aku urus itu.' : 'Baik, aku ke sana!',
          topic: 'work',
          ttl: 3.2,
          maxTtl: 3.2,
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
      if (!t || t.prop !== 'none' || t.buildingId || t.road || t.wall || t.torch) {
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
          this.enemies.splice(i, 1);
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
        (n) => !n.insideBuildingId && !n.isVisitor && Math.hypot(n.x - e.x, n.y - e.y) < aggroRange,
      );
      if (victim) {
        const vDist = Math.hypot(victim.x - e.x, victim.y - e.y);
        e.targetX = victim.x;
        e.targetY = victim.y;
        if (vDist > 0.95) {
          e.x += ((victim.x - e.x) / vDist) * e.speed * 1.15 * dt;
          e.y += ((victim.y - e.y) / vDist) * e.speed * 1.15 * dt;
        }
        if (vDist < 1.2 && e.actionCooldown <= 0) {
          const dmg = e.kind === 'golem' ? 4 : e.kind === 'wraith' ? 3 : e.kind === 'wolf' || e.kind === 'goblin' ? 2 : 1;
          victim.maxHp = victim.maxHp ?? getRoleMaxHp(victim.role);
          victim.hp = (victim.hp ?? victim.maxHp) - dmg;
          victim.hitFlash = 1;
          victim.squash = 0.45;
          victim.attackedCooldown = 2.5;
          e.squash = 0.35;
          e.actionCooldown = 1.65;
          this.spawnBurst(victim.x, victim.y - 0.2, '#d43f3a', 7, 'circle', 2.4);
          this.spawnFloatText(victim.x, victim.y - 0.45, `-${dmg} HP`, '#ff8080');
          if (victim.hp <= 0) {
            this.killNpc(victim, e.name);
          } else {
            const isFighter = victim.role === 'Penjaga' || victim.role === 'Ksatria' || victim.role === 'Petualang';
            if (isFighter) {
              victim.intent = 'chase_enemy';
              victim.targetEnemyId = e.id;
              victim.bubble = { text: 'Bertahan! Monster kuat menyerang!', topic: 'guard', ttl: 2.8, maxTtl: 2.8 };
            } else {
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
        npc.actionTimer = 0.4;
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

    // Guards, Knights & Adventurers proactively spot nearby enemies/rebels/monsters!
    if (
      (npc.role === 'Penjaga' || npc.role === 'Ksatria' || npc.role === 'Petualang') &&
      npc.intent !== 'chase_enemy' &&
      this.enemies.length > 0 &&
      proto !== 'idle'
    ) {
      const range = npc.role === 'Petualang' ? 28 : 13;
      const target =
        npc.role === 'Petualang'
          ? this.enemies.find((e) => e.isMonster && !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < range)
            ?? this.enemies.find((e) => !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < 14)
          : this.enemies.find((e) => !e.isMonster && !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < range)
            ?? this.enemies.find((e) => !e.fleeing && Math.hypot(e.x - npc.x, e.y - npc.y) < range);
      if (target) {
        npc.intent = 'chase_enemy';
        npc.targetEnemyId = target.id;
        npc.intentLabel = target.isMonster ? `Memburu ${target.name}` : `Menghalau ${target.name}`;
        npc.bubble = {
          text: target.kind === 'rebel'
            ? 'Hentikan kudeta itu!'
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
        npc.targetX = enemy.x;
        npc.targetY = enemy.y;
        if (Math.hypot(enemy.x - npc.x, enemy.y - npc.y) < 1.35) {
          const dmg = (npc.role === 'Petualang' || npc.role === 'Ksatria' ? 2 : 1) + ((npc.buffTimer ?? 0) > 0 ? 1 : 0);
          enemy.hp -= dmg;
          enemy.hitFlash = 1;
          enemy.squash = 0.5;
          npc.squash = 0.35;
          const pat = npc.magicPattern ?? generateMagicPattern(this.rng, npc.abilities[0]?.color ?? '#e07a5f', npc.role);
          npc.magicPattern = pat;
          npc.magicColor = pat.primaryColor;
          npc.magicTimer = 2.1;
          npc.magicLabel = enemy.isMonster ? 'Buru!' : 'Serang!';
          this.spawnSpellBolt(npc.x, npc.y, enemy.x, enemy.y, pat);
          npc.stats = npc.stats ?? createEmptyNpcStats();
          npc.stats.spellsCast += 1;
          this.spawnBurst(enemy.x, enemy.y, pat.primaryColor, 8, 'spark', 2.6);
          if (enemy.hp <= 0) {
            if (enemy.isMonster) {
              npc.stats.monstersSlain += 1;
              const coinLoot = 8 + Math.floor(this.rng() * 8);
              this.coins += coinLoot;
              npc.coins += 5;
              const lootRoll = this.rng();
              let extraText = '';
              if (lootRoll < 0.3) { this.resources.gold += 1; extraText = ' · +1 Emas'; }
              else if (lootRoll < 0.6) { this.resources.stone += 3; extraText = ' · +3 Batu'; }
              else { this.resources.food += 3; extraText = ' · +3 Pangan'; }
              this.spawnFloatText(enemy.x, enemy.y - 0.25, `+${coinLoot}c${extraText}`, '#ffd97d');
              this.addChronicle('guard', `${npc.name.split(' ')[0]} mengalahkan monster ${enemy.name} (+${coinLoot}c${extraText}).`);
              npc.bubble = { text: `Buruan berhasil! (+${coinLoot}c)`, topic: 'guard', ttl: 3.6, maxTtl: 3.6 };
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
              summary: enemy.isMonster
                ? `Berhasil mengalahkan monster ${enemy.name}.`
                : `Berhasil menghalau ${enemy.name} dari desa.`,
              sentiment: 2,
            });
            const idx = this.enemies.indexOf(enemy);
            if (idx >= 0) this.enemies.splice(idx, 1);
          } else if (!enemy.isMonster) {
            enemy.fleeing = true;
            enemy.bubble = { text: 'Ampun penjaga!', topic: 'mood', ttl: 2.5, maxTtl: 2.5 };
          } else {
            enemy.bubble = { text: 'Grrr!', topic: 'mood', ttl: 1.6, maxTtl: 1.6 };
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
      const roadBoost = currentTile.road
        ? currentTile.roadType === 'player' ? 1.4
          : currentTile.roadType === 'npc_rich' ? 1.32
            : currentTile.roadType === 'npc_normal' ? 1.2
              : 1.1
        : currentTile.bridge ? 1.28 : 1;
      const step = Math.min(dist, npc.speed * stormSlow * buffBoost * roadBoost * dt);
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
    if (proto === 'idle' && !npc.isVisitor) {
      npc.intent = 'idle';
      npc.intentLabel = 'Diam beristirahat';
      npc.actionTimer = 4.0;
      if (npc.socialCooldown <= 0 && this.rng() < 0.3) {
        npc.bubble = { text: 'Suasana desa cukup tenang hari ini.', topic: 'chat', ttl: 3.4, maxTtl: 3.4 };
        npc.socialCooldown = 16;
      }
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

    if (npc.intent === 'gather' && npc.targetTile) {
      const tile = this.getTile(npc.targetTile.x, npc.targetTile.y);
      if (tile.prop !== 'none') {
        const res = this.propToResource(tile.prop);
        const speedBonus = npc.abilities.some((a) => a.id === 'swift_hands') ? 1.35 : 1;
        let amount = 1 + (this.rng() < 0.35 * speedBonus ? 1 : 0);
        if (res === 'food' && npc.abilities.some((a) => a.id === 'green_thumb')) amount += 1;
        npc.bag[res] += amount;
        npc.stats = npc.stats ?? createEmptyNpcStats();
        npc.stats.resourcesGathered += amount;
        this.checkNpcTitlePromotion(npc);
        if (tile.prop === 'rock' && npc.abilities.some((a) => a.id === 'golden_eye') && this.rng() < 0.28) {
          npc.bag.gold += 1;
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
        if (totalBag >= 3) this.sendNpcToSell(npc);
        else npc.actionTimer = 0.85;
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
        npc.intentLabel = 'Menjalankan perintah panen';
        npc.actionTimer = 0.4;
        return;
      }
      npc.intent = 'idle';
      npc.actionTimer = 1.0;
      return;
    }

    this.chooseNextIntent(npc);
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
      if (t.buildingId || t.wall || t.road || t.biome === 'water' || t.biome === 'deep_water' || t.biome === 'mountain') continue;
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

    if (job === 'lumberjack' || job === 'miner' || job === 'farmer') {
      const targetRes: ResourceKey =
        job === 'lumberjack' ? 'wood' : job === 'farmer' ? 'food' : (this.rng() < 0.42 ? 'gold' : 'stone');
      const node = this.findNearestResourceTile(npc.x, npc.y, targetRes, 14);
      if (node) {
        npc.intent = 'gather';
        npc.targetTile = { x: node.x, y: node.y };
        npc.targetX = node.x + 0.5;
        npc.targetY = node.y + 0.62;
        npc.intentLabel = `${NPC_JOB_LABELS[job]} (${RESOURCE_LABELS[targetRes]})`;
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
    if (bagTotal >= 3) {
      this.sendNpcToSell(npc);
      return;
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

    const searchRadius = npc.abilities.some((a) => a.id === 'curious_mind') ? 14 : 10;
    const found = this.findNearestResourceTile(npc.x, npc.y, wantRes, searchRadius);
    if (found) {
      npc.intent = 'gather';
      npc.targetTile = { x: found.x, y: found.y };
      npc.targetX = found.x + 0.5;
      npc.targetY = found.y + 0.62;
      npc.intentLabel = `Mencari ${RESOURCE_LABELS[wantRes]}`;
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

    npc.intent = 'wander';
    npc.intentLabel = 'Berjalan-jalan';
    const angle = this.rng() * Math.PI * 2;
    const dist = 2 + this.rng() * 5.5;
    npc.targetX = Math.max(-14, Math.min(14, npc.x + Math.cos(angle) * dist));
    npc.targetY = Math.max(-14, Math.min(14, npc.y + Math.sin(angle) * dist));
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
      pendingDilemma: this.pendingDilemma,
      population: this.npcs.filter((n) => !n.isVisitor).length,
      housingCap: this.getHousingCap(),
      activeToolMode: this.activeToolMode,
      activeToolId: this.activeToolId,
      activeBuildKind: this.activeBuildKind,
      buildRotation: this.buildRotation,
      npcProtocol: this.npcProtocol,
      enemyCount: this.enemies.filter((e) => !e.isMonster).length,
      monsterCount: this.enemies.filter((e) => e.isMonster).length,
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
