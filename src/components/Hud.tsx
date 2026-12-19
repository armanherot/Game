import { useEffect, useState } from 'react';
import {
  Award,
  Axe,
  BookOpen,
  Check,
  Compass,
  Crosshair,
  Crown,
  DoorOpen,
  Eye,
  EyeOff,
  FastForward,
  Flag,
  Flame,
  Gavel,
  Hammer,
  Maximize2,
  Megaphone,
  Minimize2,
  Moon,
  MousePointer2,
  Pause,
  Pickaxe,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  Scale,
  ScrollText,
  Shield,
  Skull,
  Sparkles,
  Store,
  Swords,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { KingdomEngine } from '../game/simulation';
import {
  ActiveDrawer,
  BuildingKind,
  BulkTargetScope,
  GovernmentType,
  HudSnapshot,
  MarketItem,
  NpcJob,
  NPC_JOB_LABELS,
  NpcProtocol,
  RESOURCE_COLORS,
  ResourceKey,
  TaxLevel,
} from '../game/types';
import { ResourceIcon } from './Icons';

interface HudProps {
  snap: HudSnapshot;
  engine: KingdomEngine;
  drawer: ActiveDrawer;
  setDrawer: (d: ActiveDrawer) => void;
  uiHidden?: boolean;
  onToggleUiHidden?: () => void;
  onNewWorld: (seed: string) => void;
}

function Sparkline({ data, color }: { data: number[]; color: string }) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = Math.max(0.5, max - min);
  const w = 88;
  const h = 24;
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible shrink-0" aria-hidden="true">
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
}

type BuildCategory = 'kerajaan' | 'hunian' | 'produksi' | 'dagang';

const BUILD_CATEGORIES: Array<{ id: BuildCategory; label: string; kinds: BuildingKind[] }> = [
  { id: 'kerajaan', label: 'Kerajaan', kinds: ['palace', 'hall', 'temple', 'guild', 'barracks', 'bastion', 'tower'] },
  { id: 'hunian', label: 'Hunian', kinds: ['house', 'manor', 'inn', 'bathhouse', 'library'] },
  { id: 'produksi', label: 'Produksi', kinds: ['lumber', 'quarry', 'mine_gold', 'farm', 'windmill', 'bakery', 'dock'] },
  { id: 'dagang', label: 'Dagang & Hias', kinds: ['market', 'bank', 'smithy', 'alchemy', 'garden', 'fountain', 'statue', 'monument'] },
];

const WEALTH_LABELS: Record<'poor' | 'normal' | 'rich', string> = {
  poor: 'Miskin',
  normal: 'Normal',
  rich: 'Kaya',
};

