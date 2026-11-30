import { useEffect, useState } from 'react';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ArScene } from '../components/live-measure/ArScene';
import { ArUnsupportedFallback } from '../components/live-measure/ArUnsupportedFallback';
import { checkArSupport, type ArSupport } from '../lib/xrSupport';

export function LiveMeasurePage() {
  const [support, setSupport] = useState<ArSupport | null>(null);

  useEffect(() => {
    let alive = true;
    checkArSupport().then((result) => {
      if (alive) setSupport(result);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!support) {
    return <div className="min-h-screen bg-bg" />;
  }

  if (!support.supported) {
    return <ArUnsupportedFallback reason={support.message} />;
  }

  return (
    <ErrorBoundary>
      <ArScene />
    </ErrorBoundary>
  );
}
