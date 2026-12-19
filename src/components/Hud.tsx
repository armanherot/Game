import { useEffect, useState } from 'react';
import {
  Axe,
  BookOpen,
  Compass,
  Crosshair,
  Crown,
  DoorOpen,
  FastForward,
  Flame,
  Hammer,
  Maximize2,
  Minimize2,
  MousePointer2,
  Pause,
  Pickaxe,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  ScrollText,
  Shield,
  Sparkles,
  Store,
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
  HudSnapshot,
  MarketItem,
  NpcJob,
  NPC_JOB_LABELS,
  NpcProtocol,
  RESOURCE_COLORS,
  ResourceKey,
} from '../game/types';
import { ResourceIcon } from './Icons';

interface HudProps {
  snap: HudSnapshot;
  engine: KingdomEngine;
  drawer: ActiveDrawer;
  setDrawer: (d: ActiveDrawer) => void;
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

export function Hud({ snap, engine, drawer, setDrawer, onNewWorld }: HudProps) {
  const [buildOpen, setBuildOpen] = useState(false);
  const [buildCat, setBuildCat] = useState<BuildCategory>('kerajaan');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [newSeedText, setNewSeedText] = useState(snap.seed);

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

      {/* Right-Side Contextual Drawer */}
      {drawer !== 'none' && (
        <div className="fixed safe-drawer-right w-[300px] sm:w-[324px] max-w-[calc(100vw-24px)] z-20 pointer-events-auto flex flex-col">
          <div className="parchment-panel rounded-xl flex flex-col max-h-full overflow-hidden animate-modal-in">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#d4c3a3]">
              <h3 className="font-display text-lg font-bold text-[#2c2118]">
                {drawer === 'market' && 'Pasar Dinamis'}
                {drawer === 'tools' && 'Bengkel Alat'}
                {drawer === 'npcs' && 'Warga & Protokol'}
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
                  <p className="text-xs text-[#634f38] leading-relaxed">
                    Harga bergerak langsung mengikuti pasokan, permintaan warga, saudagar tamu, dan event aktif.
                  </p>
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

                  <div className="text-[11px] text-[#6e593e] text-center font-mono-num">
                    Hunian {snap.population}/{snap.housingCap} · {snap.wildShackCount} rumah NPC · {snap.enemyCount} pengganggu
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
                            <div className="text-xs font-bold text-[#2c2118] truncate">
                              {n.name} {n.isVisitor ? '(Tamu)' : ''}
                            </div>
                            <div className="text-[11px] text-[#6b563c] truncate">
                              {n.role} · {WEALTH_LABELS[n.wealthTier]}{n.assignedJob && n.assignedJob !== 'auto' ? ` · ${NPC_JOB_LABELS[n.assignedJob]}` : ''} · {n.intentLabel}
                            </div>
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

                  <div className="grid grid-cols-3 gap-1.5 text-center border border-[#d4c3a3] bg-[#faf3e4] rounded-lg p-2">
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

                  {/* Individual NPC protocol & job assignment */}
                  {!snap.selectedNpc.isVisitor && !isCourtNpc && (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <div className="text-xs font-bold text-[#2c2118]">Tugas / Pekerjaan</div>
                        <div className="grid grid-cols-3 gap-1">
                          {(['auto', 'lumberjack', 'miner', 'farmer', 'weaver', 'crafter', 'cook', 'trader', 'guard'] as NpcJob[]).map((jobId) => {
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
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="text-xs font-bold text-[#2c2118]">Kemampuan Unik & Sihir</div>
                      <button
                        onClick={() => engine.triggerNpcMagic(snap.selectedNpc!.id)}
                        className="gold-button px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        title="Munculkan lingkaran sihir berputar sesuai warna kemampuan"
                      >
                        <Sparkles size={12} />
                        <span>Keluarkan Sihir</span>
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
                    <button
                      onClick={() => engine.triggerRandomEvent()}
                      className="wood-button mt-1 py-1.5 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles size={13} />
                      <span>Picu Event Acak</span>
                    </button>
                  </div>

                  <div>
                    <div className="text-xs font-bold text-[#2c2118] mb-1.5 flex items-center gap-1.5">
                      <ScrollText size={13} />
                      <span>Catatan Kerajaan</span>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {snap.chronicle.map((c) => (
                        <div key={c.id} className="text-[11px] text-[#453524] leading-snug border-b border-[#e5d7bb] pb-1">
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
