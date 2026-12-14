import { useEffect } from 'react';
import { BRAND } from './config/brand';
import { SupermarketScene } from './game/Scene';
import { useGameStore } from './store/gameStore';
import { CartPanel } from './ui/CartPanel';
import { HUD } from './ui/HUD';
import { LoadingScreen } from './ui/LoadingScreen';
import { MobileControls } from './ui/MobileControls';
import { Onboarding } from './ui/Onboarding';
import { POSScreen } from './ui/POSScreen';
import { Receipt } from './ui/Receipt';
import { StartScreen } from './ui/StartScreen';

export default function App() {
  const screen = useGameStore((s) => s.screen);
  const webglLost = useGameStore((s) => s.webglLost);

  // Mirror game state machine on document.body.dataset.state for predictable transitions & testing
  useEffect(() => {
    document.body.dataset.state = screen;
  }, [screen]);

  // Sync page title with brand.ts so single-file rebranding updates browser chrome too
  useEffect(() => {
    document.title = `${BRAND.storeName} — Interactive 3D Supermarket`;
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#14171A]">
      {/* Isolated 3D WebGL viewport — never unmounts on HUD state updates */}
      <SupermarketScene />

      {/* 2D Game Shell & Overlays */}
      <LoadingScreen />
      <StartScreen />
      <HUD />
      <Onboarding />
      <MobileControls />
      <CartPanel />
      <POSScreen />
      <Receipt />

      {/* Graceful WebGL Context Lost Fallback */}
      {webglLost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-[#141A1E] text-[#F5F1E8]"
          role="alert"
        >
          <div className="max-w-sm text-center">
            <h2 className="font-display text-lg font-bold">3D Graphics Context Paused</h2>
            <p className="mt-2 text-xs text-[#A3B1B8]">
              Your browser paused WebGL rendering. Reload the page to restore the 3D supermarket view.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-5 py-2.5 rounded-md text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: BRAND.primaryColor }}
            >
              Reload Store
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
