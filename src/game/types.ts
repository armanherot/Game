export type GameMode = 'TITLE_MENU' | 'PLAYING' | 'PAUSED';
export type ViewMode = 'world' | 'palace';

export type ResourceKey = 'wood' | 'stone' | 'food' | 'gold';

export type Biome =
  | 'deep_water'
  | 'water'
  | 'sand'
  | 'plains'
  | 'forest'
  | 'pine'
  | 'desert'
  | 'swamp'
  | 'mountain'
  | 'snow';

export type TileProp =
  | 'none'
  | 'tree_oak'
  | 'tree_pine'
  | 'tree_palm'
  | 'tree_swamp'
  | 'rock'
  | 'ore_gold'
  | 'berry'
  | 'wheat_wild'
  | 'flower'
  | 'cactus'
  | 'reeds'
  | 'ruin';

export type RoadType = 'none' | 'player' | 'npc' | 'npc_poor' | 'npc_normal' | 'npc_rich';

export interface TileData {
  x: number;
  y: number;
  biome: Biome;
  elevation: number;
  moisture: number;
  variant: number;
  prop: TileProp;
  propHp: number;
  maxPropHp: number;
  buildingId: string | null;
  road: boolean;
  roadType: RoadType;
  bridge: boolean;
  wall: boolean;
  torch: boolean;
  regrowTimer: number;
}

export type BuildingKind =
  | 'hall'
  | 'palace'
  | 'house'
  | 'manor'
  | 'lumber'
  | 'quarry'
  | 'mine_gold'
  | 'farm'
  | 'windmill'
  | 'bakery'
  | 'dock'
  | 'market'
  | 'bank'
  | 'smithy'
  | 'alchemy'
  | 'tower'
  | 'bastion'
  | 'temple'
  | 'guild'
  | 'barracks'
  | 'library'
  | 'inn'
  | 'bathhouse'
  | 'garden'
  | 'fountain'
  | 'statue'
  | 'monument'
  | 'wild_shack'
  | 'npc_house_poor'
  | 'npc_house_normal'
  | 'npc_house_rich';

export interface BuildingBlueprint {
  kind: BuildingKind;
  name: string;
  baseName: string;
  description: string;
  cost: Record<ResourceKey, number>;
  goldCost: number;
  roofColor: string;
  trimColor: string;
  bannerColor: string;
  bonusLabel: string;
  bonusStat: number;
  hotkey: string;
  allowedBiomes?: Biome[];
  passiveRate?: Partial<Record<ResourceKey, number>>;
  housingBonus?: number;
  happinessBonus?: number;
  loyaltyBonus?: number;
  pietyBonus?: number;
  coinRate?: number;
}

export interface BuildingInstance {
  id: string;
  kind: BuildingKind;
  name: string;
  tx: number;
  ty: number;
  level: number;
  rotation: 0 | 1 | 2 | 3;
  builtBy: 'player' | 'npc';
  wealthTier?: 'poor' | 'normal' | 'rich';
  isCombined?: boolean;
  secondaryRoofColor?: string;
  mergedWithId?: string;
  mergedKind?: BuildingKind;
  compoundTag?: string;
  roofColor: string;
  trimColor: string;
  bannerColor: string;
  bonusStat: number;
  bonusLabel: string;
  popScale: number;
  prodTimer: number;
  builtDay: number;
}

export type ToolKind =
  | 'inspect'
  | 'axe'
  | 'pickaxe'
  | 'hoe'
  | 'sword'
  | 'build'
  | 'road'
  | 'wall'
  | 'bridge'
  | 'torch'
  | 'demolish';

export type Rarity = 'Biasa' | 'Unggul' | 'Langka' | 'Leluhur';

export interface ProceduralTool {
  id: string;
  kind: 'axe' | 'pickaxe' | 'hoe' | 'sword';
  name: string;
  rarity: Rarity;
  color: string;
  handleColor: string;
  power: number;
  bonusResource: ResourceKey | 'coins';
  bonusChance: number;
  affixLabel: string;
}

export type NpcRole =
  | 'Penebang'
  | 'Penambang'
  | 'Petani'
  | 'Pedagang'
  | 'Pengrajin'
  | 'Penjelajah'
  | 'Penjaga'
  | 'Saudagar'
  | 'Petualang'
  | 'Pendeta'
  | 'Ksatria'
  | 'Maid'
  | 'Penyair'
  | 'Putri';

