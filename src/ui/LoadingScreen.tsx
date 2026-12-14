import { BRAND } from '../config/brand';
import { useGameStore } from '../store/gameStore';
import { BrandCrest } from './Icons';

export function LoadingScreen() {
  const screen = useGameStore((s) => s.screen);
  const progress = useGameStore((s) => s.loadingProgress);
  const stage = useGameStore((s) => s.loadingStage);

  if (screen !== 'loading') return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#141A1E] text-[#F5F1E8] px-6"
      role="status"
      aria-live="polite"
    >
      <div className="w-full max-w-sm flex flex-col items-center">
        <BrandCrest className="w-12 h-12 mb-5" />
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F5F1E8]">
          {BRAND.storeName}
        </h1>
        <p className="mt-1 text-sm text-[#A5B1B8]">{BRAND.tagline}</p>

        <div className="w-full mt-8 h-1.5 bg-[#253037] overflow-hidden rounded-sm">
          <div
            className="h-full transition-transform duration-200 origin-left"
            style={{
              backgroundColor: BRAND.primaryColor,
              transform: `scaleX(${Math.max(0.06, progress / 100)})`,
            }}
          />
        </div>

        <div className="w-full mt-3 flex items-center justify-between text-xs text-[#8D9BA3]">
          <span>{stage}</span>
          <span className="font-mono-num">{Math.round(progress)}%</span>
        </div>
      </div>
    </div>
  );
}
