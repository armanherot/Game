import { fbm2D, hash2D, mulberry32, pick, randRange } from './rng';
import {
  Biome,
  BuildingBlueprint,
  BuildingInstance,
  BuildingKind,
  EnemyEntity,
  EnemyKind,
  EventKind,
  GovernmentType,
  MagicPattern,
  MagicPatternStyle,
  MarketItem,
  MemoryEntry,
  NpcAbility,
  NpcEntity,
  NpcItem,
  NpcItemSlot,
  NpcRole,
  NpcStats,
  NpcTitleTier,
  ProceduralTool,
  RareRoleId,
  RareRoleInfo,
  Rarity,
  ResourceKey,
  SpellProjectileStyle,
  TileData,
  TileProp,
  WorldEvent,
} from './types';

export const BIOME_LABELS: Record<Biome, string> = {
  deep_water: 'Laut Dalam',
  water: 'Perairan',
  sand: 'Pantai Pasir',
  plains: 'Padang Rumput',
  forest: 'Hutan Rimba',
  pine: 'Hutan Pinus',
  desert: 'Gurun Pasir',
  swamp: 'Rawa Zamrud',
  mountain: 'Pegunungan Batu',
  snow: 'Puncak Salju',
};

export function generateBaseTile(x: number, y: number, seedNum: number): TileData {
  const distFromCenter = Math.hypot(x, y);
  let elevation = fbm2D(x * 0.042 + 12.3, y * 0.042 - 7.1, seedNum, 4);
  const moisture = fbm2D(x * 0.055 - 41.2, y * 0.055 + 19.8, seedNum + 503, 3);
  const detail = fbm2D(x * 0.16 + 3.7, y * 0.16 + 9.2, seedNum + 977, 2);

  if (distFromCenter < 14) {
    const blend = Math.max(0, 1 - distFromCenter / 14);
    elevation = elevation * (1 - blend * 0.72) + 0.56 * (blend * 0.72);
  }

  let biome: Biome = 'plains';
  if (elevation < 0.28) biome = 'deep_water';
  else if (elevation < 0.36) biome = 'water';
  else if (elevation < 0.41) biome = 'sand';
  else if (elevation > 0.80) biome = 'snow';
  else if (elevation > 0.69) biome = 'mountain';
  else if (moisture < 0.32 && elevation < 0.62) biome = 'desert';
  else if (moisture > 0.68 && elevation < 0.50) biome = 'swamp';
  else if (moisture > 0.56 && elevation >= 0.56) biome = 'pine';
  else if (moisture > 0.50) biome = 'forest';
  else biome = 'plains';

  if (distFromCenter < 4.4 && (biome === 'water' || biome === 'deep_water' || biome === 'mountain')) {
    biome = 'plains';
  }

  const r = hash2D(x, y, seedNum + 313);
  const variant = hash2D(x, y, seedNum + 701);

  let prop: TileProp = 'none';
  let propHp = 0;

  if (distFromCenter >= 3.8) {
    if (biome === 'forest') {
      if (r < 0.46) { prop = 'tree_oak'; propHp = 3; }
      else if (r < 0.54) { prop = 'berry'; propHp = 1; }
      else if (r < 0.60) { prop = 'flower'; propHp = 1; }
    } else if (biome === 'pine') {
      if (r < 0.44) { prop = 'tree_pine'; propHp = 3; }
      else if (r < 0.52) { prop = 'rock'; propHp = 4; }
    } else if (biome === 'plains') {
      if (r < 0.08) { prop = 'tree_oak'; propHp = 3; }
      else if (r < 0.16) { prop = 'wheat_wild'; propHp = 1; }
      else if (r < 0.22) { prop = 'berry'; propHp = 1; }
      else if (r < 0.31) { prop = 'flower'; propHp = 1; }
      else if (r < 0.34 && detail > 0.55) { prop = 'rock'; propHp = 3; }
    } else if (biome === 'mountain') {
      if (r < 0.12) { prop = 'ore_gold'; propHp = 5; }
      else if (r < 0.45) { prop = 'rock'; propHp = 4; }
      else if (r < 0.47) { prop = 'ruin'; propHp = 5; }
    } else if (biome === 'desert') {
      if (r < 0.10) { prop = 'cactus'; propHp = 2; }
      else if (r < 0.16) { prop = 'rock'; propHp = 4; }
      else if (r < 0.19) { prop = 'ore_gold'; propHp = 5; }
    } else if (biome === 'sand') {
      if (r < 0.14) { prop = 'tree_palm'; propHp = 3; }
    } else if (biome === 'swamp') {
      if (r < 0.34) { prop = 'tree_swamp'; propHp = 3; }
      else if (r < 0.50) { prop = 'reeds'; propHp = 1; }
      else if (r < 0.56) { prop = 'berry'; propHp = 1; }
    } else if (biome === 'snow') {
      if (r < 0.22) { prop = 'rock'; propHp = 5; }
      else if (r < 0.29) { prop = 'ore_gold'; propHp = 6; }
    }
  } else if (distFromCenter > 2.8 && r < 0.24 && biome === 'plains') {
    prop = 'flower';
    propHp = 1;
  }

  return {
    x,
    y,
    biome,
    elevation,
    moisture,
    variant,
    prop,
    propHp,
    maxPropHp: propHp,
    buildingId: null,
    road: false,
    roadType: 'none',
    bridge: false,
    wall: false,
    torch: false,
    regrowTimer: 0,
  };
}