export function Hud({ snap, engine, drawer, setDrawer, uiHidden = false, onToggleUiHidden, onNewWorld }: HudProps) {
  const [buildOpen, setBuildOpen] = useState(false);
  const [buildCat, setBuildCat] = useState<BuildCategory>('kerajaan');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [newSeedText, setNewSeedText] = useState(snap.seed);
  const [cmdScope, setCmdScope] = useState<BulkTargetScope>('all');
  const [cmdJob, setCmdJob] = useState<NpcJob>('lumberjack');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggleCustomNpc = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  useEffect(() => {
    setNewSeedText(snap.seed);
  }, [snap.seed]);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
        const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        await orientation?.lock?.('landscape').catch(() => {});
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen?.();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
  };

  const toggleDrawer = (target: ActiveDrawer) => {
    setDrawer(drawer === target ? 'none' : target);
  };

  if (snap.mode === 'PAUSED') {
    return (
      <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 p-4">
        <div className="parchment-panel rounded-xl p-6 max-w-sm w-full flex flex-col gap-4 animate-modal-in">
          <div className="flex items-center justify-between border-b border-[#d4c3a4] pb-3">
            <h2 className="font-display text-2xl font-bold text-[#2c2118]">Jeda</h2>
            <span className="font-mono-num text-xs text-[#6e593e]">{snap.seed}</span>
          </div>
          <div className="text-sm text-[#4f3e2b] flex flex-wrap gap-x-2 gap-y-1">
            <span>Hari {snap.day}</span>
            <span aria-hidden="true">·</span>
            <span>{snap.population} Warga</span>
            <span aria-hidden="true">·</span>
            <span>{snap.buildingCount} Bangunan</span>
            <span aria-hidden="true">·</span>
            <span>{snap.wildShackCount} Gubuk Liar</span>
          </div>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => engine.togglePause()}
              className="gold-button py-2.5 px-4 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play size={16} fill="currentColor" />
              <span>Lanjutkan Bermain</span>
            </button>
            <button
              onClick={() => { engine.saveWorld(); engine.togglePause(); }}
              className="wood-button py-2.5 px-4 rounded-lg font-medium text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Save size={15} />
              <span>Simpan Dunia</span>
            </button>
          </div>

          <div className="pt-2 border-t border-[#d4c3a4] flex flex-col gap-2">
            <label htmlFor="pause-seed-input" className="text-xs font-semibold text-[#6e593e]">
              Game Baru dengan Seed Lain
            </label>
            <div className="flex gap-2">
              <input
                id="pause-seed-input"
                type="text"
                value={newSeedText}
                onChange={(e) => setNewSeedText(e.target.value.toUpperCase().slice(0, 18))}
                className="flex-1 min-w-0 bg-[#fffaf0] border border-[#c4b08d] rounded-lg px-2.5 py-2 text-sm font-mono-num text-[#2c2118] outline-none"
              />
              <button
                onClick={() => onNewWorld(newSeedText)}
                className="wood-button px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw size={14} />
                <span>Mulai</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (uiHidden && snap.mode === 'PLAYING') {
    return (
      <div className="absolute inset-0 z-20 pointer-events-none safe-hud">
        <div className="flex justify-end">
          <button
            onClick={() => onToggleUiHidden?.()}
            className="pointer-events-auto parchment-panel opacity-85 hover:opacity-100 px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-md transition-opacity"
            title="Tampilkan UI (H)"
            aria-label="Tampilkan UI"
          >
            <Eye size={15} />
            <span>UI</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-10 pointer-events-none flex flex-col justify-between safe-hud">
      {/* Top Perimeter Bar */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex flex-col gap-2 pointer-events-auto">
          <div className="parchment-panel rounded-lg px-3 py-1.5 flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1.5 pr-2 border-r border-[#d4c3a3]">
              <span className="font-mono-num text-xs font-semibold text-[#2c2118] whitespace-nowrap">
                Hari {snap.day}
              </span>
              <span aria-hidden="true" className="text-[#9e8969]">·</span>
              <span className="font-mono-num text-xs text-[#5e4a33] whitespace-nowrap">{snap.timeText}</span>
              <span className="text-xs text-[#735c40] hidden sm:inline whitespace-nowrap">{snap.dayPhase}</span>
            </div>

            <div className="flex items-center gap-3 text-xs font-mono-num font-semibold text-[#2c2118]">
              <span className="flex items-center gap-1 whitespace-nowrap" title="Koin">
                <ResourceIcon kind="coin" /> {snap.coins}
              </span>
              <span className="flex items-center gap-1 whitespace-nowrap" title="Kayu">
                <ResourceIcon kind="wood" /> {snap.resources.wood}
              </span>
              <span className="flex items-center gap-1 whitespace-nowrap" title="Batu">
                <ResourceIcon kind="stone" /> {snap.resources.stone}
              </span>
              <span className="flex items-center gap-1 whitespace-nowrap" title="Pangan">
                <ResourceIcon kind="food" /> {snap.resources.food}
              </span>
              <span className="flex items-center gap-1 whitespace-nowrap" title="Emas">
                <ResourceIcon kind="gold" /> {snap.resources.gold}
              </span>
            </div>

            <div className="hidden md:flex items-center gap-2 pl-2 border-l border-[#d4c3a3] text-xs text-[#54402b]">
              <span className="font-mono-num whitespace-nowrap">{snap.population}/{snap.housingCap} Warga</span>
              <span aria-hidden="true" className="text-[#9e8969]">·</span>
              <span className="font-mono-num whitespace-nowrap">{snap.happiness}% Bahagia</span>
              <span aria-hidden="true" className="text-[#9e8969] hidden lg:inline">·</span>
              <span className={`font-mono-num whitespace-nowrap hidden lg:inline ${snap.loyalty < 60 ? 'text-[#a63a33] font-semibold' : ''}`}>
                Loyal {snap.loyalty}%
              </span>
              <span aria-hidden="true" className="text-[#9e8969] hidden lg:inline">·</span>
              <span className="font-mono-num whitespace-nowrap hidden lg:inline">Suci {snap.piety}%</span>
            </div>
          </div>

          {snap.activeEvent && (
            <button
              onClick={() => toggleDrawer('events')}
              className="parchment-panel rounded-lg px-3 py-1.5 flex items-center gap-2 text-left max-w-sm cursor-pointer hover:bg-[#fcf6e8] transition-colors"
            >
              <Sparkles size={14} style={{ color: snap.activeEvent.accentColor }} className="shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#2c2118] truncate">
                  {snap.activeEvent.title} · <span className="font-mono-num text-[#6e563a]">{Math.ceil(snap.activeEvent.remaining)}d</span>
                </div>
              </div>
            </button>
          )}

          {snap.cityBarrier && (
            <button
              onClick={() => toggleDrawer('events')}
              className="rounded-lg px-3 py-1.5 flex items-center gap-2 text-left max-w-sm cursor-pointer border border-[#56c8d8] bg-[#163442]/92 text-[#e6fcff] hover:bg-[#1e4659] transition-colors shadow-sm"
            >
              <Shield size={14} className="shrink-0 text-[#72e8f7]" />
              <div className="min-w-0 text-xs font-semibold truncate">
                Perisai Kota · {snap.cityBarrier.casterName} · <span className="font-mono-num text-[#a6f4ff]">{Math.ceil(snap.cityBarrier.remaining)}d</span>
              </div>
            </button>
          )}
        </div>

        {/* Right Utility & Drawer Buttons */}
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <div className="parchment-panel rounded-lg p-1 flex items-center gap-0.5">
            {([1, 2, 3] as const).map((spd) => (
              <button
                key={spd}
                onClick={() => engine.setSpeed(spd)}
                className={`px-2 py-1 rounded text-xs font-mono-num font-semibold cursor-pointer transition-colors ${
                  snap.speedMultiplier === spd ? 'bg-[#3a2a1e] text-[#fff8e6]' : 'text-[#5c4832] hover:bg-[#e7dac0]'
                }`}
                title={`Kecepatan ${spd}x`}
              >
                {spd === 3 ? <FastForward size={12} className="inline -mt-0.5 mr-0.5" /> : null}
                {spd}x
              </button>
            ))}
          </div>

          <button
            onClick={() => toggleDrawer('market')}
            className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              drawer === 'market' ? 'gold-button' : 'parchment-panel hover:bg-[#fcf6e8]'
            }`}
          >
            <Store size={14} />
            <span className="hidden sm:inline">Pasar</span>
          </button>

          <button
            onClick={() => toggleDrawer('npcs')}
            className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              drawer === 'npcs' || drawer === 'npc' ? 'gold-button' : 'parchment-panel hover:bg-[#fcf6e8]'
            }`}
          >
            <Users size={14} />
            <span className="hidden sm:inline">Warga</span>
          </button>

          <button
            onClick={() => toggleDrawer('government')}
            className={`relative px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              drawer === 'government' ? 'gold-button' : 'parchment-panel hover:bg-[#fcf6e8]'
            }`}
            title="Pemerintahan, Event Dark & Titah Massal NPC"
          >
            <Gavel size={14} className={snap.government === 'authoritarian' ? 'text-[#8c2323]' : 'text-[#2b5c49]'} />
            <span className="hidden sm:inline">Titah</span>
            {snap.pendingDilemma && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#b82828] border border-[#fff4e0]" />
            )}
          </button>

          <button
            onClick={() => toggleDrawer('tools')}
            className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              drawer === 'tools' ? 'gold-button' : 'parchment-panel hover:bg-[#fcf6e8]'
            }`}
          >
            <Wrench size={14} />
            <span className="hidden sm:inline">Alat</span>
          </button>

          <button
            onClick={() => toggleDrawer('events')}
            className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              drawer === 'events' ? 'gold-button' : 'parchment-panel hover:bg-[#fcf6e8]'
            }`}
            title="Event & Kronik"
          >
            <BookOpen size={14} />
            <span className="hidden md:inline">Kronik</span>
          </button>

          {snap.viewMode === 'palace' ? (
            <button
              onClick={() => { engine.exitPalace(); setDrawer('none'); }}
              className="gold-button px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              title="Kembali ke Peta Dunia (Esc)"
            >
              <DoorOpen size={14} />
              <span>Keluar</span>
            </button>
          ) : (
            <button
              onClick={() => { engine.enterPalace(); setBuildOpen(false); }}
              className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                snap.hasPalace ? 'parchment-panel hover:bg-[#fcf6e8]' : 'parchment-panel opacity-60'
              }`}
              title={snap.hasPalace ? 'Masuk ke Ruang Singgasana Istana' : 'Bangun Istana Singgasana terlebih dahulu'}
            >
              <Crown size={14} className="text-[#b8861e]" />
              <span className="hidden sm:inline">Istana</span>
            </button>
          )}

          {snap.viewMode === 'world' && (
            <button
              onClick={() => engine.centerCamera()}
              className="parchment-panel p-2 rounded-lg hover:bg-[#fcf6e8] cursor-pointer shrink-0"
              title="Pusatkan kamera ke Balai"
            >
              <Crosshair size={15} />
            </button>
          )}

          <button
            onClick={() => engine.toggleMute()}
            className="parchment-panel p-2 rounded-lg hover:bg-[#fcf6e8] cursor-pointer shrink-0"
            title={snap.muted ? 'Nyalakan suara' : 'Bisukan suara'}
          >
            {snap.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>

          <button
            onClick={toggleFullscreen}
            className="parchment-panel p-2 rounded-lg hover:bg-[#fcf6e8] cursor-pointer shrink-0"
            title={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh & kunci lanskap'}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>

          {onToggleUiHidden && (
            <button
              onClick={onToggleUiHidden}
              className="parchment-panel p-2 rounded-lg hover:bg-[#fcf6e8] cursor-pointer shrink-0"
              title="Sembunyikan UI (H)"
              aria-label="Sembunyikan UI"
            >
              <EyeOff size={15} />
            </button>
          )}

          <button
            onClick={() => engine.togglePause()}
            className="parchment-panel p-2 rounded-lg hover:bg-[#fcf6e8] cursor-pointer shrink-0"
            title="Jeda (Esc)"
          >
            <Pause size={15} />
          </button>
        </div>
      </div>

      {/* Transient Toast Notice */}
      {snap.toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none animate-modal-in">
          <div className="wood-button px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap">
            {snap.toast}
          </div>
        </div>
      )}

      {/* Interactive Dark / Coup Dilemma Modal */}
      {snap.pendingDilemma && (
        <div className="fixed left-1/2 -translate-x-1/2 top-[76px] sm:top-[84px] z-30 w-[340px] sm:w-[400px] max-w-[calc(100vw-24px)] pointer-events-auto animate-modal-in">
          <div className="rounded-xl border-2 border-[#7a2828] bg-[#21171c] text-[#f5e8d6] p-4 flex flex-col gap-2.5 shadow-2xl">
            <div className="flex items-center gap-2 text-[#ff9b8f]">
              <Skull size={16} className="shrink-0" />
              <h3 className="font-display text-base font-bold leading-tight">{snap.pendingDilemma.title}</h3>
            </div>
            <p className="text-xs text-[#e0d2c0] leading-relaxed">{snap.pendingDilemma.description}</p>
            <div className="flex flex-col gap-1.5 pt-1">
              {snap.pendingDilemma.choices.map((ch) => (
                <button
                  key={ch.id}
                  onClick={() => engine.resolveDilemma(ch.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    ch.tone === 'dark'
                      ? 'bg-[#6b1e24] hover:bg-[#82262d] text-[#fff0ee] border border-[#a13c42]'
                      : ch.tone === 'gold'
                        ? 'gold-button'
                        : 'bg-[#3d3027] hover:bg-[#4e3e33] text-[#f5e8d6] border border-[#6e5948]'
                  }`}
                >
                  <span>{ch.label}</span>
                  <span className="text-[10px] opacity-85 font-normal text-right">{ch.hint}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Right-Side Contextual Drawer */}
      {drawer !== 'none' && (
        <div className="fixed safe-drawer-right w-[300px] sm:w-[324px] max-w-[calc(100vw-24px)] z-20 pointer-events-auto flex flex-col">
          <div className="parchment-panel rounded-xl flex flex-col max-h-full overflow-hidden animate-modal-in">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#d4c3a3]">
              <h3 className="font-display text-lg font-bold text-[#2c2118]">
                {drawer === 'market' && 'Pasar Dinamis'}
                {drawer === 'tools' && 'Bengkel Alat'}
                {drawer === 'npcs' && 'Warga & Protokol'}
                {drawer === 'government' && 'Pemerintahan & Titah'}
                {drawer === 'npc' && (snap.selectedNpc?.name ?? 'Detail Warga')}
                {drawer === 'events' && 'Event & Kronik'}
                {drawer === 'chronicle' && 'Kronik'}
              </h3>
              <button
                onClick={() => setDrawer('none')}
                className="p-1 rounded hover:bg-[#e7dac0] text-[#5e4a33] cursor-pointer"
                aria-label="Tutup panel"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3.5 overflow-y-auto scroll-parchment flex flex-col gap-3">
              {/* MARKET DRAWER */}
              {drawer === 'market' && (
                <>
                  <div className="bg-[#faf3e4] border border-[#d4c3a3] rounded-lg p-2 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-[#2c2118]">
                      <span>Pajak Niaga NPC: <span className="font-mono-num text-[#8c5a18]">{snap.npcTaxRate}%</span></span>
                      <span className="font-mono-num text-[#5e4a33]">Kas Pajak: {snap.totalTaxCollected}c</span>
                    </div>
                    <p className="text-[11px] text-[#634f38] leading-snug">
                      Hasil panen/tambang NPC masuk ke pasar (bukan stok gratis) agar kita dapat pajak & membeli sesuai fluktuasi harga, sedangkan bangunan kerajaan tetap 100% milik kita.
                    </p>
                  </div>
                  {(['wood', 'stone', 'food', 'gold'] as ResourceKey[]).map((key) => {
                    const item: MarketItem = snap.market[key];
                    const delta = item.price - item.prevPrice;
                    const up = delta > 0.05;
                    const down = delta < -0.05;
                    return (
                      <div key={key} className="border border-[#d4c3a3] bg-[#faf3e4] rounded-lg p-2.5 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <ResourceIcon kind={key} size={18} />
                            <div>
                              <div className="text-sm font-bold text-[#2c2118]">{item.name}</div>
                              <div className="text-[11px] text-[#705a3f] font-mono-num">
                                Stok {Math.round(item.supply)} · Minta {Math.round(item.demand)}
                              </div>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-mono-num font-bold text-[#2c2118] flex items-center justify-end gap-1">
                              {item.price.toFixed(1)}
                              {up && <TrendingUp size={13} className="text-[#4a8531]" />}
                              {down && <TrendingDown size={13} className="text-[#a63a33]" />}
                            </div>
                            <div className="text-[11px] text-[#705a3f]">koin / unit</div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <Sparkline data={item.history} color={RESOURCE_COLORS[key]} />
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => engine.tradeMarket(key, 'buy', 5)}
                              className="px-2.5 py-1 rounded bg-[#e8dcc2] hover:bg-[#ded0b2] border border-[#c2ae89] text-[11px] font-semibold text-[#2c2118] cursor-pointer whitespace-nowrap"
                            >
                              Beli 5
                            </button>
                            <button
                              onClick={() => engine.tradeMarket(key, 'sell', 5)}
                              className="px-2.5 py-1 rounded bg-[#3a2a1e] hover:bg-[#4d3828] text-[11px] font-semibold text-[#fff8e6] cursor-pointer whitespace-nowrap"
                            >
                              Jual 5
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              {/* PROCEDURAL TOOLS DRAWER */}
              {drawer === 'tools' && (
                <>
                  <button
                    onClick={() => engine.craftProceduralTool()}
                    className="gold-button w-full py-2.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Plus size={15} />
                    <span>Rakit Alat Acak Baru</span>
                  </button>
                  <div className="text-[11px] text-[#6e593e] text-center">
                    Biaya: 10 Kayu · 10 Batu · 2 Emas · 25 Koin
                  </div>
                  <div className="flex flex-col gap-2">
                    {snap.tools.map((tool) => {
                      const active = snap.activeToolId === tool.id && snap.activeToolMode === tool.kind;
                      return (
                        <button
                          key={tool.id}
                          onClick={() => engine.setToolMode(tool.kind, tool.id)}
                          className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#efe2c2] border-[#b8861e]'
                              : 'bg-[#faf3e4] border-[#d4c3a3] hover:bg-[#f2e7cf]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[#2c2118] truncate">{tool.name}</span>
                            <span className="text-[11px] font-semibold text-[#7a5a26] whitespace-nowrap">{tool.rarity}</span>
                          </div>
                          <div className="text-xs text-[#614d36] mt-0.5">{tool.affixLabel}</div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* NPC ROSTER & PROTOCOL DRAWER */}
              {drawer === 'npcs' && (
                <>
                  {/* Town-wide NPC Protocol: Free / Gather / Idle */}
                  <div className="bg-[#faf3e4] border border-[#d4c3a3] rounded-lg p-2.5 flex flex-col gap-2">
                    <div className="text-xs font-bold text-[#2c2118]">Protokol Warga</div>
                    <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#e6dac0] rounded-lg">
                      {([
                        { id: 'free', label: 'Bebas' },
                        { id: 'gather', label: 'Berkumpul' },
                        { id: 'idle', label: 'Diam' },
                      ] as Array<{ id: NpcProtocol; label: string }>).map((p) => (
                        <button
                          key={p.id}
                          onClick={() => engine.setNpcProtocol(p.id)}
                          className={`py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            snap.npcProtocol === p.id
                              ? 'bg-[#3a2a1e] text-[#fff8e6]'
                              : 'text-[#59442d] hover:bg-[#efe4ca]'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => engine.recruitNpc()}
                      className="gold-button py-2 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <UserPlus size={13} />
                      <span>Warga (28c)</span>
                    </button>
                    <button
                      onClick={() => engine.recruitNpc('Penjaga')}
                      className="wood-button py-2 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Shield size={13} />
                      <span>Penjaga (32c)</span>
                    </button>
                    <button
                      onClick={() => engine.recruitNpc('Petualang')}
                      className="parchment-panel py-1.5 px-2.5 rounded-lg text-[11px] font-semibold text-[#234d5c] hover:bg-[#fcf6e8] cursor-pointer whitespace-nowrap"
                    >
                      + Petualang (28c)
                    </button>
                    <button
                      onClick={() => engine.recruitNpc('Pendeta')}
                      className="parchment-panel py-1.5 px-2.5 rounded-lg text-[11px] font-semibold text-[#7d6219] hover:bg-[#fcf6e8] cursor-pointer whitespace-nowrap"
                    >
                      + Pendeta (28c)
                    </button>
                  </div>

                  <button
                    onClick={() => engine.spawnVisitingMerchant()}
                    className="parchment-panel py-1.5 px-3 rounded-lg text-[11px] font-semibold text-[#5e4120] hover:bg-[#fcf6e8] cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Store size={13} />
                    <span>Undang Saudagar Tamu</span>
                  </button>

                  <div className="bg-[#faf3e4] border border-[#d4c3a3] rounded-lg p-2.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#2c2118] flex items-center gap-1">
                        <Swords size={12} className="text-[#b91c1c]" />
                        <span>Regu Tempur ({snap.squads.length}) & Bos ({snap.bossCount})</span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => engine.formSquad()}
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#2563eb] text-white hover:bg-[#1d4ed8] cursor-pointer"
                        >
                          + Regu
                        </button>
                        <button
                          onClick={() => engine.spawnBossMonster()}
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#991b1b] text-white hover:bg-[#7f1d1d] cursor-pointer"
                        >
                          + Bos
                        </button>
                      </div>
                    </div>

                    {snap.activeBosses.length > 0 && (
                      <div className="flex flex-col gap-1">
                        {snap.activeBosses.map((boss) => (
                          <button
                            key={boss.id}
                            onClick={() => engine.focusBoss(boss.id)}
                            className="w-full text-left px-2 py-1.5 rounded bg-[#2d1414] text-[#fef2f2] border border-[#7f1d1d] hover:bg-[#3f1a1a] cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-[10px] font-bold">
                              <span>♛ {boss.name}</span>
                              <span className="text-[#fde047] font-mono-num">
                                HP {Math.max(0, Math.ceil(boss.hp))}/{boss.maxHp} · {boss.coinReward}c + Item Epik
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-black/50 rounded overflow-hidden mt-1">
                              <div
                                className="h-full bg-[#ef4444]"
                                style={{ width: `${Math.max(4, Math.round((boss.hp / Math.max(1, boss.maxHp)) * 100))}%` }}
                              />
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {snap.squads.length === 0 ? (
                      <div className="text-[10px] text-[#6e593e]">
                        Belum ada regu. Warga dapat bertarung solo (+25% serang) atau membentuk regu (hingga 4 warga).
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {snap.squads.map((sq) => (
                          <div
                            key={sq.id}
                            className="px-2 py-1.5 rounded bg-[#fff9ec] border border-[#d4c3a3] flex items-center justify-between gap-2 text-[10px]"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-[#2c2118] flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: sq.color }} />
                                <span className="truncate">{sq.name} ({sq.memberIds.length}/4)</span>
                              </div>
                              <div className="text-[#6e593e] truncate">
                                Ketua: {sq.leaderName.split(' ')[0]}
                                {sq.targetEnemyName ? ` · Lawan: ${sq.targetEnemyName}` : ' · Siaga'}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => engine.sendSquadToHuntBoss(sq.id)}
                                className="px-1.5 py-0.5 rounded bg-[#991b1b] text-white font-semibold hover:bg-[#7f1d1d] cursor-pointer"
                              >
                                Serbu
                              </button>
                              <button
                                onClick={() => engine.disbandSquad(sq.id)}
                                className="px-1.5 py-0.5 rounded bg-[#e5d8bc] text-[#4d3d2b] font-semibold hover:bg-[#d6c6a5] cursor-pointer"
                              >
                                Bubar
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {snap.downedCount > 0 && (
                    <div className="bg-[#3d1515] border border-[#b91c1c] rounded-lg p-2.5 flex flex-col gap-1.5 text-[#fef2f2]">
                      <div className="text-xs font-bold flex items-center justify-between">
                        <span>✚ Warga Pingsan ({snap.downedCount})</span>
                        <span className="text-[10px] text-[#fecaca]">Butuh dibopong</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        {snap.npcList.filter((n) => n.isDowned).map((n) => (
                          <div key={n.id} className="flex items-center justify-between gap-2 text-[10px] bg-black/25 rounded px-2 py-1">
                            <button
                              onClick={() => { engine.focusNpc(n.id); setDrawer('npc'); }}
                              className="text-left min-w-0 truncate hover:underline cursor-pointer"
                            >
                              {n.name} · {n.carriedByNpcId ? 'Sedang dibopong' : 'Tergeletak'}
                            </button>
                            {!n.carriedByNpcId && (
                              <button
                                onClick={() => engine.dispatchRescuer(n.id)}
                                className="px-2 py-0.5 rounded bg-[#16a34a] text-white font-semibold hover:bg-[#15803d] cursor-pointer shrink-0"
                              >
                                Selamatkan
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] text-[#6e593e] text-center font-mono-num">
                    Hunian {snap.population}/{snap.housingCap} · {snap.indoorNpcCount} di gedung · {snap.heroCount} pahlawan{snap.downedCount > 0 ? ` · ${snap.downedCount} pingsan` : ''}{snap.npcDeathCount > 0 ? ` · ${snap.npcDeathCount} gugur` : ''}
                  </div>
                  <div className="text-[10px] text-[#7a6244] text-center -mt-1">
                    30% hasil kumpul warga otomatis masuk inventaris kerajaan (50% saat dititahkan).
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {snap.npcList.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => { engine.focusNpc(n.id); setDrawer('npc'); }}
                        className="text-left p-2.5 rounded-lg border border-[#d4c3a3] bg-[#faf3e4] hover:bg-[#f2e6cc] transition-colors cursor-pointer flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/20"
                            style={{ backgroundColor: n.tunicColor }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#2c2118] flex items-center gap-1 flex-wrap">
                              <span className="truncate">{n.name} {n.isVisitor ? '(Tamu)' : ''}</span>
                              {n.rareRole && (
                                <span
                                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-sm text-white shrink-0 leading-none"
                                  style={{ backgroundColor: n.rareRole.color }}
                                >
                                  ★ {n.rareRole.badge}
                                </span>
                              )}
                              {n.title && (
                                <span
                                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-sm text-white shrink-0 leading-none"
                                  style={{ backgroundColor: n.titleColor || '#8c5a18' }}
                                >
                                  {n.title}
                                </span>
                              )}
                              {n.hasBuff && (
                                <span className="text-[9px] font-bold px-1 py-0.5 rounded-sm bg-[#1f7d8c] text-[#e6fcff] shrink-0 leading-none">
                                  Buff
                                </span>
                              )}
                              {n.insideBuilding && (
                                <span className="text-[9px] font-bold px-1 py-0.5 rounded-sm bg-[#5e4a33] text-[#fff8e6] shrink-0 leading-none">
                                  Gedung
                                </span>
                              )}
                              {n.isDowned && (
                                <span className="text-[9px] font-bold px-1 py-0.5 rounded-sm bg-[#dc2626] text-white shrink-0 leading-none">
                                  {n.carriedByNpcId ? 'Dibopong' : 'Pingsan'}
                                </span>
                              )}
                              {!n.isDowned && n.carryingNpcId && (
                                <span className="text-[9px] font-bold px-1 py-0.5 rounded-sm bg-[#16a34a] text-white shrink-0 leading-none">
                                  Membopong
                                </span>
                              )}
                              {!n.isDowned && n.isRetreating && (
                                <span className="text-[9px] font-bold px-1 py-0.5 rounded-sm bg-[#f1f5f9] text-[#1e293b] border border-[#94a3b8] shrink-0 leading-none">
                                  Mundur!
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#6b563c] truncate">
                              {n.role} · Skill {n.abilityCount} · Item {n.itemCount ?? 0} · HP {Math.max(0, Math.round(n.hp ?? 10))}/{n.maxHp ?? 10} · {WEALTH_LABELS[n.wealthTier]}
                              {n.squadName ? ` · ${n.squadName}` : n.combatMode === 'solo' ? ' · Solo' : ''}
                              {n.bagCap && n.bagCap >= 10 ? ` · Tas ${n.bagCount ?? 0}/${n.bagCap}` : ''}
                              {n.orderedByKing ? ' · 50/50' : ''}
                              {n.assignedJob && n.assignedJob !== 'auto' ? ` · ${NPC_JOB_LABELS[n.assignedJob]}` : ''} · {n.intentLabel}
                            </div>
                            {n.magicPatternLabel && (
                              <div className="text-[10px] text-[#7a6042] truncate">
                                Pola sihir: {n.magicPatternLabel}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono-num text-[#6e563a] shrink-0">
                          {n.coins}c
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {/* GOVERNMENT, DARK POLICIES & MASS NPC COMMAND DRAWER */}
              {drawer === 'government' && (() => {
                const residentNpcs = snap.npcList.filter((n) => !n.isVisitor);
                const scopeOptions: Array<{ id: BulkTargetScope; label: string }> = [
                  { id: 'all', label: 'Semua' },
                  { id: 'workers', label: 'Pekerja' },
                  { id: 'guards', label: 'Penjaga' },
                  { id: 'adventurers', label: 'Petualang' },
                  { id: 'poor', label: 'Miskin' },
                  { id: 'normal', label: 'Normal' },
                  { id: 'rich', label: 'Kaya' },
                  { id: 'custom', label: `Pilih (${selectedIds.length})` },
                ];
                return (
                <>
                  {/* Regime Switcher */}
                  <div className="bg-[#faf3e4] border border-[#d4c3a3] rounded-lg p-2.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#2c2118] flex items-center gap-1.5">
                        <Scale size={13} />
                        <span>Sistem Pemerintahan</span>
                      </span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        snap.government === 'authoritarian' ? 'bg-[#6b1e24] text-[#ffe5e5]' : 'bg-[#2c5c49] text-[#e6fff2]'
                      }`}>
                        {snap.government === 'authoritarian' ? 'Otoriter' : 'Demokrasi'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#e6dac0] rounded-lg">
                      {([
                        { id: 'democracy', label: 'Demokrasi' },
                        { id: 'authoritarian', label: 'Otoriter' },
                      ] as Array<{ id: GovernmentType; label: string }>).map((g) => (
                        <button
                          key={g.id}
                          onClick={() => engine.setGovernment(g.id)}
                          className={`py-1.5 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                            snap.government === g.id
                              ? g.id === 'authoritarian' ? 'bg-[#5c1e22] text-[#fff4f0]' : 'bg-[#2b5c49] text-[#f0fff7]'
                              : 'text-[#59442d] hover:bg-[#efe4ca]'
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                    <div className="text-[10px] text-[#634f38] leading-snug">
                      {snap.government === 'authoritarian'
                        ? 'Pajak & koin +35%, jam malam aktif, kontrol mutlak — warga rawan gelisah & kudeta.'
                        : 'Warga lebih bahagia & loyal, kudeta lebih jarang, pajak lebih ringan (-15%).'}
                    </div>
                  </div>

                  {/* Tax Level */}
                  <div className="bg-[#faf3e4] border border-[#d4c3a3] rounded-lg p-2.5 flex flex-col gap-1.5">
                    <div className="text-xs font-bold text-[#2c2118]">Tingkat Pajak</div>
                    <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#e6dac0] rounded-lg">
                      {([
                        { id: 'low', label: 'Rendah' },
                        { id: 'normal', label: 'Normal' },
                        { id: 'high', label: 'Tinggi' },
                      ] as Array<{ id: TaxLevel; label: string }>).map((tx) => (
                        <button
                          key={tx.id}
                          onClick={() => engine.setTaxLevel(tx.id)}
                          className={`py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                            snap.taxLevel === tx.id ? 'bg-[#3a2a1e] text-[#fff8e6]' : 'text-[#59442d] hover:bg-[#efe4ca]'
                          }`}
                        >
                          {tx.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Policies & Dark Events */}
                  <div className="bg-[#faf3e4] border border-[#d4c3a3] rounded-lg p-2.5 flex flex-col gap-1.5">
                    <div className="text-xs font-bold text-[#2c2118] flex items-center gap-1.5">
                      <Moon size={13} />
                      <span>Kebijakan & Event Dark</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => engine.toggleCurfew()}
                        className={`py-1.5 px-2 rounded-md text-[11px] font-semibold cursor-pointer border ${
                          snap.curfewActive
                            ? 'bg-[#332236] text-[#f6e6ff] border-[#6d4575]'
                            : 'bg-[#fff9ec] text-[#4a3928] border-[#ccb896] hover:bg-[#f2e6cc]'
                        }`}
                      >
                        {snap.curfewActive ? 'Cabut Jam Malam' : 'Jam Malam'}
                      </button>
                      <button
                        onClick={() => engine.royalDarkAction('referendum')}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold cursor-pointer bg-[#e6f3ec] text-[#214f3c] border border-[#96c4ae] hover:bg-[#d6ebdf]"
                      >
                        Musyawarah (20c)
                      </button>
                      <button
                        onClick={() => engine.royalDarkAction('welfare')}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold cursor-pointer bg-[#f5ebd1] text-[#5c4314] border border-[#c9a646] hover:bg-[#eddfba]"
                      >
                        Bansos (25c)
                      </button>
                      <button
                        onClick={() => engine.royalDarkAction('public_execution')}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold cursor-pointer bg-[#591d22] text-[#ffe9e9] border border-[#8c363c] hover:bg-[#70242a] flex items-center justify-center gap-1"
                      >
                        <Skull size={12} />
                        <span>Sidang Vonis</span>
                      </button>
                      <button
                        onClick={() => engine.royalDarkAction('summon_eclipse')}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold cursor-pointer bg-[#1e1a2b] text-[#e6dcff] border border-[#564882] hover:bg-[#2c2640] flex items-center justify-center gap-1"
                      >
                        <Moon size={12} />
                        <span>Gelap Gulita</span>
                      </button>
                      <button
                        onClick={() => engine.triggerDarkEvent()}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold cursor-pointer bg-[#331a24] text-[#ffdce5] border border-[#73384d] hover:bg-[#472432] flex items-center justify-center gap-1"
                      >
                        <Flame size={12} />
                        <span>Event Dark</span>
                      </button>
                    </div>
                  </div>

                  {/* Heroic Actions & Grand City Magic */}
                  <div className="bg-[#faf3e4] border border-[#c9a646] rounded-lg p-2.5 flex flex-col gap-1.5">
                    <div className="text-xs font-bold text-[#5c4314] flex items-center gap-1.5">
                      <Award size={13} className="text-[#b8861e]" />
                      <span>Aksi Heroik & Sihir Agung</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        onClick={() => engine.triggerRoyalSalute()}
                        className="py-1.5 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer bg-[#fff7e2] text-[#4a3512] border border-[#c9a646] hover:bg-[#f5e7be] flex items-center justify-center gap-1"
                        title="Bariskan warga membentuk dua barisan hormat untuk Raja"
                      >
                        <Flag size={11} />
                        <span>Baris Hormat</span>
                      </button>
                      <button
                        onClick={() => engine.spawnBossMonster()}
                        className="py-1.5 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer bg-[#7f1d1d] text-[#fef2f2] border border-[#dc2626] hover:bg-[#991b1b] flex items-center justify-center gap-1"
                        title="Panggil bos monster ber-XP besar di luar desa"
                      >
                        <Skull size={11} />
                        <span>Panggil Bos</span>
                      </button>
                      <button
                        onClick={() => engine.castGrandCityBarrier()}
                        className="py-1.5 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer bg-[#1b4b59] text-[#e6fcff] border border-[#4ab8c9] hover:bg-[#236070] flex items-center justify-center gap-1"
                        title="Aktifkan lingkaran sihir raksasa pelindung seluruh kota"
                      >
                        <Shield size={11} />
                        <span>Perisai Kota</span>
                      </button>
                      <button
                        onClick={() => engine.triggerRandomEvent('heroic_awakening')}
                        className="py-1.5 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer gold-button flex items-center justify-center gap-1"
                        title="Picu kebangkitan pahlawan di antara warga"
                      >
                        <Sparkles size={11} />
                        <span>Pahlawan</span>
                      </button>
                    </div>
                  </div>

                  {/* Mass NPC Command Center */}
                  <div className="bg-[#faf3e4] border border-[#d4c3a3] rounded-lg p-2.5 flex flex-col gap-2">
                    <div className="text-xs font-bold text-[#2c2118] flex items-center gap-1.5">
                      <Megaphone size={13} />
                      <span>Titah Massal Warga</span>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {scopeOptions.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => setCmdScope(s.id)}
                          className={`px-2 py-1 rounded text-[10px] font-semibold cursor-pointer border transition-colors ${
                            cmdScope === s.id
                              ? 'bg-[#3a2a1e] text-[#fff8e6] border-[#3a2a1e]'
                              : 'bg-[#fff9ec] text-[#59442d] border-[#d4c3a3] hover:bg-[#efe4ca]'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>

                    {cmdScope === 'custom' && (
                      <div className="max-h-32 overflow-y-auto scroll-parchment border border-[#d4c3a3] rounded-md bg-[#fffaf0] p-1 flex flex-col gap-0.5">
                        {residentNpcs.map((n) => {
                          const checked = selectedIds.includes(n.id);
                          return (
                            <button
                              key={n.id}
                              onClick={() => toggleCustomNpc(n.id)}
                              className={`flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] cursor-pointer text-left ${
                                checked ? 'bg-[#e6d6b5] text-[#2c2118] font-semibold' : 'hover:bg-[#f2e8d2] text-[#4d3d2b]'
                              }`}
                            >
                              <span className="truncate">{n.name} · {n.role}</span>
                              {checked && <Check size={12} className="text-[#2b5c49] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-1">
                      <button
                        onClick={() => engine.issueBulkCommand(cmdScope, 'gather_hall', selectedIds)}
                        className="py-1.5 rounded text-[10px] font-semibold bg-[#fff8e6] border border-[#ccb896] text-[#3a2a1e] hover:bg-[#efe1be] cursor-pointer"
                      >
                        Kumpul
                      </button>
                      <button
                        onClick={() => engine.issueBulkCommand(cmdScope, 'free', selectedIds)}
                        className="py-1.5 rounded text-[10px] font-semibold bg-[#fff8e6] border border-[#ccb896] text-[#3a2a1e] hover:bg-[#efe1be] cursor-pointer"
                      >
                        Bebas
                      </button>
                      <button
                        onClick={() => engine.issueBulkCommand(cmdScope, 'idle', selectedIds)}
                        className="py-1.5 rounded text-[10px] font-semibold bg-[#fff8e6] border border-[#ccb896] text-[#3a2a1e] hover:bg-[#efe1be] cursor-pointer"
                      >
                        Diam
                      </button>
                      <button
                        onClick={() => engine.issueBulkCommand(cmdScope, 'patrol', selectedIds)}
                        className="py-1.5 rounded text-[10px] font-semibold bg-[#e6edf5] border border-[#9db4cc] text-[#213a54] hover:bg-[#d5e3f2] cursor-pointer flex items-center justify-center gap-0.5"
                      >
                        <Shield size={10} />
                        <span>Patroli</span>
                      </button>
                      <button
                        onClick={() => engine.issueBulkCommand(cmdScope, 'hunt_monsters', selectedIds)}
                        className="py-1.5 rounded text-[10px] font-semibold bg-[#f5e1db] border border-[#c98f80] text-[#5e2418] hover:bg-[#ecd0c8] cursor-pointer flex items-center justify-center gap-0.5"
                      >
                        <Swords size={10} />
                        <span>Buru</span>
                      </button>
                      <button
                        onClick={() => engine.issueBulkCommand(cmdScope, 'pay_bonus', selectedIds)}
                        className="py-1.5 rounded text-[10px] font-semibold gold-button cursor-pointer"
                      >
                        Bonus 15c
                      </button>
                      <button
                        onClick={() => engine.issueBulkCommand(cmdScope, 'salute_royal', selectedIds)}
                        className="col-span-3 py-1.5 rounded text-[10px] font-semibold bg-[#f5ebd1] border border-[#c9a646] text-[#5c4314] hover:bg-[#eddfba] cursor-pointer flex items-center justify-center gap-1"
                      >
                        <Flag size={11} />
                        <span>Baris Raja (Hormat Berjajar)</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <select
                        value={cmdJob}
                        onChange={(e) => setCmdJob(e.target.value as NpcJob)}
                        className="flex-1 min-w-0 bg-[#fffaf0] border border-[#ccb896] rounded px-2 py-1.5 text-[11px] font-semibold text-[#2c2118]"
                      >
                        {(Object.keys(NPC_JOB_LABELS) as NpcJob[]).map((jk) => (
                          <option key={jk} value={jk}>{NPC_JOB_LABELS[jk]}</option>
                        ))}
                      </select>
                      <button
                        onClick={() => engine.issueBulkCommand(cmdScope, 'assign_job', selectedIds, cmdJob)}
                        className="wood-button px-2.5 py-1.5 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Tugaskan
                      </button>
                    </div>
                  </div>
                </>
                );
              })()}

              {/* NPC DETAIL / MEMORY DRAWER */}
              {drawer === 'npc' && snap.selectedNpc && (() => {
                const isCourtNpc = snap.courtNpcList.some((c) => c.id === snap.selectedNpc!.id);
                const listEntry = snap.npcList.find((n) => n.id === snap.selectedNpc!.id);
                return (
                <>
                  <div className="flex items-center justify-between">
                    <div className="text-xs text-[#634f38]">
                      {snap.selectedNpc.role}
                      {listEntry ? ` · ${WEALTH_LABELS[listEntry.wealthTier]}` : ' · Istana'}
                      {' · '}
                      {snap.selectedNpc.intentLabel}
                    </div>
                    <button
                      onClick={() => setDrawer('npcs')}
                      className="text-xs font-semibold text-[#8c5a18] hover:underline cursor-pointer"
                    >
                      Semua
                    </button>
                  </div>

                  {snap.selectedNpc.isDowned && (
                    <div className="rounded-lg p-2.5 border border-[#b91c1c] bg-[#451313] text-[#fef2f2] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold">✚ Pingsan / Tergeletak</div>
                        <div className="text-[10px] text-[#fecaca] truncate">
                          {snap.selectedNpc.carriedByNpcId
                            ? 'Sedang dibopong menuju tempat aman...'
                            : 'Menunggu warga lain membopong & menyelamatkan.'}
                        </div>
                      </div>
                      {!snap.selectedNpc.carriedByNpcId && (
                        <button
                          onClick={() => engine.dispatchRescuer(snap.selectedNpc!.id)}
                          className="px-2.5 py-1 rounded bg-[#16a34a] text-white text-[10px] font-bold hover:bg-[#15803d] cursor-pointer shrink-0"
                        >
                          Kirim Penyelamat
                        </button>
                      )}
                    </div>
                  )}

                  {!snap.selectedNpc.isDowned && !snap.selectedNpc.isVisitor && !isCourtNpc && snap.selectedNpc.intent === 'chase_enemy' && (
                    <button
                      onClick={() => engine.retreatNpcById(snap.selectedNpc!.id)}
                      className="w-full py-1.5 px-2.5 rounded-lg bg-[#f8fafc] border border-[#94a3b8] text-[#1e293b] text-[11px] font-bold hover:bg-[#e2e8f0] cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Flag size={12} />
                      <span>Mundur & Minta Bantuan</span>
                    </button>
                  )}

                  {snap.selectedNpc.rareRole && (
                    <div
                      className="rounded-lg p-2 border flex flex-col gap-0.5 text-[#fffaf5]"
                      style={{
                        backgroundColor: snap.selectedNpc.rareRole.color,
                        borderColor: 'rgba(255,255,255,0.35)',
                      }}
                    >
                      <div className="text-[11px] font-bold flex items-center justify-between gap-1">
                        <span>★ Peran Langka: {snap.selectedNpc.rareRole.name}</span>
                        <span className="text-[9px] font-mono-num bg-black/25 px-1.5 py-0.5 rounded">
                          Tas {snap.selectedNpc.bag.wood + snap.selectedNpc.bag.stone + snap.selectedNpc.bag.food + snap.selectedNpc.bag.gold}/{snap.selectedNpc.bagCap ?? snap.selectedNpc.rareRole.bagCap}
                        </span>
                      </div>
                      <div className="text-[10px] leading-snug opacity-95">
                        {snap.selectedNpc.rareRole.powerText}
                      </div>
                    </div>
                  )}

                  {(snap.selectedNpc.title || (snap.selectedNpc.buffTimer ?? 0) > 0 || snap.selectedNpc.orderedByKing) && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {snap.selectedNpc.orderedByKing && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-[#8c5a18] text-[#fff6dc]">
                          <Crown size={11} />
                          <span>Titah 50% Raja / 50% NPC</span>
                        </span>
                      )}
                      {snap.selectedNpc.title && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-white"
                          style={{ backgroundColor: snap.selectedNpc.titleColor || '#8c5a18' }}
                        >
                          <Award size={11} />
                          <span>{snap.selectedNpc.title}</span>
                        </span>
                      )}
                      {(snap.selectedNpc.buffTimer ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-[#1f7d8c] text-[#e6fcff]">
                          <Shield size={11} />
                          <span>Buff Perisai ({Math.ceil(snap.selectedNpc.buffTimer ?? 0)}d)</span>
                        </span>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-1.5 text-center border border-[#d4c3a3] bg-[#faf3e4] rounded-lg p-2">
                    <div>
                      <div className="text-[10px] text-[#755f43]">HP</div>
                      <div className="text-xs font-mono-num font-bold text-[#2c2118]">
                        {Math.max(0, Math.round(snap.selectedNpc.hp ?? 10))}/{snap.selectedNpc.maxHp ?? 10}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#755f43]">Energi</div>
                      <div className="text-xs font-mono-num font-bold">{Math.round(snap.selectedNpc.energy)}%</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#755f43]">Bahagia</div>
                      <div className="text-xs font-mono-num font-bold">{Math.round(snap.selectedNpc.happiness)}%</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#755f43]">Koin</div>
                      <div className="text-xs font-mono-num font-bold">{Math.floor(snap.selectedNpc.coins)}</div>
                    </div>
                  </div>

                  {/* Skills, Equipped Items & Squad / Solo Controls */}
                  {(() => {
                    const items = snap.selectedNpc!.items ?? [];
                    const atkBonus = items.reduce((s, it) => s + it.atkBonus, 0);
                    const hpBonus = items.reduce((s, it) => s + it.hpBonus, 0);
                    const mode = snap.selectedNpc!.combatMode ?? 'auto';
                    return (
                      <div className="border border-[#d4c3a3] bg-[#faf3e4] rounded-lg p-2 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-[#2c2118]">Skill ({snap.selectedNpc!.abilities.length}/6) & Item ({items.length})</span>
                          <span className="text-[10px] font-mono-num text-[#6e583d]">
                            +{atkBonus} Serang · +{hpBonus} HP
                          </span>
                        </div>
                        {items.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {items.map((it) => (
                              <span
                                key={it.id}
                                title={`${it.slot} (${it.rarity}) — +${it.atkBonus} Serang, +${it.hpBonus} HP`}
                                className="px-1.5 py-0.5 rounded text-[9px] font-bold text-white leading-tight"
                                style={{ backgroundColor: it.color }}
                              >
                                {it.slot === 'weapon' ? '⚔' : it.slot === 'armor' ? '🛡' : '✦'} {it.name}
                              </span>
                            ))}
                          </div>
                        )}
                        {!snap.selectedNpc!.isVisitor && !isCourtNpc && (
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              onClick={() => engine.forgeNpcItem(snap.selectedNpc!.id)}
                              className="py-1 px-2 rounded text-[10px] font-semibold bg-[#92400e] text-[#fff8e6] hover:bg-[#78350f] cursor-pointer"
                            >
                              Tempa Item (20c)
                            </button>
                            <button
                              onClick={() => engine.trainNpcSkill(snap.selectedNpc!.id)}
                              className="py-1 px-2 rounded text-[10px] font-semibold bg-[#6d28d9] text-white hover:bg-[#5b21b6] cursor-pointer"
                            >
                              Latih Skill (25c)
                            </button>
                          </div>
                        )}
                        {!snap.selectedNpc!.isVisitor && !isCourtNpc && (
                          <>
                            <div className="flex items-center justify-between text-[10px] pt-1 border-t border-[#e3d4b8]">
                              <span className="text-[#6e583d] font-semibold">
                                {snap.selectedNpc!.squadName
                                  ? `${snap.selectedNpc!.squadName} (${snap.selectedNpc!.squadRole === 'leader' ? 'Ketua' : 'Anggota'})`
                                  : mode === 'solo'
                                    ? 'Solo (+25% Serang)'
                                    : 'Belum di regu'}
                              </span>
                              <button
                                onClick={() => engine.joinOrCreateSquad(snap.selectedNpc!.id)}
                                className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                                  snap.selectedNpc!.squadId
                                    ? 'bg-[#e5d8bc] text-[#4d3d2b] hover:bg-[#d6c6a5]'
                                    : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                                }`}
                              >
                                {snap.selectedNpc!.squadId ? 'Keluar Regu' : 'Buat/Gabung Regu'}
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#e6dac0] rounded">
                              {([
                                { id: 'auto', label: 'Auto' },
                                { id: 'solo', label: 'Solo +25%' },
                                { id: 'squad', label: 'Regu' },
                              ] as const).map((opt) => (
                                <button
                                  key={opt.id}
                                  onClick={() => engine.setNpcCombatMode(snap.selectedNpc!.id, opt.id)}
                                  className={`py-1 rounded text-[10px] font-semibold cursor-pointer ${
                                    mode === opt.id ? 'bg-[#3a2a1e] text-[#fff8e6]' : 'text-[#59442d] hover:bg-[#efe4ca]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {(snap.selectedNpc.magicPattern || snap.selectedNpc.stats) && (
                    <div className="border border-[#d4c3a3] bg-[#faf3e4] rounded-lg p-2 flex flex-col gap-1.5">
                      {snap.selectedNpc.magicPattern && (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[#6e583d]">Pola Sihir Unik</span>
                          <span className="font-semibold text-[#2c2118] flex items-center gap-1">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block border border-black/20"
                              style={{ backgroundColor: snap.selectedNpc.magicPattern.primaryColor }}
                            />
                            {snap.selectedNpc.magicPattern.label}
                          </span>
                        </div>
                      )}
                      {snap.selectedNpc.stats && (
                        <div className="grid grid-cols-5 gap-1 text-center pt-1 border-t border-[#e3d4b8] text-[10px] font-mono-num">
                          <div title="Monster dikalahkan">
                            <div className="text-[#755f43]">Buru</div>
                            <div className="font-bold text-[#2c2118]">{snap.selectedNpc.stats.monstersSlain}</div>
                          </div>
                          <div title="Transaksi dagang">
                            <div className="text-[#755f43]">Dagang</div>
                            <div className="font-bold text-[#2c2118]">{snap.selectedNpc.stats.tradesDone}</div>
                          </div>
                          <div title="Bangunan dibangun">
                            <div className="text-[#755f43]">Bangun</div>
                            <div className="font-bold text-[#2c2118]">{snap.selectedNpc.stats.buildingsBuilt}</div>
                          </div>
                          <div title="Sihir dirapal">
                            <div className="text-[#755f43]">Sihir</div>
                            <div className="font-bold text-[#2c2118]">{snap.selectedNpc.stats.spellsCast}</div>
                          </div>
                          <div title="Obrolan sosial">
                            <div className="text-[#755f43]">Ngobrol</div>
                            <div className="font-bold text-[#2c2118]">{snap.selectedNpc.stats.socialChats}</div>
                          </div>
                        </div>
                      )}
                        <div className="flex items-center justify-between text-[10px] text-[#6e583d] pt-1 border-t border-[#e3d4b8] font-mono-num">
                          <span>
                            Tas: {snap.selectedNpc.bag.wood + snap.selectedNpc.bag.stone + snap.selectedNpc.bag.food + snap.selectedNpc.bag.gold}/{snap.selectedNpc.bagCap ?? snap.selectedNpc.rareRole?.bagCap ?? 4}
                          </span>
                          <span>
                            Bos: {snap.selectedNpc.stats?.bossesSlain ?? 0} · Tolong: {snap.selectedNpc.stats?.rescuesDone ?? 0} · Ikan: {snap.selectedNpc.stats?.fishCaught ?? 0}
                          </span>
                        </div>
                    </div>
                  )}

                  {/* Individual NPC protocol & job assignment */}
                  {!snap.selectedNpc.isVisitor && !isCourtNpc && (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <div className="text-xs font-bold text-[#2c2118]">Tugas / Pekerjaan</div>
                        <div className="grid grid-cols-3 gap-1">
                          {(['auto', 'lumberjack', 'miner', 'farmer', 'fisher', 'weaver', 'crafter', 'cook', 'trader', 'guard'] as NpcJob[]).map((jobId) => {
                            const active = (snap.selectedNpc!.assignedJob ?? 'auto') === jobId;
                            return (
                              <button
                                key={jobId}
                                onClick={() => engine.setNpcJob(snap.selectedNpc!.id, jobId)}
                                className={`py-1.5 px-1 rounded text-[10px] font-semibold border transition-colors cursor-pointer truncate ${
                                  active
                                    ? 'bg-[#3a2a1e] text-[#fff8e6] border-[#3a2a1e]'
                                    : 'bg-[#faf3e4] text-[#4f3d28] border-[#d4c3a3] hover:bg-[#efe3c8]'
                                }`}
                              >
                                {NPC_JOB_LABELS[jobId]}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-1 p-0.5 bg-[#e6dac0] rounded-lg">
                        {([
                          { id: 'inherit', label: 'Kota' },
                          { id: 'free', label: 'Bebas' },
                          { id: 'gather', label: 'Kumpul' },
                          { id: 'idle', label: 'Diam' },
                        ] as const).map((opt) => (
                          <button
                            key={opt.id}
                            onClick={() => engine.setSingleNpcProtocol(snap.selectedNpc!.id, opt.id)}
                            className={`py-1 rounded text-[10px] font-semibold cursor-pointer ${
                              (snap.selectedNpc!.localProtocol ?? 'inherit') === opt.id
                                ? 'bg-[#3a2a1e] text-[#fff8e6]'
                                : 'text-[#59442d] hover:bg-[#efe4ca]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  <div className="text-xs italic text-[#4d3c29] border-b border-[#d4c3a3] pb-2">
                    “{snap.selectedNpc.recentThought}”
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                      <div className="text-xs font-bold text-[#2c2118]">Kemampuan Unik & Sihir</div>
                      <button
                        onClick={() => engine.triggerNpcMagic(snap.selectedNpc!.id)}
                        className="gold-button px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        title="Munculkan lingkaran sihir berputar sesuai warna kemampuan"
                      >
                        <Sparkles size={12} />
                        <span>Sihir</span>
                      </button>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {snap.selectedNpc.abilities.map((ab, idx) => (
                        <button
                          key={ab.id}
                          onClick={() => engine.triggerNpcMagic(snap.selectedNpc!.id, idx)}
                          className="text-left bg-[#faf3e4] hover:bg-[#f2e5c9] border border-[#d4c3a3] rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer flex items-center gap-2"
                          title={`Aktifkan lingkaran sihir ${ab.name}`}
                        >
                          <span
                            className="w-3 h-3 rounded-full shrink-0 border border-black/15"
                            style={{ backgroundColor: ab.color, boxShadow: `0 0 8px ${ab.color}88` }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate" style={{ color: ab.color }}>{ab.name}</div>
                            <div className="text-[11px] text-[#5e4a33] truncate">{ab.effectText}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-bold text-[#2c2118] mb-1.5">
                      Hubungan Sosial ({Object.keys(snap.selectedNpc.relationships).length})
                    </div>
                    {Object.keys(snap.selectedNpc.relationships).length === 0 ? (
                      <div className="text-[11px] text-[#7a6448]">Belum berinteraksi dengan warga lain.</div>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {Object.values(snap.selectedNpc.relationships).map((rel) => (
                          <div key={rel.targetId} className="flex items-center justify-between text-[11px] border-b border-[#e3d4b8] pb-1">
                            <span className="font-semibold text-[#2c2118] truncate">{rel.targetName}</span>
                            <span className="text-[#695237] whitespace-nowrap font-mono-num">
                              {rel.label} ({rel.score > 0 ? '+' : ''}{rel.score})
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="text-xs font-bold text-[#2c2118] mb-1.5">
                      Memori ({snap.selectedNpc.memories.length})
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {snap.selectedNpc.memories.slice(0, 8).map((m) => (
                        <div key={m.id} className="text-[11px] text-[#453524] leading-snug border-b border-[#e5d6ba] pb-1">
                          <span className="font-mono-num text-[#7a6042] mr-1">H{m.day}</span>
                          {m.summary}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
                );
              })()}

              {/* EVENTS & CHRONICLE DRAWER */}
              {(drawer === 'events' || drawer === 'chronicle') && (
                <>
                  <div className="bg-[#faf3e4] border border-[#d4c3a3] rounded-lg p-2.5 flex flex-col gap-1.5">
                    {snap.activeEvent ? (
                      <>
                        <div className="text-xs font-bold" style={{ color: snap.activeEvent.accentColor }}>
                          Berlangsung · {snap.activeEvent.title}
                        </div>
                        <p className="text-[11px] text-[#4d3d2b] leading-snug">{snap.activeEvent.description}</p>
                        <div className="text-[11px] font-mono-num text-[#755e40]">
                          Sisa waktu: {Math.ceil(snap.activeEvent.remaining)} detik
                        </div>
                      </>
                    ) : (
                      <div className="text-xs text-[#5c4832]">
                        Event berkala berikutnya dalam <span className="font-mono-num font-bold">{snap.nextEventIn} detik</span>.
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-1.5 mt-1">
                      <button
                        onClick={() => engine.triggerRandomEvent()}
                        className="wood-button py-1.5 px-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Sparkles size={13} />
                        <span>Event Acak</span>
                      </button>
                      <button
                        onClick={() => engine.triggerDarkEvent()}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold bg-[#331a24] text-[#ffdce5] border border-[#73384d] hover:bg-[#472432] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Skull size={13} />
                        <span>Event Dark</span>
                      </button>
                      <button
                        onClick={() => engine.spawnBossMonster()}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold bg-[#7f1d1d] text-[#fef2f2] border border-[#dc2626] hover:bg-[#991b1b] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Swords size={13} />
                        <span>Panggil Bos</span>
                      </button>
                      <button
                        onClick={() => engine.castGrandCityBarrier()}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold bg-[#1b4b59] text-[#e6fcff] border border-[#4ab8c9] hover:bg-[#236070] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Shield size={13} />
                        <span>Perisai Kota</span>
                      </button>
                      <button
                        onClick={() => engine.triggerRandomEvent('heroic_awakening')}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold gold-button flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Award size={13} />
                        <span>Pahlawan</span>
                      </button>
                      <button
                        onClick={() => engine.triggerRandomEvent('aurora_mist')}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold bg-[#0f766e] text-[#ecfdf5] border border-[#2dd4bf] hover:bg-[#115e59] cursor-pointer"
                      >
                        Aurora Pulih
                      </button>
                      <button
                        onClick={() => engine.triggerRandomEvent('royal_tournament')}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold bg-[#9a3412] text-[#fff7ed] border border-[#fb923c] hover:bg-[#7c2d12] cursor-pointer"
                      >
                        Turnamen
                      </button>
                      <button
                        onClick={() => engine.triggerRandomEvent('ancient_ruins')}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold bg-[#713f12] text-[#fefce8] border border-[#facc15] hover:bg-[#854d0e] cursor-pointer"
                      >
                        Reruntuhan
                      </button>
                      <button
                        onClick={() => engine.triggerRandomEvent('bard_troupe')}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold bg-[#6b21a8] text-[#faf5ff] border border-[#c084fc] hover:bg-[#581c87] cursor-pointer"
                      >
                        Penyair
                      </button>
                      <button
                        onClick={() => engine.triggerRandomEvent('fish_migration')}
                        className="py-1.5 px-2.5 rounded-md text-xs font-semibold bg-[#0369a1] text-[#f0f9ff] border border-[#38bdf8] hover:bg-[#075985] cursor-pointer"
                      >
                        Musim Ikan
                      </button>
                    </div>
                  </div>

                  <div className="bg-[#faf3e4] border border-[#c9a646] rounded-lg p-2.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#5c3d0c] flex items-center gap-1">
                        <Crown size={13} className="text-[#b8861e]" />
                        <span>Lantai Kastil & Alun-Alun</span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => engine.focusCastleFloor()}
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#efe1be] border border-[#c9a646] text-[#4f3812] hover:bg-[#e5d2a4] cursor-pointer"
                        >
                          Kastil
                        </button>
                        <button
                          onClick={() => engine.focusPlaza()}
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#efe1be] border border-[#c9a646] text-[#4f3812] hover:bg-[#e5d2a4] cursor-pointer"
                        >
                          Alun-Alun
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => { engine.focusCastleFloor(); engine.triggerRandomEvent('royal_tribute'); }}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold gold-button cursor-pointer"
                      >
                        Hormat Raja
                      </button>
                      <button
                        onClick={() => { engine.focusCastleFloor(); engine.triggerRandomEvent('royal_parade'); }}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold bg-[#991b1b] text-[#fff7ed] border border-[#dc2626] hover:bg-[#7f1d1d] cursor-pointer"
                      >
                        Parade Agung
                      </button>
                      <button
                        onClick={() => { engine.focusPlaza(); engine.triggerRandomEvent('plaza_feast'); }}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold bg-[#b45309] text-[#fffbeb] border border-[#f59e0b] hover:bg-[#92400e] cursor-pointer"
                      >
                        Pesta Alun-Alun
                      </button>
                      <button
                        onClick={() => { engine.focusPlaza(); engine.triggerRandomEvent('royal_assembly'); }}
                        className="py-1.5 px-2 rounded-md text-[11px] font-semibold bg-[#1e40af] text-[#eff6ff] border border-[#60a5fa] hover:bg-[#1e3a8a] cursor-pointer"
                      >
                        Sidang Rakyat
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-bold text-[#2c2118] mb-1.5 flex items-center gap-1.5">
                      <ScrollText size={13} />
                      <span>Catatan Kerajaan</span>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {snap.chronicle.map((c) => (
                        <div
                          key={c.id}
                          className={`text-[11px] leading-snug border-b border-[#e5d7bb] pb-1 ${
                            c.kind === 'death'
                              ? 'text-[#991b1b] font-bold'
                              : c.kind === 'dark'
                                ? 'text-[#7a2026] font-medium'
                                : c.kind === 'hero'
                                  ? 'text-[#8a5e0d] font-semibold'
                                  : 'text-[#453524]'
                          }`}
                        >
                          <span className="font-mono-num text-[#7d6548] mr-1">H{c.day} {c.timeText}</span>
                          {c.text}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Dock: Palace Royal Decrees OR World Build Bar + Hotbar */}
      {snap.viewMode === 'palace' ? (
        <div className="flex flex-col items-center gap-1.5">
          {/* Quick Royal Court Member Bar */}
          <div className="parchment-panel rounded-xl p-1 pointer-events-auto flex items-center gap-1 overflow-x-auto max-w-full">
            {snap.courtNpcList.map((c) => (
              <button
                key={c.id}
                onClick={() => { engine.focusNpc(c.id); setDrawer('npc'); }}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#2c2118] hover:bg-[#efe1be] cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title={c.recentThought}
              >
                <span className="w-2.5 h-2.5 rounded-full border border-black/20" style={{ backgroundColor: c.tunicColor }} />
                <span>{c.role}</span>
              </button>
            ))}
          </div>

          {/* Royal Decrees Action Bar */}
          <div className="parchment-panel rounded-xl p-1.5 pointer-events-auto flex items-center gap-1.5 overflow-x-auto max-w-full">
            <span className="px-2 text-[11px] font-mono-num font-semibold text-[#5e4a33] whitespace-nowrap shrink-0">
              Loyal {snap.loyalty}% · Suci {snap.piety}%
            </span>
            <div className="w-px h-6 bg-[#ccb896]" />
            <button
              onClick={() => engine.royalDecree('feast')}
              className="gold-button px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              title="15 Pangan · 20 Koin (+12 Bahagia, +10 Loyalitas)"
            >
              Pesta Rakyat (20c)
            </button>
            <button
              onClick={() => engine.royalDecree('charity')}
              className="wood-button px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              title="30 Koin (+16 Loyalitas & meredakan pemberontak kudeta)"
            >
              Sedekah (30c)
            </button>
            <button
              onClick={() => engine.royalDecree('prayer')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#f5ebd1] border border-[#c9a646] text-[#5c4314] hover:bg-[#eddfba] cursor-pointer whitespace-nowrap shrink-0"
              title="15 Koin (+14 Suci, +6 Loyalitas)"
            >
              Doa Suci (15c)
            </button>
            <button
              onClick={() => engine.royalDecree('recruit_knight')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#8c2d2d] text-[#fff6e6] hover:bg-[#a13636] cursor-pointer whitespace-nowrap shrink-0"
              title="40 Koin · 12 Pangan (Lantik Ksatria baru)"
            >
              Rekrut Ksatria (40c)
            </button>
            <button
              onClick={() => { engine.exitPalace(); setDrawer('none'); }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#3e2f20] hover:bg-[#e8dcc0] cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <DoorOpen size={14} />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-1.5">
          {buildOpen && (
            <div className="parchment-panel rounded-xl p-2 pointer-events-auto flex flex-col gap-1.5 max-w-full animate-modal-in">
              {/* Category tabs + rotate control */}
              <div className="flex items-center justify-between gap-2 overflow-x-auto">
                <div className="flex items-center gap-1">
                  {BUILD_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      onClick={() => setBuildCat(cat.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                        buildCat === cat.id
                          ? 'bg-[#3a2a1e] text-[#fff8e6]'
                          : 'text-[#59442d] hover:bg-[#e8dcc0]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => engine.rotateBuild()}
                  title="Putar arah bangunan (R)"
                  className="px-2.5 py-1 rounded-lg bg-[#3a2a1e] text-[#fff8e6] flex items-center gap-1 cursor-pointer shrink-0 hover:bg-[#4d3828]"
                >
                  <RotateCw size={12} />
                  <span className="text-[11px] font-mono-num font-semibold">{snap.buildRotation * 90}°</span>
                </button>
              </div>

              {/* Active category buildings + infrastructure tools */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {BUILD_CATEGORIES.find((c) => c.id === buildCat)!.kinds.map((kind) => {
                  const bp = snap.blueprints[kind];
                  const active = snap.activeToolMode === 'build' && snap.activeBuildKind === kind;
                  return (
                    <button
                      key={kind}
                      onClick={() => engine.setBuildKind(kind)}
                      title={`${bp.description} (${bp.bonusLabel})`}
                      className={`px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer shrink-0 border ${
                        active ? 'bg-[#efe1be] border-[#b8861e]' : 'bg-[#faf3e4] border-[#d4c3a3] hover:bg-[#f2e6ca]'
                      }`}
                    >
                      <div className="text-xs font-bold text-[#2c2118] whitespace-nowrap">{bp.name}</div>
                      <div className="text-[10px] font-mono-num text-[#6e583d] whitespace-nowrap">
                        {bp.cost.wood}K {bp.cost.stone}B {bp.goldCost}c
                      </div>
                    </button>
                  );
                })}

                <div className="w-px h-7 bg-[#ccb896] shrink-0" />

                <button
                  onClick={() => engine.setToolMode('road')}
                  className={`px-2.5 py-1.5 rounded-lg text-left cursor-pointer shrink-0 border ${
                    snap.activeToolMode === 'road' ? 'bg-[#efe1be] border-[#b8861e]' : 'bg-[#faf3e4] border-[#d4c3a3]'
                  }`}
                >
                  <div className="text-xs font-bold text-[#2c2118] whitespace-nowrap">Jalan Batu</div>
                  <div className="text-[10px] font-mono-num text-[#6e583d] whitespace-nowrap">1B</div>
                </button>
                <button
                  onClick={() => engine.setToolMode('wall')}
                  className={`px-2.5 py-1.5 rounded-lg text-left cursor-pointer shrink-0 border ${
                    snap.activeToolMode === 'wall' ? 'bg-[#efe1be] border-[#b8861e]' : 'bg-[#faf3e4] border-[#d4c3a3]'
                  }`}
                >
                  <div className="text-xs font-bold text-[#2c2118] whitespace-nowrap">Tembok</div>
                  <div className="text-[10px] font-mono-num text-[#6e583d] whitespace-nowrap">3B</div>
                </button>
                <button
                  onClick={() => engine.setToolMode('bridge')}
                  className={`px-2.5 py-1.5 rounded-lg text-left cursor-pointer shrink-0 border ${
                    snap.activeToolMode === 'bridge' ? 'bg-[#efe1be] border-[#b8861e]' : 'bg-[#faf3e4] border-[#d4c3a3]'
                  }`}
                >
                  <div className="text-xs font-bold text-[#2c2118] whitespace-nowrap">Jembatan</div>
                  <div className="text-[10px] font-mono-num text-[#6e583d] whitespace-nowrap">4K</div>
                </button>
                <button
                  onClick={() => engine.setToolMode('torch')}
                  title="Lentera hangat penerang malam di peta"
                  className={`px-2.5 py-1.5 rounded-lg text-left cursor-pointer shrink-0 border flex items-center gap-1.5 ${
                    snap.activeToolMode === 'torch' ? 'bg-[#efe1be] border-[#b8861e]' : 'bg-[#faf3e4] border-[#d4c3a3]'
                  }`}
                >
                  <Flame size={13} className="text-[#d96d1a] shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-[#2c2118] whitespace-nowrap">Obor</div>
                    <div className="text-[10px] font-mono-num text-[#6e583d] whitespace-nowrap">2K</div>
                  </div>
                </button>
              </div>
            </div>
          )}

          <div className="w-full flex items-end justify-between gap-2">
            <div
              className="hidden md:flex items-center gap-1.5 text-[11px] font-mono-num text-[#f7efe0]/92 px-2 py-1"
              style={{ textShadow: '0 1px 4px rgba(12, 12, 8, 0.9)' }}
            >
              <Compass size={12} className="opacity-85" />
              <span>{snap.seed}</span>
              <span aria-hidden="true">·</span>
              <span>{snap.biomeAtCursor}</span>
              <span aria-hidden="true">·</span>
              <span>({snap.coordsAtCursor.x}, {snap.coordsAtCursor.y})</span>
            </div>

            <div className="parchment-panel rounded-xl p-1 flex items-center gap-1 pointer-events-auto mx-auto md:mx-0">
              <button
                onClick={() => { engine.setToolMode('inspect'); setBuildOpen(false); }}
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  snap.activeToolMode === 'inspect' ? 'bg-[#3a2a1e] text-[#fff8e6]' : 'text-[#3e2f20] hover:bg-[#e8dcc0]'
                }`}
              >
                <MousePointer2 size={14} />
                <span>Pilih</span>
              </button>

              {snap.tools.slice(0, 3).map((tool) => {
                const active = snap.activeToolMode === tool.kind && snap.activeToolId === tool.id;
                return (
                  <button
                    key={tool.id}
                    onClick={() => { engine.setToolMode(tool.kind, tool.id); setBuildOpen(false); }}
                    title={`${tool.name} (${tool.affixLabel})`}
                    className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      active ? 'bg-[#3a2a1e] text-[#fff8e6]' : 'text-[#3e2f20] hover:bg-[#e8dcc0]'
                    }`}
                  >
                    {tool.kind === 'axe' ? <Axe size={14} /> : tool.kind === 'pickaxe' ? <Pickaxe size={14} /> : <Wrench size={14} />}
                    <span className="hidden sm:inline">{tool.name.split(' ')[0]}</span>
                  </button>
                );
              })}

              <div className="w-px h-6 bg-[#ccb896] mx-0.5" />

              <button
                onClick={() => setBuildOpen((v) => !v)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  buildOpen || snap.activeToolMode === 'build' || snap.activeToolMode === 'road' || snap.activeToolMode === 'wall' || snap.activeToolMode === 'bridge' || snap.activeToolMode === 'torch'
                    ? 'gold-button'
                    : 'text-[#3e2f20] hover:bg-[#e8dcc0]'
                }`}
              >
                <Hammer size={14} />
                <span>Bangun</span>
              </button>

              <button
                onClick={() => { engine.setToolMode('demolish'); setBuildOpen(false); }}
                title="Hancurkan bangunan, gubuk liar, atau jalan (X)"
                className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  snap.activeToolMode === 'demolish'
                    ? 'bg-[#a63a33] text-[#fff8f0] border border-[#782620]'
                    : 'text-[#7a2c26] hover:bg-[#f0d8d5]'
                }`}
              >
                <Trash2 size={14} />
                <span className="hidden sm:inline">Bongkar</span>
              </button>
            </div>

            <div className="hidden md:block w-[160px]" aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
}
