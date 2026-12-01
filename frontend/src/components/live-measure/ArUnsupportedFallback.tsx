import { ArrowLeft, Camera, ExternalLink, Smartphone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../primitives/Button';
import { motion } from 'framer-motion';

interface ArUnsupportedFallbackProps {
  /** The specific reason from checkArSupport(), shown under the main text. */
  reason?: string;
}

export function ArUnsupportedFallback({ reason }: ArUnsupportedFallbackProps) {
  return (
    <div className="flex min-h-[calc(100dvh-80px)] flex-col items-center justify-center gap-4 px-4 sm:px-6 py-8 text-center bg-bg w-full">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="max-w-md mx-auto w-full flex flex-col items-center"
      >
        <div className="w-20 h-20 bg-surface-raised rounded-full flex items-center justify-center mb-6 shadow-sm border border-border">
          <Smartphone size={36} strokeWidth={1.5} className="text-text-secondary" aria-hidden="true" />
        </div>

        <h1 className="text-2xl font-bold text-text-primary mb-3">Live AR is not available here</h1>

        <p className="text-[15px] text-text-secondary mb-3 leading-relaxed max-w-sm">
          Live AR measure works in Chrome on Android phones that support ARCore.
        </p>
        {reason && (
          <p className="text-sm text-text-tertiary mb-6 leading-relaxed max-w-sm">{reason}</p>
        )}

        <div className="w-full rounded-xl border border-border bg-surface-alt/50 p-4 mb-6 text-left space-y-2.5">
          <p className="text-xs font-medium text-text-secondary">
            Want to check if your browser or device supports Live AR?
          </p>
          <div className="flex flex-col gap-2">
            <a
              href="https://immersiveweb.dev/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-between text-xs font-medium text-accent hover:text-accent-hover transition-colors"
            >
              <span>Check WebXR &amp; AR browser support</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
            <a
              href="https://developers.google.com/ar/devices"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-between text-xs font-medium text-accent hover:text-accent-hover transition-colors"
            >
              <span>View list of ARCore supported devices</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="flex flex-col gap-3 w-full">
          <Link to="/history" className="w-full">
            <Button variant="primary" className="w-full" icon={<Camera size={18} />}>
              Measure from a photo
            </Button>
          </Link>
          <Link to="/" className="w-full">
            <Button variant="ghost" className="w-full" icon={<ArrowLeft size={16} />}>
              Back to home
            </Button>
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