export function generateSeedBlueprints(seedNum: number): Record<BuildingKind, BuildingBlueprint> {
  const rng = mulberry32(seedNum ^ 0x9e3779b9);

  const roofPalettes = [
    { roof: '#a54336', trim: '#6b2a22', banner: '#d49a24' },
    { roof: '#2f6c6e', trim: '#1d4547', banner: '#e0b84c' },
    { roof: '#8f5f32', trim: '#593a1d', banner: '#c44a3d' },
    { roof: '#515e7a', trim: '#323b4f', banner: '#dfb14b' },
    { roof: '#7c4c63', trim: '#4e2f3e', banner: '#e2c15d' },
  ];
  const pal = pick(rng, roofPalettes);
  const altPal = pick(rng, roofPalettes);

  const suffixes = ['Rimba', 'Surya', 'Kencana', 'Gema', 'Bumi', 'Angin', 'Nusa', 'Arga', 'Lembah', 'Cahaya'];
  const pickSuffix = () => pick(rng, suffixes);

  const houseBonus = 2 + Math.floor(rng() * 2);
  const lumberRate = +(1.2 + rng() * 0.8).toFixed(1);
  const quarryRate = +(1.0 + rng() * 0.7).toFixed(1);
  const farmRate = +(1.6 + rng() * 0.9).toFixed(1);
  const goldBonus = +(0.25 + rng() * 0.35).toFixed(2);
  const towerHappy = 5 + Math.floor(rng() * 4);
  const templePiety = 6 + Math.floor(rng() * 5);
  const innCoins = 4 + Math.floor(rng() * 4);

  return {
    palace: {
      kind: 'palace',
      baseName: 'Istana Singgasana',
      name: `Istana ${pickSuffix()}`,
      description: 'Singgasana kerajaan! Klik untuk masuk menemui Tuan Putri, Maid, Penyair & Ksatria.',
      cost: { wood: 55, stone: 50, food: 0, gold: 10 },
      goldCost: 160,
      roofColor: '#9c3232',
      trimColor: '#661d1d',
      bannerColor: '#ebc24b',
      bonusLabel: 'Interior Singgasana · +12 loyalitas',
      bonusStat: 12,
      hotkey: '',
      housingBonus: 6,
      happinessBonus: 12,
      loyaltyBonus: 12,
      pietyBonus: 4,
    },
    hall: {
      kind: 'hall',
      baseName: 'Balai Kerajaan',
      name: `Balai ${pickSuffix()}`,
      description: 'Pusat pemerintahan desa dan tempat warga berkumpul.',
      cost: { wood: 35, stone: 28, food: 0, gold: 4 },
      goldCost: 100,
      roofColor: pal.roof,
      trimColor: pal.trim,
      bannerColor: pal.banner,
      bonusLabel: '+4 hunian · pusat kota',
      bonusStat: 4,
      hotkey: '',
      housingBonus: 4,
      happinessBonus: 6,
      loyaltyBonus: 6,
    },
    house: {
      kind: 'house',
      baseName: 'Rumah Warga',
      name: `Wisma ${pickSuffix()}`,
      description: 'Hunian rapi kerajaan. Bangun bersebelahan untuk gabungan otomatis!',
      cost: { wood: 14, stone: 6, food: 0, gold: 0 },
      goldCost: 18,
      roofColor: altPal.roof,
      trimColor: altPal.trim,
      bannerColor: pal.banner,
      bonusLabel: `+${houseBonus} hunian · +3 bahagia`,
      bonusStat: houseBonus,
      hotkey: '',
      housingBonus: houseBonus,
      happinessBonus: 3,
    },
    temple: {
      kind: 'temple',
      baseName: 'Kuil Suci',
      name: `Kuil ${pickSuffix()}`,
      description: 'Pusat Kerajaan Suci! Meningkatkan kesucian, doa berkah, & meredam kudeta.',
      cost: { wood: 16, stone: 26, food: 0, gold: 3 },
      goldCost: 58,
      roofColor: '#d9c896',
      trimColor: '#8c7442',
      bannerColor: '#f5e7b5',
      bonusLabel: `+${templePiety} suci · +8 loyalitas`,
      bonusStat: templePiety,
      hotkey: '',
      happinessBonus: 6,
      pietyBonus: templePiety,
      loyaltyBonus: 8,
    },
    guild: {
      kind: 'guild',
      baseName: 'Serikat Petualang',
      name: `Serikat ${pickSuffix()}`,
      description: 'Markas Petualang! Memberi upeti koin/emas dari ekspedisi & menjaga perbatasan.',
      cost: { wood: 24, stone: 18, food: 0, gold: 2 },
      goldCost: 62,
      roofColor: '#2d577a',
      trimColor: '#1b354d',
      bannerColor: '#f0b842',
      bonusLabel: `+${innCoins} koin/siklus · +petualang`,
      bonusStat: innCoins,
      hotkey: '',
      coinRate: innCoins,
      passiveRate: { gold: 0.25 },
      happinessBonus: 4,
    },
    barracks: {
      kind: 'barracks',
      baseName: 'Barak Ksatria',
      name: `Barak ${pickSuffix()}`,
      description: 'Tempat latihan Ksatria & Penjaga. Menjaga loyalitas dan menekan kudeta.',
      cost: { wood: 20, stone: 30, food: 0, gold: 2 },
      goldCost: 64,
      roofColor: '#5c3333',
      trimColor: '#361c1c',
      bannerColor: '#c9a646',
      bonusLabel: '+10 loyalitas · pertahanan kudeta',
      bonusStat: 10,
      hotkey: '',
      loyaltyBonus: 10,
      happinessBonus: 2,
    },
    library: {
      kind: 'library',
      baseName: 'Pustaka Agung',
      name: `Pustaka ${pickSuffix()}`,
      description: 'Pusat ilmu & catatan kerajaan. Meningkatkan kualitas rakitan & pajak kota.',
      cost: { wood: 24, stone: 22, food: 0, gold: 2 },
      goldCost: 58,
      roofColor: '#485470',
      trimColor: '#2b3245',
      bannerColor: '#7eb2d6',
      bonusLabel: '+5 koin · riset & alat langka',
      bonusStat: 5,
      hotkey: '',
      coinRate: 5,
      happinessBonus: 5,
      pietyBonus: 3,
    },
    inn: {
      kind: 'inn',
      baseName: 'Penginapan',
      name: `Losmen ${pickSuffix()}`,
      description: 'Menarik Saudagar & Petualang untuk menginap, menghasilkan koin sewa rutin.',
      cost: { wood: 22, stone: 12, food: 4, gold: 0 },
      goldCost: 42,
      roofColor: '#a66530',
      trimColor: '#613919',
      bannerColor: '#f2ca6b',
      bonusLabel: `+${innCoins} koin · +5 bahagia`,
      bonusStat: innCoins,
      hotkey: '',
      coinRate: innCoins,
      housingBonus: 2,
      happinessBonus: 5,
    },
    lumber: {
      kind: 'lumber',
      baseName: 'Pos Tebang',
      name: `Bangsal ${pickSuffix()}`,
      description: 'Menghasilkan Kayu berkala untuk pasar.',
      cost: { wood: 12, stone: 8, food: 0, gold: 0 },
      goldCost: 22,
      roofColor: '#8d5b30',
      trimColor: '#56361b',
      bannerColor: '#6fa152',
      bonusLabel: `+${lumberRate} kayu/siklus`,
      bonusStat: lumberRate,
      hotkey: '',
      passiveRate: { wood: lumberRate },
    },
    quarry: {
      kind: 'quarry',
      baseName: 'Tambang Batu',
      name: `Galian ${pickSuffix()}`,
      description: 'Menghasilkan Batu & peluang Emas.',
      cost: { wood: 18, stone: 6, food: 0, gold: 0 },
      goldCost: 30,
      roofColor: '#5f6870',
      trimColor: '#3a4045',
      bannerColor: '#d9a438',
      bonusLabel: `+${quarryRate} batu · +${goldBonus} emas`,
      bonusStat: quarryRate,
      hotkey: '',
      passiveRate: { stone: quarryRate, gold: goldBonus },
    },
    farm: {
      kind: 'farm',
      baseName: 'Kebun Pangan',
      name: `Ladang ${pickSuffix()}`,
      description: 'Menjaga pasokan Pangan tetap melimpah.',
      cost: { wood: 12, stone: 4, food: 0, gold: 0 },
      goldCost: 16,
      roofColor: '#b38b34',
      trimColor: '#6b521d',
      bannerColor: '#7cb556',
      bonusLabel: `+${farmRate} pangan/siklus`,
      bonusStat: farmRate,
      hotkey: '',
      passiveRate: { food: farmRate },
    },
    market: {
      kind: 'market',
      baseName: 'Pasar Rakyat',
      name: `Pasar ${pickSuffix()}`,
      description: 'Tempat warga & saudagar berdagang sesuai harga pasar.',
      cost: { wood: 22, stone: 14, food: 0, gold: 0 },
      goldCost: 40,
      roofColor: '#b84c3e',
      trimColor: '#702c24',
      bannerColor: '#ebd07c',
      bonusLabel: '+8% nilai jual NPC',
      bonusStat: 0.08,
      hotkey: '',
      happinessBonus: 5,
    },
    smithy: {
      kind: 'smithy',
      baseName: 'Bengkel Tempa',
      name: `Tempa ${pickSuffix()}`,
      description: 'Mempercepat perajin & meningkatkan kualitas alat.',
      cost: { wood: 20, stone: 22, food: 0, gold: 2 },
      goldCost: 55,
      roofColor: '#484d54',
      trimColor: '#272a2e',
      bannerColor: '#d96b34',
      bonusLabel: `+${(goldBonus * 1.4).toFixed(2)} emas · alat unggul`,
      bonusStat: goldBonus * 1.4,
      hotkey: '',
      passiveRate: { gold: +(goldBonus * 1.4).toFixed(2) },
    },
    tower: {
      kind: 'tower',
      baseName: 'Menara Lentera',
      name: `Menara ${pickSuffix()}`,
      description: 'Menerangi malam & tempat pengawasan penjaga.',
      cost: { wood: 14, stone: 20, food: 0, gold: 1 },
      goldCost: 36,
      roofColor: pal.roof,
      trimColor: pal.trim,
      bannerColor: '#f2cf74',
      bonusLabel: `+${towerHappy} bahagia · cahaya malam`,
      bonusStat: towerHappy,
      hotkey: '',
      happinessBonus: towerHappy,
    },
    wild_shack: {
      kind: 'wild_shack',
      baseName: 'Gubuk Miskin',
      name: 'Gubuk Miskin NPC',
      description: 'Rumah seadanya warga berpenghasilan rendah. Bisa dibongkar.',
      cost: { wood: 0, stone: 0, food: 0, gold: 0 },
      goldCost: 0,
      roofColor: '#7a6342',
      trimColor: '#4a3a26',
      bannerColor: '#9c8b6d',
      bonusLabel: '+1 hunian · kelas miskin',
      bonusStat: 1,
      hotkey: '',
      housingBonus: 1,
    },
    npc_house_poor: {
      kind: 'npc_house_poor',
      baseName: 'Gubuk Miskin',
      name: 'Gubuk Miskin',
      description: 'Dibangun sendiri oleh warga miskin (<22 koin).',
      cost: { wood: 0, stone: 0, food: 0, gold: 0 },
      goldCost: 0,
      roofColor: '#6f593b',
      trimColor: '#453520',
      bannerColor: '#917d5e',
      bonusLabel: '+1 hunian · warga miskin',
      bonusStat: 1,
      hotkey: '',
      housingBonus: 1,
    },
    npc_house_normal: {
      kind: 'npc_house_normal',
      baseName: 'Rumah Sedang',
      name: 'Rumah Warga (Sedang)',
      description: 'Dibangun oleh warga berpenghasilan normal (22–54 koin).',
      cost: { wood: 0, stone: 0, food: 0, gold: 0 },
      goldCost: 0,
      roofColor: '#9c6239',
      trimColor: '#5c381f',
      bannerColor: '#c9aa6e',
      bonusLabel: '+2 hunian · warga normal',
      bonusStat: 2,
      hotkey: '',
      housingBonus: 2,
      happinessBonus: 1,
    },
    npc_house_rich: {
      kind: 'npc_house_rich',
      baseName: 'Rumah Mewah',
      name: 'Rumah Mewah Saudagar',
      description: 'Dibangun oleh warga kaya (≥55 koin)! Megah & menambah koin pajak.',
      cost: { wood: 0, stone: 0, food: 0, gold: 0 },
      goldCost: 0,
      roofColor: '#2d6375',
      trimColor: '#1a3d4a',
      bannerColor: '#ebc452',
      bonusLabel: '+3 hunian · +3 koin pajak',
      bonusStat: 3,
      hotkey: '',
      housingBonus: 3,
      happinessBonus: 3,
      coinRate: 3,
    },
    manor: {
      kind: 'manor',
      baseName: 'Rumah Bangsawan',
      name: `Puri ${pickSuffix()}`,
      description: 'Hunian elit kerajaan berkapasitas besar yang menyetor pajak koin rutin.',
      cost: { wood: 28, stone: 24, food: 0, gold: 2 },
      goldCost: 70,
      roofColor: '#2c5d73',
      trimColor: '#1a3947',
      bannerColor: '#f0c756',
      bonusLabel: '+5 hunian · +5 koin · +6 bahagia',
      bonusStat: 5,
      hotkey: '',
      housingBonus: 5,
      happinessBonus: 6,
      coinRate: 5,
    },
    mine_gold: {
      kind: 'mine_gold',
      baseName: 'Tambang Emas',
      name: `Lombong ${pickSuffix()}`,
      description: 'Penggalian dalam khusus bijih Emas murni.',
      cost: { wood: 24, stone: 26, food: 0, gold: 0 },
      goldCost: 72,
      roofColor: '#8c6920',
      trimColor: '#543e10',
      bannerColor: '#ffd452',
      bonusLabel: '+0.65 emas/siklus · +4 koin',
      bonusStat: 0.65,
      hotkey: '',
      passiveRate: { gold: 0.65 },
      coinRate: 4,
    },
    windmill: {
      kind: 'windmill',
      baseName: 'Kincir Angin',
      name: `Kincir ${pickSuffix()}`,
      description: 'Menggiling gandum dengan baling-baling berputar! Pangan sangat melimpah.',
      cost: { wood: 22, stone: 14, food: 0, gold: 0 },
      goldCost: 38,
      roofColor: '#9e5c32',
      trimColor: '#5c341b',
      bannerColor: '#f2dfb0',
      bonusLabel: '+2.8 pangan/siklus · +3 bahagia',
      bonusStat: 2.8,
      hotkey: '',
      passiveRate: { food: 2.8 },
      happinessBonus: 3,
    },
    bakery: {
      kind: 'bakery',
      baseName: 'Toko Roti',
      name: `Roti ${pickSuffix()}`,
      description: 'Menyajikan roti hangat untuk warga dan menghasilkan koin harian.',
      cost: { wood: 16, stone: 10, food: 6, gold: 0 },
      goldCost: 32,
      roofColor: '#b56a38',
      trimColor: '#693c1e',
      bannerColor: '#f5d27a',
      bonusLabel: '+5 koin · +1.4 pangan · +4 bahagia',
      bonusStat: 5,
      hotkey: '',
      passiveRate: { food: 1.4 },
      coinRate: 5,
      happinessBonus: 4,
    },
    dock: {
      kind: 'dock',
      baseName: 'Dermaga Ikan',
      name: `Dermaga ${pickSuffix()}`,
      description: 'Pasokan ikan segar dan niaga pesisir.',
      cost: { wood: 24, stone: 8, food: 0, gold: 0 },
      goldCost: 34,
      roofColor: '#3a6f82',
      trimColor: '#21424f',
      bannerColor: '#a8d9e8',
      bonusLabel: '+2.2 pangan · +4 koin',
      bonusStat: 2.2,
      hotkey: '',
      passiveRate: { food: 2.2 },
      coinRate: 4,
    },
    bank: {
      kind: 'bank',
      baseName: 'Balai Koin',
      name: `Khazanah ${pickSuffix()}`,
      description: 'Pusat perbendaharaan kerajaan yang melipatgandakan pemasukan koin.',
      cost: { wood: 20, stone: 34, food: 0, gold: 5 },
      goldCost: 110,
      roofColor: '#3d5245',
      trimColor: '#212e26',
      bannerColor: '#f2c94c',
      bonusLabel: '+9 koin/siklus · +4 loyalitas',
      bonusStat: 9,
      hotkey: '',
      coinRate: 9,
      loyaltyBonus: 4,
    },
    alchemy: {
      kind: 'alchemy',
      baseName: 'Menara Alkimia',
      name: `Alkimia ${pickSuffix()}`,
      description: 'Memperkuat sihir warga warna-warni, menambah kesucian & koin ramuan.',
      cost: { wood: 18, stone: 24, food: 0, gold: 4 },
      goldCost: 82,
      roofColor: '#5e3b8c',
      trimColor: '#372154',
      bannerColor: '#c38aff',
      bonusLabel: '+6 koin · +6 suci · aura sihir',
      bonusStat: 6,
      hotkey: '',
      coinRate: 6,
      pietyBonus: 6,
      happinessBonus: 5,
    },
    bastion: {
      kind: 'bastion',
      baseName: 'Benteng Meriam',
      name: `Benteng ${pickSuffix()}`,
      description: 'Pertahanan kokoh anti-kudeta & menjaga ketertiban perbatasan.',
      cost: { wood: 18, stone: 38, food: 0, gold: 3 },
      goldCost: 88,
      roofColor: '#4a4e54',
      trimColor: '#282a2e',
      bannerColor: '#d94c3d',
      bonusLabel: '+12 loyalitas · jaga perbatasan',
      bonusStat: 12,
      hotkey: '',
      loyaltyBonus: 12,
      happinessBonus: 2,
    },
    bathhouse: {
      kind: 'bathhouse',
      baseName: 'Pemandian Air',
      name: `Tirta ${pickSuffix()}`,
      description: 'Tempat bersantai warga dengan uap hangat, memulihkan semangat!',
      cost: { wood: 18, stone: 22, food: 0, gold: 1 },
      goldCost: 48,
      roofColor: '#3e808a',
      trimColor: '#234c52',
      bannerColor: '#a8e8f0',
      bonusLabel: '+10 bahagia · +3 koin',
      bonusStat: 10,
      hotkey: '',
      happinessBonus: 10,
      coinRate: 3,
    },
    garden: {
      kind: 'garden',
      baseName: 'Taman Bunga',
      name: `Taman ${pickSuffix()}`,
      description: 'Taman penuh bunga warna-warni yang membuat desa tampak asri.',
      cost: { wood: 8, stone: 4, food: 4, gold: 0 },
      goldCost: 14,
      roofColor: '#4f9946',
      trimColor: '#2f6129',
      bannerColor: '#ff96b0',
      bonusLabel: '+7 bahagia · asri',
      bonusStat: 7,
      hotkey: '',
      happinessBonus: 7,
    },
    fountain: {
      kind: 'fountain',
      baseName: 'Air Mancur',
      name: `Mancur ${pickSuffix()}`,
      description: 'Air mancur marmer berkilau untuk pusat alun-alun.',
      cost: { wood: 4, stone: 18, food: 0, gold: 1 },
      goldCost: 30,
      roofColor: '#569ec2',
      trimColor: '#31627a',
      bannerColor: '#d9f4ff',
      bonusLabel: '+9 bahagia · +4 suci',
      bonusStat: 9,
      hotkey: '',
      happinessBonus: 9,
      pietyBonus: 4,
    },
    statue: {
      kind: 'statue',
      baseName: 'Patung Pahlawan',
      name: `Patung ${pickSuffix()}`,
      description: 'Mengenang jasa Ksatria & menambah wibawa kerajaan.',
      cost: { wood: 4, stone: 20, food: 0, gold: 2 },
      goldCost: 36,
      roofColor: '#9c9890',
      trimColor: '#5c5852',
      bannerColor: '#ebc452',
      bonusLabel: '+6 loyalitas · +5 suci',
      bonusStat: 6,
      hotkey: '',
      loyaltyBonus: 6,
      pietyBonus: 5,
    },
    monument: {
      kind: 'monument',
      baseName: 'Monumen Raja',
      name: `Obelisk ${pickSuffix()}`,
      description: 'Tugu emas megah simbol kejayaan abadi kerajaanmu!',
      cost: { wood: 14, stone: 42, food: 0, gold: 8 },
      goldCost: 140,
      roofColor: '#d6a42b',
      trimColor: '#826113',
      bannerColor: '#fff0a6',
      bonusLabel: '+14 loyalitas · +8 bahagia · +8 suci',
      bonusStat: 14,
      hotkey: '',
      loyaltyBonus: 14,
      happinessBonus: 8,
      pietyBonus: 8,
    },
  };
}