export type AbilityId =
  | 'swift_hands'
  | 'golden_eye'
  | 'merchant_tongue'
  | 'sharp_memory'
  | 'light_step'
  | 'storyteller'
  | 'weatherproof'
  | 'iron_will'
  | 'green_thumb'
  | 'curious_mind'
  | 'steady_shield'
  | 'master_builder'
  | 'sacred_aura'
  | 'royal_grace';

export interface NpcAbility {
  id: AbilityId;
  name: string;
  effectText: string;
  color: string;
}

export interface MemoryEntry {
  id: string;
  day: number;
  kind: 'ngobrol' | 'dagang' | 'event' | 'bantuan' | 'perselisihan' | 'patroli' | 'bangun' | 'istana';
  subjectId?: string;
  subjectName?: string;
  summary: string;
  sentiment: number;
}

export interface Relationship {
  targetId: string;
  targetName: string;
  score: number;
  interactions: number;
  lastDay: number;
  lastTopic: string;
  label: string;
}

export type NpcProtocol = 'free' | 'gather' | 'idle';

export type NpcJob =
  | 'auto'
  | 'lumberjack'
  | 'miner'
  | 'farmer'
  | 'weaver'
  | 'crafter'
  | 'cook'
  | 'trader'
  | 'guard';

export const NPC_JOB_LABELS: Record<NpcJob, string> = {
  auto: 'Otomatis',
  lumberjack: 'Menebang',
  miner: 'Menambang',
  farmer: 'Bertani',
  weaver: 'Merajut',
  crafter: 'Merakit',
  cook: 'Memasak',
  trader: 'Berdagang',
  guard: 'Berpatroli',
};

export type NpcIntent =
  | 'idle'
  | 'wander'
  | 'gather'
  | 'haul_sell'
  | 'socialize'
  | 'rest'
  | 'react_event'
  | 'player_order'
  | 'build_wild'
  | 'patrol'
  | 'chase_enemy'
  | 'visit_market'
  | 'leave_map'
  | 'group_gather'
  | 'work_station';

export interface SpeechBubble {
  text: string;
  topic: 'chat' | 'trade' | 'event' | 'work' | 'mood' | 'guard' | 'merchant' | 'sacred' | 'royal';
  ttl: number;
  maxTtl: number;
}

export interface NpcEntity {
  id: string;
  name: string;
  role: NpcRole;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetTile: { x: number; y: number } | null;
  targetNpcId: string | null;
  targetEnemyId?: string | null;
  targetBuildingId: string | null;
  speed: number;
  skinColor: string;
  tunicColor: string;
  hatColor: string;
  hairColor: string;
  abilities: NpcAbility[];
  energy: number;
  happiness: number;
  coins: number;
  bag: Record<ResourceKey, number>;
  intent: NpcIntent;
  intentLabel: string;
  actionTimer: number;
  socialCooldown: number;
  buildCooldown?: number;
  visitTimer?: number;
  isVisitor?: boolean;
  localProtocol?: 'inherit' | 'free' | 'gather' | 'idle';
  assignedJob?: NpcJob;
  bubble: SpeechBubble | null;
  walkPhase: number;
  facing: number;
  hitFlash: number;
  squash: number;
  memories: MemoryEntry[];
  relationships: Record<string, Relationship>;
  recentThought: string;
  tradesCount: number;
  magicTimer?: number;
  magicColor?: string;
  magicLabel?: string;
}

export type EnemyKind = 'slime' | 'goblin' | 'thief' | 'rebel';

export interface EnemyEntity {
  id: string;
  name: string;
  kind: EnemyKind;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  hp: number;
  maxHp: number;
  speed: number;
  color: string;
  hitFlash: number;
  squash: number;
  bobPhase: number;
  actionCooldown: number;
  fleeing: boolean;
  bubble: SpeechBubble | null;
}

export interface MarketItem {
  key: ResourceKey;
  name: string;
  basePrice: number;
  price: number;
  prevPrice: number;
  supply: number;
  demand: number;
  eventMultiplier: number;
  history: number[];
}

