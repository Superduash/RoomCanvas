import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles, Camera, Palette, Ruler, SplitSquareHorizontal,
  ChevronRight, ChevronLeft, X, Check
} from 'lucide-react';
import { Button } from '../primitives/Button';

interface TourStep {
  title: string;
  subtitle: string;
  description: string;
  tips: string[];
  icon: typeof Sparkles;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: '1. Photograph Your Room',
    subtitle: 'Preserving Your True Architecture',
    description:
      'Snap your room from a corner at eye level with the lights turned on. Our spatial model locks your walls, ceiling, windows, and doors in place while swapping out clutter.',
    tips: [
      'Capture where the floor meets two walls for optimal depth mapping',
      'Wide-angle phone camera shots work best',
      'No need to clean up first — the AI clears movable clutter'
    ],
    icon: Camera,
  },
  {
    title: '2. Curate Your Aesthetic',
    subtitle: 'From Minimalist to Luxury Contemporary',
    description:
      'Choose from curated interior styles or input your exact color palette, material preferences, and budget tier. Each style is backed by real designer templates.',
    tips: [
      'Set budget tier from Budget to Premium',
      'Specify must-have pieces like an L-shaped sofa or study desk',
      'Choose lighting moods like warm 3000K or natural daylight'
    ],
    icon: Palette,
  },
  {
    title: '3. Measure with Precision',
    subtitle: 'Augmented Reality & Photo Measure',
    description:
      'Use the Live AR tool to measure wall lengths, window frames, and clearances on WebXR devices with magnetic corner snapping and draggable endpoints.',
    tips: [
      'Snap endpoints directly to existing corners',
      'Toggle metric (meters/cm) or imperial (feet/inches) anytime',
      'Tap any line to adjust or extend it without restarting'
    ],
    icon: Ruler,
  },
  {
    title: '4. Compare & Inspect Renders',
    subtitle: '1:1 Visual Superimposition',
    description:
      'Wipe smoothly across the Compare Slider to see before & after at identical scale. Toggle side-by-side or final render modes with high-definition clarity.',
    tips: [
      'Both images are locked to the exact same rendered scale',
      'Drag smoothly on touchscreens or use Left/Right arrow keys',
      'Export high-resolution images for contractors and furniture shopping'
    ],
    icon: SplitSquareHorizontal,
  },
  {
    title: '5. Iterative Design Timeline',
    subtitle: 'Refine in Plain English',
    description:
      'Don’t like a coffee table? Ask to swap it for a round walnut table or add recessed lighting. Every change creates a version in your timeline so you never lose progress.',
    tips: [
      'Type natural language edits in the Refinement panel',
      'Right-click or tap the 3-dots on library cards to rename or duplicate',
      'Compare different style variations side-by-side'
    ],
    icon: Sparkles,
  },
];

const TOUR_STORAGE_KEY = 'roomcanvas_tour_completed';

export function OnboardingTour() {
  const [isOpen, setIsOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    // Check if tour should auto-open on first visit
    try {
      const completed = localStorage.getItem(TOUR_STORAGE_KEY);
      if (!completed) {
        // Small delay so page mounts smoothly before tour appears
        const timer = setTimeout(() => setIsOpen(true), 1200);
        return () => clearTimeout(timer);
      }
    } catch {
      // localStorage may be disabled in private browsing
    }
  }, []);

  useEffect(() => {
    const handleStartTour = () => {
      setCurrentStep(0);
      setIsOpen(true);
    };

    window.addEventListener('roomcanvas:start-tour', handleStartTour);
    return () => window.removeEventListener('roomcanvas:start-tour', handleStartTour);
  }, []);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    } catch {}
  }, []);

  const handleNext = () => {
    if (currentStep < TOUR_STEPS.length - 1) {
      setCurrentStep((c) => c + 1);
    } else {
      handleClose();
    }
  };

  const handlePrev = () => {
    if (currentStep > 0) {
      setCurrentStep((c) => c - 1);
    }
  };

  const step = TOUR_STEPS[currentStep];
  const StepIcon = step.icon;

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6">
          {/* Backdrop blur */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="absolute inset-0 bg-black/75 backdrop-blur-md"
          />

          {/* Modal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border border-accent/25 bg-surface/95 p-6 sm:p-8 shadow-2xl backdrop-blur-2xl text-text-primary"
            role="dialog"
            aria-modal="true"
            aria-label="RoomCanvas Tour"
          >
            {/* Top Bar */}
            <div className="flex items-center justify-between mb-6 pb-4 border-b border-border/60">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/15 text-accent text-xs font-bold">
                  {currentStep + 1}
                </span>
                <span className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                  Step {currentStep + 1} of {TOUR_STEPS.length}
                </span>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg p-1.5 text-text-tertiary hover:text-text-primary hover:bg-surface-alt transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label="Close tour"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Step Content */}
            <div className="space-y-4 mb-8">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent-subtle border border-accent/20 text-accent">
                  <StepIcon className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg sm:text-xl font-bold tracking-tight text-text-primary">
                    {step.title}
                  </h2>
                  <p className="text-xs font-medium text-accent">
                    {step.subtitle}
                  </p>
                </div>
              </div>

              <p className="text-sm text-text-secondary leading-relaxed">
                {step.description}
              </p>

              {/* Designer tips list */}
              <div className="rounded-xl bg-surface-alt/60 border border-border/80 p-4 space-y-2 mt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                  Pro Tips:
                </p>
                <ul className="space-y-1.5">
                  {step.tips.map((tip, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-text-secondary leading-normal">
                      <Check className="h-3.5 w-3.5 text-accent shrink-0 mt-0.5" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Bottom Controls */}
            <div className="flex items-center justify-between pt-2">
              {/* Step indicator dots */}
              <div className="flex items-center gap-1.5">
                {TOUR_STEPS.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setCurrentStep(i)}
                    aria-label={`Go to step ${i + 1}`}
                    className={`h-2 rounded-full transition-all ${
                      i === currentStep
                        ? 'w-6 bg-accent'
                        : 'w-2 bg-border-strong hover:bg-text-tertiary'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2">
                {currentStep > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handlePrev}
                    icon={<ChevronLeft className="h-3.5 w-3.5" />}
                  >
                    Back
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleNext}
                  className="shadow-sm"
                >
                  {currentStep === TOUR_STEPS.length - 1 ? (
                    'Get Started'
                  ) : (
                    <span className="flex items-center gap-1">
                      Next <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  )}
                </Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function triggerTour() {
  window.dispatchEvent(new CustomEvent('roomcanvas:start-tour'));
}