const COMPOUND_TITLES: Partial<Record<string, string>> = {
  'house+market': 'Wisma Niaga',
  'house+farm': 'Rumah Tani',
  'house+lumber': 'Pondok Kayu',
  'house+quarry': 'Wisma Batu',
  'house+smithy': 'Rumah Pandai',
  'house+tower': 'Gardu Hunian',
  'market+smithy': 'Pasar Besi',
  'market+farm': 'Pasar Panen',
  'palace+temple': 'Katedral Agung',
  'palace+barracks': 'Benteng Raja',
  'guild+inn': 'Balai Pengembara',
  'library+temple': 'Akademi Suci',
  'barracks+tower': 'Menara Perisai',
  'hall+market': 'Alun-alun Niaga',
  'bakery+windmill': 'Pabrik Gandum',
  'alchemy+library': 'Menara Sihir',
  'alchemy+temple': 'Biara Cahaya',
  'fountain+garden': 'Taman Firdaus',
  'bank+market': 'Bursa Emas',
  'bastion+barracks': 'Kastel Besi',
};

export function fuseBuildingWithNeighbor(
  bp: BuildingBlueprint,
  neighbor: BuildingInstance,
): {
  name: string;
  bonusLabel: string;
  compoundTag: string;
  secondaryRoofColor: string;
} {
  const pair = [bp.kind, neighbor.kind].sort().join('+');
  const baseFirst = bp.baseName.split(' ')[0];
  const neighborFirst = neighbor.name.split(' ')[0];
  const title = COMPOUND_TITLES[pair] ?? `${baseFirst}-${neighborFirst}`;
  return {
    name: `${title} (Gabungan)`,
    bonusLabel: `${bp.bonusLabel} · sinergi ${neighbor.name.split(' ')[0]}`,
    compoundTag: `${bp.kind}+${neighbor.kind}`,
    secondaryRoofColor: neighbor.roofColor,
  };
}

const TOOL_PREFIXES: Record<Rarity, readonly string[]> = {
  Biasa: ['Sederhana', 'Kayu', 'Klasik', 'Mantap'],
  Unggul: ['Tajam', 'Besi', 'Kukuh', 'Sigap'],
  Langka: ['Gema', 'Perak', 'Zamrud', 'Angin'],
  Leluhur: ['Surya', 'Kencana', 'Mahkota', 'Fajar'],
};

const TOOL_BASE_NAMES: Record<'axe' | 'pickaxe' | 'hoe' | 'sword', string> = {
  axe: 'Kapak',
  pickaxe: 'Beliung',
  hoe: 'Cangkul',
  sword: 'Pedang',
};

const RARITY_COLORS: Record<Rarity, { blade: string; handle: string }> = {
  Biasa: { blade: '#9aa0a6', handle: '#7a5230' },
  Unggul: { blade: '#c6d0d9', handle: '#694022' },
  Langka: { blade: '#4fa38c', handle: '#4b3120' },
  Leluhur: { blade: '#e0a932', handle: '#6b2824' },
};

export function generateProceduralTool(
  rng: () => number,
  forcedKind?: 'axe' | 'pickaxe' | 'hoe' | 'sword',
  luckBoost = 0,
): ProceduralTool {
  const kinds: Array<'axe' | 'pickaxe' | 'hoe' | 'sword'> = ['axe', 'pickaxe', 'hoe', 'sword'];
  const kind = forcedKind ?? pick(rng, kinds);

  const roll = rng() + luckBoost;
  let rarity: Rarity = 'Biasa';
  let powerBase = 1;
  let bonusChance = 0.10;
  if (roll > 0.92) { rarity = 'Leluhur'; powerBase = 4; bonusChance = 0.45; }
  else if (roll > 0.72) { rarity = 'Langka'; powerBase = 3; bonusChance = 0.32; }
  else if (roll > 0.40) { rarity = 'Unggul'; powerBase = 2; bonusChance = 0.20; }

  const prefix = pick(rng, TOOL_PREFIXES[rarity]);
  const bonusMap: Record<'axe' | 'pickaxe' | 'hoe' | 'sword', ResourceKey | 'coins'> = {
    axe: rng() < 0.7 ? 'wood' : 'coins',
    pickaxe: rng() < 0.5 ? 'gold' : 'stone',
    hoe: rng() < 0.75 ? 'food' : 'coins',
    sword: 'coins',
  };
  const bonusResource = bonusMap[kind];
  const bonusLabel =
    bonusResource === 'coins' ? 'Koin ekstra'
      : bonusResource === 'gold' ? 'Emas'
        : bonusResource === 'wood' ? 'Kayu'
          : bonusResource === 'stone' ? 'Batu'
            : 'Pangan';

  const colors = RARITY_COLORS[rarity];
  return {
    id: `tool_${Math.floor(rng() * 1e9).toString(36)}`,
    kind,
    name: `${TOOL_BASE_NAMES[kind]} ${prefix}`,
    rarity,
    color: colors.blade,
    handleColor: colors.handle,
    power: powerBase,
    bonusResource,
    bonusChance: +bonusChance.toFixed(2),
    affixLabel: `Daya ${powerBase} · +${Math.round(bonusChance * 100)}% ${bonusLabel}`,
  };
}

