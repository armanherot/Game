import { useState } from 'react';
import { BookOpen, ChevronLeft, Dices, Play, Plus, RotateCcw } from 'lucide-react';
import { randomSeedText } from '../game/rng';
import { TitleLockup } from './Icons';

interface TitleOverlayProps {
  initialSeed: string;
  hasSavedWorld: boolean;
  onStart: (seed: string) => void;
  onContinue: () => void;
}

const SEED_PRESETS = [
  { label: 'Lembah Subur', seed: 'LEMBAH-108' },
  { label: 'Pulau Emas', seed: 'EMAS-777' },
  { label: 'Rimba Purba', seed: 'RIMBA-404' },
];

export function TitleOverlay({ initialSeed, hasSavedWorld, onStart, onContinue }: TitleOverlayProps) {
  const [screen, setScreen] = useState<'menu' | 'new_game' | 'guide'>('menu');
  const [seed, setSeed] = useState(initialSeed);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart(seed.trim() || initialSeed);
  };

  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 pointer-events-none">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(circle at center, rgba(22, 20, 14, 0.42) 0%, rgba(16, 20, 14, 0.2) 58%, rgba(14, 18, 12, 0.48) 100%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center gap-5 max-w-md w-full pointer-events-auto animate-modal-in">
        <TitleLockup />

        {screen === 'menu' && (
          <div className="w-full max-w-xs flex flex-col gap-2.5 mt-1">
            <button
              type="button"
              onClick={() => setScreen('new_game')}
              className="gold-button w-full py-3 px-6 rounded-lg font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus size={18} />
              <span>Game Baru</span>
            </button>

            {hasSavedWorld && (
              <button
                type="button"
                onClick={onContinue}
                className="wood-button w-full py-2.5 px-5 rounded-lg text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw size={15} />
                <span>Lanjutkan Simpanan</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setScreen('guide')}
              className="parchment-panel w-full py-2.5 px-5 rounded-lg text-sm font-semibold text-[#3a2a1e] flex items-center justify-center gap-2 cursor-pointer hover:bg-[#fcf6e8] transition-colors"
            >
              <BookOpen size={15} />
              <span>Cara Bermain</span>
            </button>
          </div>
        )}

        {screen === 'new_game' && (
          <form onSubmit={handleSubmit} className="parchment-panel rounded-xl p-5 w-full max-w-sm flex flex-col gap-3.5 animate-modal-in">
            <div className="flex items-center justify-between border-b border-[#d4c3a3] pb-2">
              <button
                type="button"
                onClick={() => setScreen('menu')}
                className="flex items-center gap-1 text-xs font-semibold text-[#6e563a] hover:text-[#2c2118] cursor-pointer"
              >
                <ChevronLeft size={14} />
                <span>Kembali</span>
              </button>
              <h2 className="font-display text-lg font-bold text-[#2c2118]">Game Baru</h2>
              <span className="w-12" aria-hidden="true" />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="world-seed-input" className="text-xs font-semibold text-[#5e4a33]">
                Masukkan Seed Dunia
              </label>
              <div className="bg-[#fffaf0] border border-[#c4b08d] rounded-lg p-1 flex items-center gap-1">
                <input
                  id="world-seed-input"
                  type="text"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value.toUpperCase().slice(0, 18))}
                  placeholder="SURYA-408"
                  className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-sm font-mono-num font-semibold text-[#2c2118] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setSeed(randomSeedText())}
                  title="Acak seed dunia"
                  className="p-2 rounded-md hover:bg-[#e5d8bc] text-[#59442d] transition-colors shrink-0 cursor-pointer"
                >
                  <Dices size={16} />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[#5e4a33]">Pilihan Seed Cepat</span>
              <div className="grid grid-cols-3 gap-1.5">
                {SEED_PRESETS.map((p) => (
                  <button
                    key={p.seed}
                    type="button"
                    onClick={() => setSeed(p.seed)}
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      seed === p.seed
                        ? 'bg-[#efe1be] border-[#b8861e] text-[#2c2118]'
                        : 'bg-[#faf3e4] border-[#d4c3a3] text-[#5c4832] hover:bg-[#f2e6ca]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="gold-button w-full py-2.5 px-6 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer mt-1"
            >
              <Play size={16} fill="currentColor" />
              <span>Mulai Kerajaan</span>
            </button>
          </form>
        )}

        {screen === 'guide' && (
          <div className="parchment-panel rounded-xl p-5 w-full max-w-sm flex flex-col gap-3 animate-modal-in">
            <div className="flex items-center justify-between border-b border-[#d4c3a3] pb-2">
              <button
                type="button"
                onClick={() => setScreen('menu')}
                className="flex items-center gap-1 text-xs font-semibold text-[#6e563a] hover:text-[#2c2118] cursor-pointer"
              >
                <ChevronLeft size={14} />
                <span>Kembali</span>
              </button>
              <h2 className="font-display text-lg font-bold text-[#2c2118]">Cara Bermain</h2>
              <span className="w-12" aria-hidden="true" />
            </div>

            <div className="text-xs text-[#4a3a28] leading-relaxed flex flex-col gap-2">
              <p><strong>Peta Tak Terbatas:</strong> Tiap seed membentuk bioma, nama bangunan, alat, dan kemampuan warga yang unik.</p>
              <p><strong>Bangun, Putar & Gabung:</strong> Tekan <strong>R</strong> untuk memutar bangunan. Bangun bersebelahan untuk menggabungkannya secara prosedural!</p>
              <p><strong>Bongkar:</strong> Pakai alat <strong>Bongkar (X)</strong> untuk merapikan gubuk liar & jalan setapak buatan warga.</p>
              <p><strong>Warga, Penjaga & Saudagar:</strong> Atur protokol warga (<em>Bebas</em>, <em>Berkumpul</em>, <em>Diam</em>). Penjaga menghalau pengganggu ringan di perbatasan.</p>
            </div>

            <button
              type="button"
              onClick={() => setScreen('new_game')}
              className="gold-button w-full py-2 px-4 rounded-lg font-semibold text-sm cursor-pointer"
            >
              Lanjut ke Game Baru
            </button>
          </div>
        )}

        <p
          className="text-xs text-[#f5ebd6]/90 tracking-wide text-center"
          style={{ textShadow: '0 1px 6px rgba(14, 12, 8, 0.85)' }}
        >
          Geser / Cubit Peta · Ketuk Bangun · R Putar · X Bongkar · Esc / Back Jeda
        </p>
      </div>
    </div>
  );
}