export type EventKind =
  | 'caravan'
  | 'harvest'
  | 'meteor'
  | 'storm'
  | 'festival'
  | 'gold_rush'
  | 'drought'
  | 'wanderer'
  | 'merchant_visit'
  | 'pest_raid'
  | 'sacred_blessing'
  | 'coup_attempt';

export interface WorldEvent {
  id: string;
  kind: EventKind;
  title: string;
  description: string;
  day: number;
  duration: number;
  remaining: number;
  affectedResource?: ResourceKey;
  demandDelta?: number;
  priceMultiplier?: number;
  weather?: 'clear' | 'rain' | 'golden' | 'dust' | 'meteor';
  accentColor: string;
}

export interface ChronicleEntry {
  id: string;
  day: number;
  timeText: string;
  kind: 'event' | 'trade' | 'social' | 'build' | 'npc' | 'craft' | 'guard' | 'demolish' | 'royal' | 'sacred';
  text: string;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'square' | 'circle' | 'spark';
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface WorldSaveData {
  version: number;
  seed: string;
  day: number;
  dayTime: number;
  coins: number;
  resources: Record<ResourceKey, number>;
  happiness: number;
  loyalty?: number;
  piety?: number;
  npcProtocol?: NpcProtocol;
  modifiedTiles: Array<{
    key: string;
    prop: TileProp;
    propHp: number;
    road: boolean;
    roadType?: RoadType;
    bridge: boolean;
    wall: boolean;
    torch: boolean;
    buildingId: string | null;
    regrowTimer: number;
  }>;
  buildings: BuildingInstance[];
  npcs: NpcEntity[];
  courtNpcs?: NpcEntity[];
  tools: ProceduralTool[];
  market: Record<ResourceKey, MarketItem>;
  chronicle: ChronicleEntry[];
  camX: number;
  camY: number;
  zoom: number;
}

export type ActiveDrawer = 'none' | 'market' | 'events' | 'tools' | 'npc' | 'chronicle' | 'npcs';

export interface HudSnapshot {
  mode: GameMode;
  viewMode: ViewMode;
  seed: string;
  day: number;
  timeText: string;
  dayPhase: 'Pagi' | 'Siang' | 'Sore' | 'Malam';
  speedMultiplier: 1 | 2 | 3;
  coins: number;
  resources: Record<ResourceKey, number>;
  happiness: number;
  loyalty: number;
  piety: number;
  population: number;
  housingCap: number;
  activeToolMode: ToolKind;
  activeToolId: string | null;
  activeBuildKind: BuildingKind;
  buildRotation: 0 | 1 | 2 | 3;
  npcProtocol: NpcProtocol;
  enemyCount: number;
  merchantCount: number;
  guardCount: number;
  blueprints: Record<BuildingKind, BuildingBlueprint>;
  tools: ProceduralTool[];
  market: Record<ResourceKey, MarketItem>;
  activeEvent: WorldEvent | null;
  nextEventIn: number;
  selectedNpc: NpcEntity | null;
  npcList: Array<{
    id: string;
    name: string;
    role: NpcRole;
    intentLabel: string;
    happiness: number;
    coins: number;
    tunicColor: string;
    abilityCount: number;
    isVisitor?: boolean;
    assignedJob?: NpcJob;
    wealthTier: 'poor' | 'normal' | 'rich';
  }>;
  courtNpcList: Array<{
    id: string;
    name: string;
    role: NpcRole;
    recentThought: string;
    tunicColor: string;
  }>;
  chronicle: ChronicleEntry[];
  muted: boolean;
  hasSavedWorld: boolean;
  biomeAtCursor: string;
  coordsAtCursor: { x: number; y: number };
  exploredChunks: number;
  buildingCount: number;
  wildShackCount: number;
  hasPalace: boolean;
  toast: string | null;
}

export const CHUNK_SIZE = 16;
export const TILE_PX = 40;

export const RESOURCE_LABELS: Record<ResourceKey, string> = {
  wood: 'Kayu',
  stone: 'Batu',
  food: 'Pangan',
  gold: 'Emas',
};

export const RESOURCE_COLORS: Record<ResourceKey, string> = {
  wood: '#8f5f35',
  stone: '#7b8287',
  food: '#639a3e',
  gold: '#d49a24',
};