export function generateStarterTools(seedNum: number): ProceduralTool[] {
  const rng = mulberry32(seedNum ^ 0x51a7b3);
  return [
    { ...generateProceduralTool(rng, 'axe', 0.15), id: 'starter_axe' },
    { ...generateProceduralTool(rng, 'pickaxe', 0.15), id: 'starter_pickaxe' },
    { ...generateProceduralTool(rng, 'hoe', 0.15), id: 'starter_hoe' },
  ];
}

const FIRST_NAMES = [
  'Bima', 'Sari', 'Raka', 'Nila', 'Tegar', 'Dara', 'Gema', 'Wulan',
  'Arga', 'Laras', 'Satria', 'Mawar', 'Fajar', 'Kirana', 'Panji', 'Tia',
  'Damian', 'Lestari', 'Senja', 'Jaka', 'Sinta', 'Bayu', 'Intan', 'Reno',
  'Puspita', 'Adi', 'Rani', 'Galih', 'Maya', 'Hadi', 'Surya', 'Karsa',
];

const LAST_NAMES = [
  'Rimba', 'Besi', 'Ombak', 'Angin', 'Lembayung', 'Kencana', 'Batu',
  'Kayu', 'Fajar', 'Surya', 'Daun', 'Lembah', 'Cahaya', 'Padi', 'Karang',
  'Tembaga', 'Zamrud', 'Langit', 'Selatan', 'Utara', 'Baja', 'Pesisir',
];

export const ALL_ABILITIES: Array<NpcAbility> = [
  { id: 'swift_hands', name: 'Tangan Cepat', effectText: '+35% kecepatan panen', color: '#ff7034' },
  { id: 'golden_eye', name: 'Mata Emas', effectText: '+28% peluang emas', color: '#ffca28' },
  { id: 'merchant_tongue', name: 'Lidah Niaga', effectText: '+22% harga jual pasar', color: '#f0428e' },
  { id: 'sharp_memory', name: 'Ingatan Tajam', effectText: 'Memori kuat & mudah akrab', color: '#2cb5ff' },
  { id: 'light_step', name: 'Langkah Ringan', effectText: '+30% kecepatan jalan', color: '#28d18c' },
  { id: 'storyteller', name: 'Juru Kisah', effectText: 'Menghibur warga sekitar', color: '#b462ff' },
  { id: 'weatherproof', name: 'Tahan Badai', effectText: 'Tetap gesit saat cuaca buruk', color: '#1fd6e8' },
  { id: 'iron_will', name: 'Tekad Besi', effectText: 'Energi berkurang lebih lambat', color: '#9ca8b8' },
  { id: 'green_thumb', name: 'Tangan Subur', effectText: '+40% hasil pangan', color: '#5be03f' },
  { id: 'curious_mind', name: 'Jiwa Pengembara', effectText: 'Menjelajah lebih jauh', color: '#ff962e' },
  { id: 'steady_shield', name: 'Perisai Teguh', effectText: 'Efektif menghalau pengganggu & kudeta', color: '#4287ff' },
  { id: 'master_builder', name: 'Tukang Cekatan', effectText: 'Suka mendirikan rumah & jalan', color: '#e69f45' },
  { id: 'sacred_aura', name: 'Aura Suci', effectText: 'Menambah kesucian & loyalitas', color: '#ffe55c' },
  { id: 'royal_grace', name: 'Wibawa Istana', effectText: 'Menenangkan rakyat sekitar', color: '#ff527d' },
];

const ROLE_COLORS: Record<NpcRole, { tunic: string; hat: string }> = {
  Penebang: { tunic: '#7d4f2e', hat: '#54341e' },
  Penambang: { tunic: '#57626b', hat: '#363d42' },
  Petani: { tunic: '#688c3c', hat: '#c9a653' },
  Pedagang: { tunic: '#9e3f44', hat: '#d49a2a' },
  Pengrajin: { tunic: '#3e6e78', hat: '#26464d' },
  Penjelajah: { tunic: '#63537d', hat: '#3f3452' },
  Penjaga: { tunic: '#2c466e', hat: '#9aa4ad' },
  Saudagar: { tunic: '#b04e23', hat: '#ebd07c' },
  Petualang: { tunic: '#2f6c78', hat: '#6b4125' },
  Pendeta: { tunic: '#ebe3ce', hat: '#d6a938' },
  Ksatria: { tunic: '#8c2d2d', hat: '#d6b447' },
  Maid: { tunic: '#3b4252', hat: '#f2efe6' },
  Penyair: { tunic: '#7a4575', hat: '#d9b54a' },
  Putri: { tunic: '#b84266', hat: '#f0c756' },
};

const SKIN_TONES = ['#e8c3a0', '#dca97e', '#c68d60', '#b3794e', '#f0cfb2'];
const HAIR_COLORS = ['#2b1e16', '#4a3122', '#6b472d', '#1f1d1b', '#523c2d'];

export function getWealthTier(coins: number): 'poor' | 'normal' | 'rich' {
  if (coins >= 55) return 'rich';
  if (coins >= 22) return 'normal';
  return 'poor';
}

const MAGIC_STYLES: MagicPatternStyle[] = ['star', 'polygon', 'spiral', 'petals', 'runic', 'orbit_shards'];
const PROJ_STYLES: SpellProjectileStyle[] = ['orb', 'bolt', 'crescent', 'ring_wave', 'shard'];
const MAGIC_SECONDARY_PALETTE = ['#ffffff', '#ffe999', '#9cf6ff', '#f7b3ff', '#b5ffbe', '#ffbe9c'];

const MAGIC_PATTERN_LABELS: Record<MagicPatternStyle, string> = {
  star: 'Bintang',
  polygon: 'Segi',
  spiral: 'Spiral',
  petals: 'Kelopak',
  runic: 'Rune',
  orbit_shards: 'Pecahan',
};

export const RARE_ROLES: Record<RareRoleId, RareRoleInfo> = {
  pengintai: {
    id: 'pengintai',
    name: 'Pengintai Bayangan',
    badge: 'Pengintai',
    powerText: 'Membuka peta jauh, lari +40%, deteksi musuh jauh & temukan harta tersembunyi.',
    color: '#0ea5e9',
    bagCap: 6,
    wanderRadius: 28,
    speedMult: 1.4,
  },
  pengembara: {
    id: 'pengembara',
    name: 'Pengembara Cakrawala',
    badge: 'Pengembara',
    powerText: 'Mengembara sangat jauh lintas bioma & pulang membawa harta langka bernilai tinggi.',
    color: '#ea580c',
    bagCap: 8,
    wanderRadius: 40,
    speedMult: 1.28,
  },
  kantong_tak_terbatas: {
    id: 'kantong_tak_terbatas',
    name: 'Pembawa Kantong Tanpa Batas',
    badge: 'Kantong 20',
    powerText: 'Kapasitas kantong hingga 20 item! Mengangkut panen & hasil pancing dalam jumlah raksasa.',
    color: '#ca8a04',
    bagCap: 20,
    wanderRadius: 16,
    speedMult: 1.05,
  },
  komandan_regu: {
    id: 'komandan_regu',
    name: 'Komandan Regu',
    badge: 'Komandan',
    powerText: 'Ahli strategi tim! Rekan satu regu mendapat +30% serangan & pertahanan ekstra.',
    color: '#7c3aed',
    bagCap: 6,
    wanderRadius: 20,
    speedMult: 1.16,
  },
  raja_kail: {
    id: 'raja_kail',
    name: 'Kaisar Kail Emas',
    badge: 'Kail Emas',
    powerText: 'Memancing jauh lebih cepat & sering membawa ikan segar lebih banyak.',
    color: '#0d9488',
    bagCap: 8,
    wanderRadius: 22,
    speedMult: 1.1,
  },
  alkemis_fajar: {
    id: 'alkemis_fajar',
    name: 'Alkemis Fajar',
    badge: 'Alkemis',
    powerText: 'Mampu mengubah sumber daya menjadi Emas murni & memulihkan energi warga sekitar.',
    color: '#e11d48',
    bagCap: 7,
    wanderRadius: 16,
    speedMult: 1.15,
  },
  pandai_bintang: {
    id: 'pandai_bintang',
    name: 'Penempa Bintang',
    badge: 'Bintang',
    powerText: 'Hasil panen sumber daya 2× lipat, cepat membangun rumah & meningkatkan loyalitas.',
    color: '#d97706',
    bagCap: 9,
    wanderRadius: 15,
    speedMult: 1.12,
  },
};

export const RARE_ROLE_LIST: RareRoleInfo[] = Object.values(RARE_ROLES);

export function rollRareRole(rng: () => number, chance = 0.14): RareRoleInfo | null {
  if (rng() > chance) return null;
  return pick(rng, RARE_ROLE_LIST);
}

export function getXpForNextLevel(_level: number): number {
  return 100;
}

const ITEM_NAMES: Record<NpcItemSlot, Record<NpcItem['rarity'], string[]>> = {
  weapon: {
    biasa: ['Belati Besi', 'Tombak Kayu', 'Kapak Kerja', 'Tongkat Latih'],
    langka: ['Pedang Baja', 'Busur Rimba', 'Palung Perunggu', 'Tombak Angin'],
    epik: ['Pedang Surya', 'Gada Titan', 'Tongkat Bintang', 'Sabit Naga'],
  },
  armor: {
    biasa: ['Rompi Kulit', 'Jubah Kain', 'Topi Besi', 'Jaket Tebal'],
    langka: ['Zirah Rantai', 'Jubah Pelindung', 'Perisai Elang', 'Mantel Badai'],
    epik: ['Zirah Emas', 'Jubah Aurora', 'Perisai Purba', 'Mantel Mahkota'],
  },
  charm: {
    biasa: ['Cincin Tembaga', 'Gelang Kayu', 'Lencana Desa', 'Kalung Batu'],
    langka: ['Jimat Fajar', 'Cincin Perak', 'Bros Penjaga', 'Liontin Ombak'],
    epik: ['Relik Raja', 'Mutiara Cahaya', 'Cincin Abadi', 'Lambang Legenda'],
  },
};

