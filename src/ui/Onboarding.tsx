import { AnimatePresence, motion } from 'framer-motion';
import { BRAND } from '../config/brand';
import { useGameStore } from '../store/gameStore';

interface OnboardingStepCopy {
  readonly title: string;
  readonly detail: string;
  readonly touchTitle: string;
  readonly touchDetail: string;
}

const STEPS: readonly OnboardingStepCopy[] = [
  {
    title: 'Move with WASD',
    detail: 'Walk forward into the aisles, or click Quick Tour to jump straight to a shelf.',
    touchTitle: 'Move with Joystick',
    touchDetail: 'Use the left stick to walk and drag right to look around.',
  },
  {
    title: 'Press E to pick',
    detail: 'Aim within 2.5m of any product on a shelf and press E to add it to your cart.',
    touchTitle: 'Tap Pick to add',
    touchDetail: 'Aim at any shelf product and tap the Pick button to add it.',
  },
  {
    title: 'Go to POS to pay',
    detail: 'Walk to the glowing POS counters near the exit (or use Quick Tour) for billing.',
    touchTitle: 'Head to POS to pay',
    touchDetail: 'Walk to the glowing POS counters or tap Quick Tour for checkout.',
  },
];

/**
 * Guided 3-step onboarding banner anchored cleanly at top-center during gameplay.
 * Advances automatically as the player moves, picks their first item, and reaches POS.
 */
export function Onboarding() {
  const screen = useGameStore((s) => s.screen);
  const onboardingStep = useGameStore((s) => s.onboardingStep);
  const onboardingDismissed = useGameStore((s) => s.onboardingDismissed);
  const isTouchDevice = useGameStore((s) => s.isTouchDevice);
  const dismissOnboarding = useGameStore((s) => s.dismissOnboarding);

  const visible =
    screen === 'playing' && !onboardingDismissed && onboardingStep < STEPS.length;
  const activeStep = STEPS[Math.min(onboardingStep, STEPS.length - 1)];

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={`onboarding-step-${onboardingStep}`}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="fixed bottom-4 right-5 z-20 pointer-events-auto hidden md:block"
          data-testid="onboarding-guide"
          data-step={onboardingStep}
        >
          <div
            className="px-4 py-2.5 rounded-md border border-white/16 text-[#F5F1E8] w-[300px]"
            style={{ backgroundColor: 'rgba(18, 25, 29, 0.92)' }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="font-mono-num text-[11px] font-semibold text-[#5EEAD4]">
                  {onboardingStep + 1}/3
                </span>
                <span className="font-display text-xs font-bold tracking-tight">
                  {isTouchDevice ? activeStep.touchTitle : activeStep.title}
                </span>
              </div>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  dismissOnboarding();
                }}
                className="text-[11px] text-[#9AA8B0] hover:text-white transition-colors cursor-pointer"
              >
                Skip
              </button>
            </div>

            <p className="mt-1 text-[11px] text-[#B8C4CB] leading-snug">
              {isTouchDevice ? activeStep.touchDetail : activeStep.detail}
            </p>

            {/* Step progress segments */}
            <div className="mt-2 grid grid-cols-3 gap-1.5" aria-hidden="true">
              {STEPS.map((_, idx) => (
                <div
                  key={idx}
                  className="h-1 rounded-sm transition-colors"
                  style={{
                    backgroundColor:
                      idx <= onboardingStep
                        ? BRAND.primaryColor
                        : 'rgba(255, 255, 255, 0.14)',
                  }}
                />
              ))}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
