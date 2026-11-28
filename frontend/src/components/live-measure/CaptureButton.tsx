import { Plus } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useCallback } from 'react';

interface CaptureButtonProps {
  onClick: () => void;
  disabled?: boolean;
}

export function CaptureButton({ onClick, disabled }: CaptureButtonProps) {
  const handleClick = useCallback(() => {
    if (disabled) return;

    if (typeof window !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(35);
    }

    onClick();
  }, [disabled, onClick]);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        handleClick();
      }}
      disabled={disabled}
      aria-label="Capture Point"
      className={cn(
        'fixed bottom-[max(24px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 flex items-center justify-center rounded-full w-[74px] h-[74px] shadow-[0_8px_30px_rgba(0,0,0,0.35)] transition-transform duration-150 select-none',
        disabled
          ? 'bg-white/20 text-white/40 cursor-not-allowed border-4 border-white/20 scale-95'
          : 'bg-white text-slate-900 hover:bg-white/95 cursor-pointer border-[5px] border-white/50 ring-2 ring-white/40 active:scale-90'
      )}
      style={{ touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
    >
      <Plus size={34} strokeWidth={2.5} />
    </button>
  );
}