const NPC_ITEM_RARITY_COLORS: Record<NpcItem['rarity'], string> = {
  biasa: '#64748b',
  langka: '#2563eb',
  epik: '#d97706',
};

export function rollNpcItem(
  rng: () => number,
  rarity: NpcItem['rarity'],
  forcedSlot?: NpcItemSlot,
  source?: string,
): NpcItem {
  const slots: NpcItemSlot[] = ['weapon', 'armor', 'charm'];
  const slot = forcedSlot ?? pick(rng, slots);
  const name = pick(rng, ITEM_NAMES[slot][rarity]);
  const tierMult = rarity === 'epik' ? 3 : rarity === 'langka' ? 2 : 1;
  return {
    id: `itm_${Math.floor(rng() * 1e9).toString(36)}`,
    name,
    slot,
    rarity,
    atkBonus: slot === 'weapon' ? tierMult : slot === 'charm' && rarity === 'epik' ? 1 : 0,
    hpBonus: slot === 'armor' ? tierMult * 3 : slot === 'charm' ? tierMult : 0,
    speedBonus: slot === 'charm' ? +(0.08 * tierMult).toFixed(2) : slot === 'weapon' && rarity === 'epik' ? 0.08 : 0,
    color: NPC_ITEM_RARITY_COLORS[rarity],
    source,
  };
}

export function getNpcItemBonuses(npc: NpcEntity): { atk: number; hp: number; speed: number } {
  const items = npc.items ?? [];
  let atk = 0;
  let hp = 0;
  let speed = 0;
  for (const it of items) {
    atk += it.atkBonus || 0;
    hp += it.hpBonus || 0;
    speed += it.speedBonus || 0;
  }
  return { atk, hp, speed };
}

export function rollNewNpcSkill(rng: () => number, npc: NpcEntity): NpcAbility | null {
  const owned = new Set(npc.abilities.map((a) => a.id));
  const pool = ALL_ABILITIES.filter((a) => !owned.has(a.id));
  if (pool.length === 0) return null;
  return pick(rng, pool);
}

export function createEmptyNpcStats(): NpcStats {
  return {
    monstersSlain: 0,
    bossesSlain: 0,
    enemiesRepelled: 0,
    tradesDone: 0,
    resourcesGathered: 0,
    buildingsBuilt: 0,
    spellsCast: 0,
    socialChats: 0,
    prayersDone: 0,
    fishCaught: 0,
    jackpots: 0,
    rescuesDone: 0,
  };
}

export function generateMagicPattern(rng: () => number, primaryColor: string, role?: NpcRole): MagicPattern {
  const style = pick(rng, MAGIC_STYLES);
  const projectileStyle =
    role === 'Pendeta' ? 'ring_wave'
      : role === 'Petualang' ? pick(rng, ['crescent', 'bolt', 'shard'] as SpellProjectileStyle[])
        : role === 'Ksatria' || role === 'Penjaga' ? pick(rng, ['crescent', 'ring_wave'] as SpellProjectileStyle[])
          : pick(rng, PROJ_STYLES);
  const sides = Math.floor(randRange(rng, 3, 9));
  const rings = Math.floor(randRange(rng, 1, 4));
  const spokeCount = Math.floor(randRange(rng, 4, 13));
  const spinDir: 1 | -1 = rng() < 0.5 ? 1 : -1;
  const pulseSpeed = +(randRange(rng, 2.1, 4.8)).toFixed(2);
  const secondaryColor = pick(rng, MAGIC_SECONDARY_PALETTE);
  return {
    seed: Math.floor(rng() * 1e6),
    style,
    sides,
    rings,
    spokeCount,
    spinDir,
    pulseSpeed,
    primaryColor,
    secondaryColor,
    projectileStyle,
    label: `${MAGIC_PATTERN_LABELS[style]} ${sides}`,
  };
}

export function computeNpcTitle(npc: NpcEntity): { title: string; tier: NpcTitleTier; color: string } | null {
  const st = npc.stats;
  if (!st) return null;

  if ((st.bossesSlain ?? 0) >= 1) {
    return { title: 'Pembunuh Bos', tier: 'legend', color: '#dc2626' };
  }
  if (st.monstersSlain >= 3 || (npc.items?.some((i) => i.rarity === 'epik') && npc.abilities.length >= 3)) {
    return { title: 'Pahlawan Kota', tier: 'legend', color: '#f5b82e' };
  }
  if (st.spellsCast >= 5 || (npc.role === 'Pendeta' && st.prayersDone >= 3)) {
    return { title: 'Penyihir Agung', tier: 'legend', color: '#a878ff' };
  }
  if (npc.abilities.length >= 4 || (npc.items?.length ?? 0) >= 3) {
    return { title: 'Ahli Tempa & Skill', tier: 'hero', color: '#ea580c' };
  }
  if (st.monstersSlain >= 1) {
    return { title: 'Pembasmi Monster', tier: 'hero', color: '#e66c40' };
  }
  if (st.enemiesRepelled >= 2) {
    return { title: 'Perisai Takhta', tier: 'hero', color: '#4d92cc' };
  }
  if (st.tradesDone >= 5 || npc.tradesCount >= 5) {
    return { title: 'Saudagar Agung', tier: 'hero', color: '#d49a24' };
  }
  if (st.buildingsBuilt >= 2) {
    return { title: 'Arsitek Rakyat', tier: 'hero', color: '#7a9e43' };
  }
  if (st.resourcesGathered >= 8) {
    return { title: 'Pekerja Teladan', tier: 'notable', color: '#8f6b40' };
  }
  if (st.tradesDone >= 2 || npc.tradesCount >= 2 || npc.coins >= 85) {
    return { title: 'Pedagang Ulung', tier: 'notable', color: '#c48f23' };
  }
  if (st.socialChats >= 3) {
    return { title: 'Juru Bicara', tier: 'notable', color: '#b8688c' };
  }
  if (st.enemiesRepelled >= 1) {
    return { title: 'Penjaga Pemberani', tier: 'notable', color: '#4e78a6' };
  }
  return null;
}

export function getRoleMaxHp(role: NpcRole): number {
  if (role === 'Ksatria') return 18;
  if (role === 'Penjaga' || role === 'Petualang') return 14;
  if (role === 'Putri') return 16;
  if (role === 'Pendeta') return 11;
  return 10;
}

