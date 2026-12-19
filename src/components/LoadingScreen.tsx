import { TitleLockup } from './Icons';

interface LoadingScreenProps {
  progress: number; // 0..100
  stageText: string;
  tipText: string;
  seed: string;
}

export function LoadingScreen({ progress, stageText, tipText, seed }: LoadingScreenProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6"
      style={{
        background: 'radial-gradient(circle at center, #384a36 0%, #243326 65%, #172118 100%)',
      }}
    >
      <div className="flex flex-col items-center gap-6 max-w-sm w-full animate-modal-in">
        <TitleLockup />

        <div className="parchment-panel rounded-xl p-5 w-full flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs font-semibold text-[#4f3d28]">
            <span>{stageText}</span>
            <span className="font-mono-num text-[#2c2118]">{clamped}%</span>
          </div>

          <div className="w-full h-3 bg-[#dfd2b6] rounded-full overflow-hidden border border-[#bfa984]">
            <div
              className="h-full rounded-full transition-[width] duration-150 ease-out"
              style={{
                width: `${clamped}%`,
                background: 'linear-gradient(90deg, #b87e1b 0%, #e0ab3b 100%)',
              }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#755f43]">
            <span>Seed Dunia</span>
            <span className="font-mono-num font-semibold text-[#3d2e1e]">{seed}</span>
          </div>
        </div>

        <p className="text-xs text-[#f2e8d2]/85 text-center leading-relaxed max-w-xs">
          {tipText}
        </p>
      </div>
    </div>
  );
}