export function createProceduralNpc(
  rng: () => number,
  x: number,
  y: number,
  forcedRole?: NpcRole,
  day = 1,
  isVisitor = false,
): NpcEntity {
  const roles: NpcRole[] = ['Penebang', 'Penambang', 'Petani', 'Pedagang', 'Pengrajin', 'Penjelajah', 'Penjaga', 'Petualang', 'Pendeta'];
  const role = forcedRole ?? pick(rng, roles);
  const rc = ROLE_COLORS[role];

  const pool = [...ALL_ABILITIES];
  const count = rng() < 0.35 ? 3 : 2;
  const abilities: NpcAbility[] = [];
  if (role === 'Penjaga' || role === 'Ksatria') {
    const idx = pool.findIndex((a) => a.id === 'steady_shield');
    if (idx >= 0) abilities.push(pool.splice(idx, 1)[0]);
  } else if (role === 'Pendeta') {
    const idx = pool.findIndex((a) => a.id === 'sacred_aura');
    if (idx >= 0) abilities.push(pool.splice(idx, 1)[0]);
  } else if (role === 'Putri') {
    const idx = pool.findIndex((a) => a.id === 'royal_grace');
    if (idx >= 0) abilities.push(pool.splice(idx, 1)[0]);
  } else if (role === 'Penyair') {
    const idx = pool.findIndex((a) => a.id === 'storyteller');
    if (idx >= 0) abilities.push(pool.splice(idx, 1)[0]);
  }
  while (abilities.length < count && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length);
    abilities.push(pool.splice(idx, 1)[0]);
  }

  const rareRole =
    isVisitor || role === 'Putri' || role === 'Maid' || role === 'Penyair'
      ? null
      : rollRareRole(rng, 0.14);

  const starterItems: NpcItem[] = [];
  const isFighterRole = role === 'Ksatria' || role === 'Penjaga' || role === 'Petualang';
  starterItems.push(rollNpcItem(rng, isFighterRole && rng() < 0.35 ? 'langka' : 'biasa', isFighterRole ? 'weapon' : 'charm', 'Perlengkapan Awal'));
  if (isFighterRole || role === 'Putri' || rareRole) {
    starterItems.push(rollNpcItem(rng, rareRole ? 'langka' : 'biasa', 'armor', 'Perlengkapan Awal'));
  }
  const itemHpBonus = starterItems.reduce((s, it) => s + it.hpBonus, 0);
  const itemSpeedBonus = starterItems.reduce((s, it) => s + it.speedBonus, 0);

  const speedBonus = (abilities.some((a) => a.id === 'light_step') ? 1.3 : 1) * (rareRole?.speedMult ?? 1) + itemSpeedBonus;
  const baseSpeed = randRange(rng, role === 'Ksatria' || role === 'Penjaga' ? 1.85 : 1.55, 2.05) * speedBonus;
  const name =
    role === 'Putri'
      ? `Putri ${pick(rng, ['Kirana', 'Laras', 'Puspita', 'Cahaya', 'Lestari'])}`
      : `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;

  // Varied starting wealth so citizens naturally span miskin / normal / kaya!
  const startCoins =
    role === 'Saudagar' || role === 'Putri' ? Math.round(randRange(rng, 60, 95))
      : role === 'Pedagang' || role === 'Ksatria' ? Math.round(randRange(rng, 45, 72))
        : role === 'Petualang' ? Math.round(randRange(rng, 25, 58))
          : Math.round(randRange(rng, 8, 62));

  return {
    id: `npc_${Math.floor(rng() * 1e9).toString(36)}_${Math.floor(rng() * 999)}`,
    name,
    role,
    x,
    y,
    targetX: x,
    targetY: y,
    targetTile: null,
    targetNpcId: null,
    targetEnemyId: null,
    targetBuildingId: null,
    speed: +baseSpeed.toFixed(2),
    skinColor: pick(rng, SKIN_TONES),
    tunicColor: rc.tunic,
    hatColor: rc.hat,
    hairColor: pick(rng, HAIR_COLORS),
    abilities,
    energy: Math.round(randRange(rng, 70, 100)),
    happiness: Math.round(randRange(rng, 68, 92)),
    coins: startCoins,
    bag: { wood: 0, stone: 0, food: 0, gold: 0 },
    intent: isVisitor ? 'visit_market' : role === 'Penjaga' || role === 'Ksatria' ? 'patrol' : 'idle',
    intentLabel:
      isVisitor ? 'Menuju Pasar'
        : role === 'Penjaga' || role === 'Ksatria' ? 'Berpatroli'
          : role === 'Pendeta' ? 'Berdoa & menyapa'
            : role === 'Petualang' ? 'Mencari harta & reruntuhan'
              : role === 'Maid' ? 'Melayani istana'
                : role === 'Penyair' ? 'Menyanyikan syair'
                  : role === 'Putri' ? 'Memantau rakyat'
                    : 'Mengamati sekitar',
    actionTimer: randRange(rng, 0.3, 1.5),
    socialCooldown: randRange(rng, 2, 6),
    buildCooldown: randRange(rng, 16, 36),
    visitTimer: isVisitor ? 42 : undefined,
    isVisitor,
    localProtocol: 'inherit',
    assignedJob: 'auto',
    bubble: null,
    walkPhase: rng() * Math.PI * 2,
    facing: rng() < 0.5 ? -1 : 1,
    hitFlash: 0,
    squash: 0,
    memories: [
      {
        id: `mem_birth_${Math.floor(rng() * 1e6)}`,
        day,
        kind: role === 'Putri' || role === 'Maid' || role === 'Penyair' || role === 'Ksatria' ? 'istana' : 'event',
        summary: rareRole
          ? `Terlahir dengan peran langka: ${rareRole.name}!`
          : isVisitor ? 'Datang dari negeri seberang untuk berdagang.' : `Tiba di kerajaan sebagai ${role.toLowerCase()}.`,
        sentiment: rareRole ? 3 : 1,
      },
    ],
    relationships: {},
    recentThought:
      rareRole ? `Kekuatan ${rareRole.name} mengalir dalam diriku!`
        : role === 'Putri' ? 'Semoga rakyat selalu damai dan sejahtera.'
          : role === 'Maid' ? 'Teh hangat dan ruangan bersih siap untuk Yang Mulia.'
            : role === 'Penyair' ? 'Aku sedang menyusun balada baru tentang kerajaan ini!'
              : role === 'Ksatria' ? 'Singgasana harus selalu aman dari ancaman kudeta.'
                : role === 'Pendeta' ? 'Berkah Kerajaan Suci menenangkan hati warga.'
                  : role === 'Petualang' ? 'Penasaran ada reruntuhan apa di ujung peta!'
                    : 'Hari yang cerah untuk membangun kerajaan.',
    tradesCount: 0,
    magicPattern: generateMagicPattern(rng, rareRole?.color ?? abilities[0]?.color ?? rc.tunic, role),
    stats: createEmptyNpcStats(),
    talkTimer: 0,
    buffTimer: 0,
    saluteTimer: 0,
    hp: getRoleMaxHp(role) + (rareRole ? 4 : 0) + itemHpBonus,
    maxHp: getRoleMaxHp(role) + (rareRole ? 4 : 0) + itemHpBonus,
    insideBuildingId: null,
    insideTimer: 0,
    attackedCooldown: 0,
    attackCooldown: 0,
    rareRole,
    bagCap: rareRole?.bagCap ?? 4,
    orderedByKing: false,
    royalSplitToggle: false,
    fishingTimer: 0,
    fishingWaterTile: null,
    items: starterItems,
    squadId: null,
    squadName: null,
    squadRole: 'solo',
    combatMode: 'auto',
    isDowned: false,
    downedBy: null,
    carriedByNpcId: null,
    carryingNpcId: null,
    retreatCooldown: 0,
  };
}

export function createRoyalCourt(rng: () => number, day = 1): NpcEntity[] {
  const princess = createProceduralNpc(rng, 0, -2.0, 'Putri', day);
  princess.bubble = { text: 'Selamat datang di Singgasana, Paduka!', topic: 'royal', ttl: 6, maxTtl: 6 };

  const maid = createProceduralNpc(rng, -2.2, -0.6, 'Maid', day);
  maid.bubble = { text: 'Teh melati hangat sudah siap.', topic: 'royal', ttl: 5.5, maxTtl: 5.5 };

  const poet = createProceduralNpc(rng, 2.3, -0.5, 'Penyair', day);
  poet.bubble = { text: '♫ Di bawah surya, takhta bersemi...', topic: 'chat', ttl: 6.5, maxTtl: 6.5 };

  const knight1 = createProceduralNpc(rng, -1.7, 1.3, 'Ksatria', day);
  knight1.bubble = { text: 'Ruang singgasana aman, Paduka!', topic: 'guard', ttl: 5, maxTtl: 5 };

  const knight2 = createProceduralNpc(rng, 1.7, 1.3, 'Ksatria', day);

  return [princess, maid, poet, knight1, knight2];
}

export const BOSS_KINDS: EnemyKind[] = ['ogre_boss', 'dragon_whelp', 'lich_king', 'titan_golem'];

export function createLowThreatEnemy(rng: () => number, x: number, y: number, forcedKind?: EnemyKind): EnemyEntity {
  const kinds: EnemyKind[] = ['slime', 'goblin', 'thief'];
  const kind = forcedKind ?? pick(rng, kinds);
  const spec: Record<
    EnemyKind,
    {
      name: string;
      hp: number;
      speed: number;
      color: string;
      isMonster: boolean;
      isBoss?: boolean;
      bossTitle?: string;
      xpReward: number;
      coinReward: number;
      damage: number;
      radius: number;
      line: string;
    }
  > = {
    slime: { name: 'Slime Rimba', hp: 3, speed: 0.72, color: '#4cb057', isMonster: true, xpReward: 16, coinReward: 8, damage: 1, radius: 0.7, line: 'Bloop... menjauhi obor!' },
    goblin: { name: 'Goblin Gua', hp: 5, speed: 0.95, color: '#7a9e43', isMonster: true, xpReward: 24, coinReward: 11, damage: 2, radius: 0.72, line: 'Hihi, hutan ini milik kami!' },
    thief: { name: 'Pencuri Receh', hp: 3, speed: 1.05, color: '#6b4c5e', isMonster: false, xpReward: 16, coinReward: 5, damage: 1, radius: 0.7, line: 'Cuma mau intip stok!' },
    rebel: { name: 'Pemberontak', hp: 4, speed: 0.95, color: '#a83a32', isMonster: false, xpReward: 20, coinReward: 6, damage: 2, radius: 0.72, line: 'Gulingkan takhta yang lalim!' },
    wolf: { name: 'Serigala Malam', hp: 6, speed: 1.25, color: '#4e5563', isMonster: true, xpReward: 30, coinReward: 14, damage: 2, radius: 0.78, line: 'Auuu... bau petualang!' },
    golem: { name: 'Golem Batu', hp: 10, speed: 0.56, color: '#6d757a', isMonster: true, xpReward: 50, coinReward: 20, damage: 3, radius: 0.88, line: 'Grrum... tanah bergetar.' },
    wraith: { name: 'Roh Bayangan', hp: 6, speed: 1.12, color: '#5c4d8f', isMonster: true, xpReward: 36, coinReward: 16, damage: 3, radius: 0.76, line: 'Kegelapan memanggil...' },
    ogre_boss: {
      name: 'Raja Ogre Rimba',
      hp: 145,
      speed: 0.62,
      color: '#8c4a27',
      isMonster: true,
      isBoss: true,
      bossTitle: 'BOS RIMBA',
      xpReward: 220,
      coinReward: 95,
      damage: 4,
      radius: 1.2,
      line: 'ROAAR! Siapa berani mengganggu wilayahku?!',
    },
    dragon_whelp: {
      name: 'Naga Bara Muda',
      hp: 185,
      speed: 0.84,
      color: '#c9382b',
      isMonster: true,
      isBoss: true,
      bossTitle: 'BOS API',
      xpReward: 280,
      coinReward: 120,
      damage: 5,
      radius: 1.3,
      line: 'Api kuno akan melahap desa kalian!',
    },
    lich_king: {
      name: 'Raja Lich Kegelapan',
      hp: 165,
      speed: 0.72,
      color: '#5b21b6',
      isMonster: true,
      isBoss: true,
      bossTitle: 'BOS BAYANGAN',
      xpReward: 320,
      coinReward: 135,
      damage: 5,
      radius: 1.22,
      line: 'Tunduklah di hadapan penguasa abadi!',
    },
    titan_golem: {
      name: 'Titan Golem Purba',
      hp: 260,
      speed: 0.48,
      color: '#475569',
      isMonster: true,
      isBoss: true,
      bossTitle: 'BOS TITAN',
      xpReward: 400,
      coinReward: 175,
      damage: 6,
      radius: 1.4,
      line: 'BUMI RETAK... HANCURKAN PENYUSUP!',
    },
  };
  const s = spec[kind];
  return {
    id: `${s.isBoss ? 'boss' : 'enm'}_${Math.floor(rng() * 1e9).toString(36)}`,
    name: s.name,
    kind,
    isMonster: s.isMonster,
    isBoss: Boolean(s.isBoss),
    bossTitle: s.bossTitle,
    xpReward: s.xpReward,
    coinReward: s.coinReward,
    damage: s.damage,
    radius: s.radius,
    x,
    y,
    targetX: x,
    targetY: y,
    hp: s.hp,
    maxHp: s.hp,
    speed: s.speed,
    color: s.color,
    hitFlash: 0,
    squash: 0,
    bobPhase: rng() * Math.PI * 2,
    actionCooldown: s.isBoss ? 1.8 : 2,
    fleeing: false,
    bubble: {
      text: s.line,
      topic: s.isBoss ? 'event' : 'mood',
      ttl: s.isBoss ? 5.5 : 4.0,
      maxTtl: s.isBoss ? 5.5 : 4.0,
    },
  };
}

export function createWildMonster(rng: () => number, x: number, y: number): EnemyEntity {
  const pool: EnemyKind[] = ['slime', 'goblin', 'wolf', 'wolf', 'golem', 'wraith'];
  return createLowThreatEnemy(rng, x, y, pick(rng, pool));
}

export function createBossMonster(rng: () => number, x: number, y: number, forcedKind?: EnemyKind): EnemyEntity {
  const kind = forcedKind && BOSS_KINDS.includes(forcedKind) ? forcedKind : pick(rng, BOSS_KINDS);
  return createLowThreatEnemy(rng, x, y, kind);
}

export function relationshipLabel(score: number): string {
  if (score >= 45) return 'Sahabat Erat';
  if (score >= 18) return 'Teman';
  if (score >= -10) return 'Kenalan';
  if (score >= -35) return 'Kurang Akrab';
  return 'Berselisih';
}

export function createInitialMarket(seedNum: number): Record<ResourceKey, MarketItem> {
  const rng = mulberry32(seedNum ^ 0x2277aa);
  const mk = (key: ResourceKey, name: string, basePrice: number, supply: number, demand: number): MarketItem => {
    const startPrice = +(basePrice * (0.94 + rng() * 0.14)).toFixed(1);
    return {
      key,
      name,
      basePrice,
      price: startPrice,
      prevPrice: startPrice,
      supply,
      demand,
      eventMultiplier: 1,
      history: Array.from({ length: 18 }, (_, i) => +(startPrice + Math.sin(i * 0.5) * 0.4).toFixed(1)),
    };
  };
  return {
    wood: mk('wood', 'Kayu', 4, 48, 52),
    stone: mk('stone', 'Batu', 6, 36, 40),
    food: mk('food', 'Pangan', 5, 42, 46),
    gold: mk('gold', 'Emas', 16, 18, 22),
  };
}

export function generateProceduralEvent(
  rng: () => number,
  day: number,
  market: Record<ResourceKey, MarketItem>,
  loyalty = 75,
  government: GovernmentType = 'democracy',
  forcedKind?: EventKind,
): WorldEvent {
  const resKeys: ResourceKey[] = ['wood', 'stone', 'food', 'gold'];
  const resNames: Record<ResourceKey, string> = {
    wood: 'Kayu',
    stone: 'Batu',
    food: 'Pangan',
    gold: 'Emas',
  };
  const chosenRes = pick(rng, resKeys);
  const kinds: EventKind[] = [
    'caravan', 'harvest', 'meteor', 'storm', 'festival',
    'gold_rush', 'drought', 'wanderer', 'merchant_visit',
    'pest_raid', 'sacred_blessing', 'heroic_awakening', 'city_barrier',
    'bard_troupe', 'aurora_mist', 'royal_tournament', 'fish_migration',
    'ancient_ruins', 'timber_boom',
    'royal_tribute', 'royal_parade', 'plaza_feast', 'royal_assembly',
    'dark_eclipse', 'dark_plague', 'dark_ritual',
  ];
  // Dark political events occur more often under authoritarian rule or low loyalty
  if (government === 'authoritarian' || loyalty < 70 || rng() < 0.2) {
    kinds.push('coup_attempt', 'dark_execution', 'dark_riot');
  }
  const kind = forcedKind ?? pick(rng, kinds);

  const id = `evt_${day}_${Math.floor(rng() * 1e6).toString(36)}`;
  const caravanTitles = ['Kafilah Pesisir', 'Rombongan Saudagar', 'Kapal Dagang Utara', 'Ekspedisi Emas'];

  switch (kind) {
    case 'heroic_awakening':
      return {
        id, kind, day, duration: 36, remaining: 36,
        title: 'Kebangkitan Pahlawan!',
        description: 'Seorang warga terpilih memancarkan aura heroik & dianugerahi gelar mulia! Semangat & produksi seluruh kota melonjak.',
        weather: 'golden',
        accentColor: '#e5a922',
      };
    case 'city_barrier':
      return {
        id, kind, day, duration: 34, remaining: 34,
        title: 'Sihir Agung Pelindung Kota',
        description: 'Lingkaran sihir raksasa melingkupi seluruh kota & istana! Semua monster tertahan di luar dan seluruh warga mendapat buff.',
        weather: 'golden',
        accentColor: '#48cae4',
      };
    case 'dark_eclipse':
      return {
        id, kind, day, duration: 36, remaining: 36,
        title: 'Gerhana Gelap Gulita',
        description: 'Langit tertutup bayangan pekat! Jarak pandang menyempit, hanya obor & lentera yang menembus gelap.',
        weather: 'eclipse',
        accentColor: '#7b4fa8',
        isDark: true,
      };
    case 'dark_execution':
      return {
        id, kind, day, duration: 28, remaining: 28,
        title: 'Sidang Pemenggalan Publik',
        description: 'Seorang warga dituduh berkhianat melawan takhta. Putuskan hukuman di panel Titah: penggal atau ampuni!',
        weather: 'blood_moon',
        accentColor: '#9e2626',
        isDark: true,
      };
    case 'dark_plague':
      return {
        id, kind, day, duration: 34, remaining: 34,
        title: 'Wabah Bayangan',
        description: 'Kabut suram melemahkan warga & menguras pangan. Harga Pangan melonjak sampai Pendeta & tabib menenangkan.',
        affectedResource: 'food',
        demandDelta: 24,
        priceMultiplier: 1.55,
        weather: 'fog',
        accentColor: '#566957',
        isDark: true,
      };
    case 'dark_riot':
      return {
        id, kind, day, duration: 30, remaining: 30,
        title: 'Kerusuhan Malam',
        description: 'Sekelompok agitator memicu kekacauan di pinggiran desa di bawah bulan merah!',
        weather: 'blood_moon',
        accentColor: '#b02e2e',
        isDark: true,
      };
    case 'dark_ritual':
      return {
        id, kind, day, duration: 30, remaining: 30,
        title: 'Ritual Terlarang',
        description: 'Lingkaran sihir gelap muncul di luar desa. Biarkan demi harta & emas, atau hentikan demi kesucian!',
        affectedResource: 'gold',
        demandDelta: 18,
        priceMultiplier: 1.45,
        weather: 'eclipse',
        accentColor: '#6d358c',
        isDark: true,
      };
    case 'sacred_blessing':
      return {
        id, kind, day, duration: 38, remaining: 38,
        title: 'Berkah Kerajaan Suci',
        description: 'Utusan suci memberkahi seluruh negeri! Kebahagiaan, loyalitas & hasil pangan meningkat.',
        affectedResource: 'food',
        demandDelta: -8,
        priceMultiplier: 0.85,
        weather: 'golden',
        accentColor: '#c9a22e',
      };
    case 'coup_attempt':
      return {
        id, kind, day, duration: 32, remaining: 32,
        title: 'Percobaan Kudeta!',
        description: 'Pemberontak mencoba menggulingkan takhta! Tentukan langkahmu: tumpas, bayar damai, atau mundur ke demokrasi.',
        weather: 'blood_moon',
        accentColor: '#a63a33',
        isDark: true,
      };
    case 'caravan': {
      const surge = +(1.45 + rng() * 0.4).toFixed(2);
      return {
        id, kind, day, duration: 42, remaining: 42,
        title: `${pick(rng, caravanTitles)}`,
        description: `Permintaan ${resNames[chosenRes]} melonjak! Harga pasar naik sekitar ${Math.round((surge - 1) * 100)}%.`,
        affectedResource: chosenRes,
        demandDelta: 26,
        priceMultiplier: surge,
        weather: 'golden',
        accentColor: '#c48a23',
      };
    }
    case 'merchant_visit':
      return {
        id, kind, day, duration: 38, remaining: 38,
        title: 'Saudagar Tamu Tiba',
        description: 'Seorang saudagar keliling mampir ke pasar untuk membeli hasil bumi dan bertukar kabar.',
        affectedResource: chosenRes,
        demandDelta: 18,
        priceMultiplier: 1.28,
        weather: 'clear',
        accentColor: '#b04e23',
      };
    case 'pest_raid':
      return {
        id, kind, day, duration: 28, remaining: 28,
        title: 'Pengganggu Perbatasan',
        description: 'Beberapa makhluk iseng mendekati pinggiran desa (ancaman sangat rendah). Penjaga siap menghalau!',
        weather: 'clear',
        accentColor: '#5d8a42',
      };
    case 'harvest':
      return {
        id, kind, day, duration: 38, remaining: 38,
        title: 'Panen Raya Subur',
        description: 'Cuaca hangat membuat ladang & semak berbuah lebat. Stok Pangan naik, harga turun.',
        affectedResource: 'food',
        demandDelta: -10,
        priceMultiplier: 0.72,
        weather: 'golden',
        accentColor: '#5c9436',
      };
    case 'meteor':
      return {
        id, kind, day, duration: 30, remaining: 30,
        title: 'Jatuhan Urat Emas',
        description: 'Batu berkilau jatuh di sekitar perbatasan! Node Batu & Emas baru bermunculan.',
        affectedResource: 'gold',
        demandDelta: 12,
        priceMultiplier: 1.15,
        weather: 'meteor',
        accentColor: '#b36b24',
      };
    case 'storm':
      return {
        id, kind, day, duration: 34, remaining: 34,
        title: 'Badai Angin Lembah',
        description: 'Hujan deras melanda kerajaan. Kayu menjadi sulit dicari sehingga harganya menguat.',
        affectedResource: 'wood',
        demandDelta: 18,
        priceMultiplier: 1.38,
        weather: 'rain',
        accentColor: '#3f6e82',
      };
    case 'festival':
      return {
        id, kind, day, duration: 36, remaining: 36,
        title: 'Festival Lentera',
        description: 'Warga berkumpul merayakan kemajuan kerajaan. Interaksi sosial & kebahagiaan meningkat.',
        affectedResource: market.food.price > 5 ? 'food' : 'gold',
        demandDelta: 14,
        priceMultiplier: 1.2,
        weather: 'golden',
        accentColor: '#a63a33',
      };
    case 'gold_rush':
      return {
        id, kind, day, duration: 40, remaining: 40,
        title: 'Demam Emas',
        description: 'Kabar tambang makmur tersebar! Harga Emas melonjak dan warga berburu bijih.',
        affectedResource: 'gold',
        demandDelta: 30,
        priceMultiplier: 1.62,
        weather: 'golden',
        accentColor: '#d1981f',
      };
    case 'drought':
      return {
        id, kind, day, duration: 35, remaining: 35,
        title: 'Musim Kemarau Panjang',
        description: 'Udara kering membuat pasokan Pangan menipis dan harga Pangan melonjak.',
        affectedResource: 'food',
        demandDelta: 28,
        priceMultiplier: 1.55,
        weather: 'dust',
        accentColor: '#b06f33',
      };
    case 'wanderer':
      return {
        id, kind, day, duration: 28, remaining: 28,
        title: 'Pengembara Tiba',
        description: 'Seorang pendatang baru dengan kemampuan unik bergabung membantu kerajaan.',
        weather: 'clear',
        accentColor: '#5c4b85',
      };
    case 'bard_troupe':
      return {
        id, kind, day, duration: 36, remaining: 36,
        title: 'Rombongan Penyair Keliling',
        description: 'Para penyair memainkan lagu ceria di alun-alun! Semangat, kebahagiaan, & energi seluruh warga pulih.',
        weather: 'golden',
        accentColor: '#a855f7',
      };
    case 'aurora_mist':
      return {
        id, kind, day, duration: 34, remaining: 34,
        title: 'Kabut Aurora Penyembuh',
        description: 'Cahaya aurora menembus langit malam dan memulihkan HP warga yang terluka serta mempercepat penyelamatan.',
        weather: 'golden',
        accentColor: '#14b8a6',
      };
    case 'royal_tournament':
      return {
        id, kind, day, duration: 38, remaining: 38,
        title: 'Turnamen Ksatria',
        description: 'Ajang tanding para penjaga & petualang! Pemenang memperoleh skill atau item tempur baru serta hadiah koin.',
        weather: 'clear',
        accentColor: '#dc2626',
      };
    case 'fish_migration':
      return {
        id, kind, day, duration: 36, remaining: 36,
        title: 'Musim Ikan Melimpah',
        description: 'Sungai & pesisir dipenuhi gerombolan ikan segar! Pasokan pangan meningkat dan harga pangan lebih bersahabat.',
        affectedResource: 'food',
        demandDelta: -14,
        priceMultiplier: 0.78,
        weather: 'clear',
        accentColor: '#0284c7',
      };
    case 'ancient_ruins':
      return {
        id, kind, day, duration: 34, remaining: 34,
        title: 'Penemuan Reruntuhan Kuno',
        description: 'Penjelajah menemukan prasasti & peti peninggalan di luar kota! Tentukan sikap kerajaan terhadap temuan itu.',
        weather: 'dust',
        accentColor: '#b45309',
      };
    case 'timber_boom':
      return {
        id, kind, day, duration: 38, remaining: 38,
        title: 'Demam Bangun & Kayu',
        description: 'Pembangunan besar-besaran berlangsung! Stok Kayu & Batu bertambah serta permintaan material meningkat.',
        affectedResource: 'wood',
        demandDelta: 22,
        priceMultiplier: 1.42,
        weather: 'clear',
        accentColor: '#92400e',
      };
    case 'royal_tribute':
      return {
        id, kind, day, duration: 40, remaining: 40,
        title: 'Upacara Penghormatan Raja',
        description: 'Warga & ksatria berbaris rapi di lantai kastil besar, membungkuk hormat, dan mempersembahkan upeti ke karpet merah!',
        weather: 'golden',
        accentColor: '#c9931f',
      };
    case 'royal_parade':
      return {
        id, kind, day, duration: 38, remaining: 38,
        title: 'Parade Agung Kerajaan',
        description: 'Pasukan & warga membentuk barisan panjang dari alun-alun menuju kastil sambil memberi hormat & bersorak meriah!',
        weather: 'golden',
        accentColor: '#b91c1c',
      };
    case 'plaza_feast':
      return {
        id, kind, day, duration: 40, remaining: 40,
        title: 'Pesta Jamuan Alun-Alun',
        description: 'Seluruh warga berkumpul di alun-alun untuk menari, bertepuk tangan, bersorak, dan menikmati jamuan hangat bersama!',
        affectedResource: 'food',
        demandDelta: 16,
        priceMultiplier: 1.18,
        weather: 'golden',
        accentColor: '#d97706',
      };
    case 'royal_assembly':
      return {
        id, kind, day, duration: 34, remaining: 34,
        title: 'Sidang Agung Rakyat',
        description: 'Warga berbaris setengah lingkaran di alun-alun menyampaikan aspirasi! Tentukan kebijakan kerajaan untuk rakyat.',
        weather: 'clear',
        accentColor: '#1d4ed8',
      };
  }
}

export function buildSocialDialogue(
  speaker: NpcEntity,
  listener: NpcEntity,
  rng: () => number,
  activeEvent: WorldEvent | null,
  hottestResource: MarketItem,
): { speakerLine: string; listenerLine: string; sentiment: number; topic: MemoryEntry['kind']; summary: string } {
  const rel = speaker.relationships[listener.id];
  const lastMemWithListener = speaker.memories.find((m) => m.subjectId === listener.id);

  if (speaker.role === 'Pendeta') {
    return {
      speakerLine: 'Semoga berkah Kerajaan Suci melindungi kita semua.',
      listenerLine: 'Amin! Hati terasa lebih tenang.',
      sentiment: 2,
      topic: 'ngobrol',
      summary: `Mendoakan kedamaian bersama ${listener.name}.`,
    };
  }

  if (speaker.role === 'Petualang') {
    return {
      speakerLine: 'Aku baru melihat urat emas berkilau di perbatasan!',
      listenerLine: 'Wah, hati-hati dengan pengganggu di sana ya.',
      sentiment: 1,
      topic: 'ngobrol',
      summary: `Berbagi kisah ekspedisi kepada ${listener.name}.`,
    };
  }

  if (speaker.role === 'Saudagar' || listener.role === 'Saudagar') {
    const line = `Salam! Di negeriku ${hottestResource.name} sedang ramai dicari.`;
    return {
      speakerLine: speaker.role === 'Saudagar' ? line : `Selamat datang di desa kami, Saudagar!`,
      listenerLine: speaker.role === 'Saudagar' ? `Wah, boleh juga untuk tukar info pasar!` : line,
      sentiment: 2,
      topic: 'dagang',
      summary: `Berdagang & bertukar kabar pasar dengan ${listener.name}.`,
    };
  }

  if ((speaker.role === 'Penjaga' || speaker.role === 'Ksatria') && rng() < 0.55) {
    return {
      speakerLine: `Situasi aman, tetap waspada dari isu kudeta.`,
      listenerLine: `Terima kasih penjaga, kami mendukung raja!`,
      sentiment: 1,
      topic: 'patroli',
      summary: `Menyapa ${listener.name} saat berpatroli menjaga desa.`,
    };
  }

  if (lastMemWithListener && rng() < 0.62) {
    if (lastMemWithListener.sentiment < 0) {
      return {
        speakerLine: `${listener.name.split(' ')[0]}, aku masih ingat soal harga kemarin!`,
        listenerLine: `Tenang, pasar memang lagi berubah cepat.`,
        sentiment: rng() < 0.5 ? 1 : -1,
        topic: 'perselisihan',
        summary: `Membahas ulang kesalahpahaman harga dengan ${listener.name}.`,
      };
    }
    if (rel && rel.score >= 20) {
      return {
        speakerLine: `Hei ${listener.name.split(' ')[0]}, lama tak ngobrol!`,
        listenerLine: `Kabar baik! Kerajaan kita makin makmur ya.`,
        sentiment: 2,
        topic: 'ngobrol',
        summary: `Bercengkerama akrab sebagai teman dengan ${listener.name}.`,
      };
    }
  }

  if (activeEvent && rng() < 0.55) {
    return {
      speakerLine: `Wah, ${activeEvent.title} bikin kerajaan ramai!`,
      listenerLine: `Betul, semoga semua berjalan lancar.`,
      sentiment: activeEvent.kind === 'coup_attempt' || activeEvent.kind === 'storm' ? 0 : 1,
      topic: 'ngobrol',
      summary: `Membicarakan ${activeEvent.title} bersama ${listener.name}.`,
    };
  }

  const priceTag = hottestResource.price.toFixed(1);
  const marketDelta = hottestResource.price - hottestResource.prevPrice;
  const trendWord = marketDelta < -0.05 ? 'turun' : marketDelta > 0.05 ? 'naik' : 'stabil';
  const marketLines = [
    {
      s: `Dengar? Harga ${hottestResource.name} sekarang ${priceTag} koin, lagi ${trendWord}!`,
      l: `Pantas banyak warga sibuk jual-beli di pasar!`,
      sum: `Membahas harga ${hottestResource.name} (${priceTag} koin, ${trendWord}).`,
      sent: 1,
    },
    {
      s: `Kalau terlalu banyak yang menambang batu, harga batu ikut anjlok!`,
      l: `Betul, lebih untung cari barang yang stoknya lagi tipis.`,
      sum: `Berdiskusi soal turunnya harga karena pasokan menumpuk.`,
      sent: 1,
    },
    {
      s: `Tadi aku jual hasil panen ke pasar dan bayar pajak ke kas kerajaan.`,
      l: `Baguslah, kerajaan juga punya bangunan sendiri yang hasilnya penuh.`,
      sum: `Membicarakan pajak perdagangan NPC di pasar dinamis.`,
      sent: 1,
    },
    {
      s: `Aku mau beli pangan di pasar dulu sebelum harganya naik lagi!`,
      l: `Cepat sana, kafilah baru datang membuat permintaan ramai.`,
      sum: `Berencana membeli kebutuhan di pasar dinamis.`,
      sent: 1,
    },
    {
      s: `Menurutmu harga ${hottestResource.name} (${priceTag}c) kemahalan?`,
      l: `Kalau stok kurang, ya wajar naik! Itulah hukum pasar.`,
      sum: `Berdebat ringan tentang fluktuasi harga ${hottestResource.name}.`,
      sent: rng() < 0.4 ? -1 : 1,
    },
    {
      s: `Hati-hati di luar desa, monster kuat bisa menyerang warga!`,
      l: `Iya, kalau gelap atau bahaya sebaiknya segera masuk ke gedung.`,
      sum: `Saling mengingatkan soal bahaya monster & perlindungan gedung.`,
      sent: 0,
    },
  ];
  const pickLine = pick(rng, marketLines);
  return {
    speakerLine: pickLine.s,
    listenerLine: pickLine.l,
    sentiment: pickLine.sent,
    topic: pickLine.sent < 0 ? 'perselisihan' : 'dagang',
    summary: pickLine.sum,
  };
}
