import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Dropzone } from '../components/upload/Dropzone';
import { AdvancedOptions } from '../components/upload/AdvancedOptions';
import { Card } from '../components/primitives/Card';
import { Button } from '../components/primitives/Button';
import { Badge } from '../components/primitives/Badge';
import { Skeleton } from '../components/primitives/Skeleton';
import { useConfig, useStyles, useActiveProvider, useActiveTextProvider, useUsage } from '../api/queries';
import { useUIStore } from '../store/uiStore';
import { titleCase } from '../lib/utils';
import { useRequireAuthAction } from '../auth/useRequireAuthAction';
import type { CustomizationOptions } from '../api/types';
import { toHexColor, needsColorBorder, formatColorName } from '../utils/colorHelpers';
import { ProviderWarning } from '../components/common/ProviderWarning';


export function UploadPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { data: config } = useConfig();
  const { data: styles, isLoading: stylesLoading } = useStyles();
  const { data: activeImageProvider, isLoading: imageProviderLoading } = useActiveProvider();
  const { data: activeTextProvider, isLoading: textProviderLoading } = useActiveTextProvider();
  const { data: usage } = useUsage();

  // Derived state
  const hasImageProvider = activeImageProvider?.is_available ?? false;
  const hasTextProvider = activeTextProvider?.is_available ?? false;
  const providersLoading = imageProviderLoading || textProviderLoading;
  const hasAllProviders = hasImageProvider && hasTextProvider;


  const pendingFile = useUIStore((s) => s.pendingFile);
  const pendingPreviewUrl = useUIStore((s) => s.pendingPreviewUrl);
  const selectedStyleId = useUIStore((s) => s.selectedStyleId);
  const setPendingUpload = useUIStore((s) => s.setPendingUpload);
  const setSelectedStyle = useUIStore((s) => s.setSelectedStyle);



  const [customization, setCustomization] = useState<Partial<CustomizationOptions>>({});
  
  const canSubmit = !!pendingFile && !!selectedStyleId && hasAllProviders;
  const selectedStyle = styles?.find((s) => s.id === selectedStyleId);
  const requireAuth = useRequireAuthAction();
  const appliedInitialStyleRef = useRef(false);

  // Preselect style from ?style= query param or router state once styles load
  useEffect(() => {
    if (appliedInitialStyleRef.current || !styles || styles.length === 0) return;
    const requestedStyle =
      searchParams.get('style') ||
      (location.state as { selectedStyle?: string } | null)?.selectedStyle;
    if (!requestedStyle) {
      appliedInitialStyleRef.current = true;
      return;
    }
    const valid = styles.find((s) => s.id === requestedStyle);
    if (valid && !selectedStyleId) {
      setSelectedStyle(valid.id);
    }
    appliedInitialStyleRef.current = true;
  }, [styles, searchParams, location.state, selectedStyleId, setSelectedStyle]);

  // Define handleSubmit before the event listener so TypeScript sees it
  const handleSubmit = () => {
    if (!pendingFile || !selectedStyleId) return;
    navigate('/analysis', { state: { customization } });
  };

  // Resume pending action after sign in — re-register whenever handleSubmit changes (i.e. file/style changes)
  useEffect(() => {
    const handleResume = (e: Event) => {
      if ('detail' in e) {
        const detail = (e as CustomEvent).detail;
        if (detail?.type === 'analyze') {
          handleSubmit();
        }
      }
    };
    window.addEventListener('roomcanvas:resume-action', handleResume);
    return () => window.removeEventListener('roomcanvas:resume-action', handleResume);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleSubmit]);



  const handleFileAccepted = (file: File) => {
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    const url = URL.createObjectURL(file);
    setPendingUpload(file, url);
  };

  const handleRemove = () => {
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setPendingUpload(null, null);
  };

  const handleAnalyzeClick = () => {
    requireAuth(
      () => handleSubmit(),
      { type: 'analyze', payload: { file: pendingFile, style: selectedStyleId } }
    );
  };

  const budgetVariant = (tag: string) => {
    const t = tag.toLowerCase();
    if (t.includes('budget')) return 'success';
    if (t.includes('premium')) return 'accent';
    return 'info';
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-8 sm:py-12 md:py-20 page-enter">
      <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-semibold tracking-tight text-text-primary mb-3" style={{ lineHeight: 1.1 }}>
          New design
        </h1>
        <p className="text-base sm:text-lg text-text-secondary leading-relaxed px-4 sm:px-0">
          Add a photo, pick a style, then tell us anything we should know.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-8 lg:gap-12 xl:gap-16 items-start">
        
        {/* Left Col on Desktop / Step 2 on Mobile: Styles */}
        <section aria-labelledby="style-heading" className="order-2 lg:order-1">
          <div className="flex items-center gap-3 mb-4 sm:mb-6">
            <div className="flex items-center justify-center h-8 w-8 rounded-full bg-surface-alt border border-border text-sm font-semibold text-text-primary">2</div>
            <h2 id="style-heading" className="text-base sm:text-lg font-semibold text-text-primary">
              Pick a style
            </h2>
          </div>
          
          {stylesLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-[140px] rounded-2xl" />
              ))}
            </div>
          ) : (
            <div
              role="radiogroup"
              aria-label="Design style"
              className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4"
            >
              {/* Option to let AI decide without forcing a fixed style */}
              <Card
                key="auto"
                interactive
                selected={selectedStyleId === 'auto'}
                onClick={() => setSelectedStyle('auto')}
                role="radio"
                aria-checked={selectedStyleId === 'auto'}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedStyle('auto');
                  }
                }}
                className="sm:col-span-2 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 group active:scale-[0.99] transition-transform touch-manipulation"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-semibold text-text-primary">
                      No Fixed Style (Let AI Decide)
                    </h3>
                    <Badge variant="accent">Auto</Badge>
                  </div>
                  <p className="text-sm text-text-secondary leading-relaxed">
                    Keep your room&apos;s natural character, clear away clutter, and let AI choose fitting furniture and lighting.
                  </p>
                </div>
              </Card>

              {styles?.map((style) => (
                <Card
                  key={style.id}
                  interactive
                  selected={selectedStyleId === style.id}
                  onClick={() => setSelectedStyle(style.id)}
                  role="radio"
                  aria-checked={selectedStyleId === style.id}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedStyle(style.id);
                    }
                  }}
                  className="p-4 sm:p-5 flex flex-col gap-3 h-full group active:scale-[0.98] transition-transform touch-manipulation"
                >
                  <div className="w-full aspect-video rounded-xl overflow-hidden bg-surface-alt border border-border/60">
                    <img
                      src={`/styles/${style.id}.jpg`}
                      alt={titleCase(style.id)}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      loading="lazy"
                    />
                  </div>
                  <div className="flex items-start justify-between gap-3 w-full">
                    <h3 className="text-base sm:text-lg font-semibold text-text-primary leading-snug break-words">
                      {titleCase(style.id)}
                    </h3>
                    <Badge variant={budgetVariant(style.budget_tag) as any} dot className="flex-shrink-0 mt-0.5">
                      {style.budget_tag}
                    </Badge>
                  </div>
                  
                  <div className="flex-1 overflow-hidden">
                    <p className="text-sm text-text-secondary leading-relaxed">
                      {style.furniture.slice(0, 2).join(', ')}.
                    </p>
                  </div>
                  <div className="pt-1 flex justify-end">
                    <Link
                      to={`/styles/${style.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-xs font-medium text-accent hover:text-accent-hover transition-colors"
                    >
                      View style details →
                    </Link>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>

        {/* Right Col on Desktop / Step 1 on Mobile: Upload & Submit */}
        <section aria-labelledby="upload-heading" className="order-1 lg:order-2 lg:sticky lg:top-24">
          <div className="flex items-center gap-3 mb-4 sm:mb-6">
            <div className="flex items-center justify-center h-8 w-8 rounded-full bg-surface-alt border border-border text-sm font-semibold text-text-primary">1</div>
            <h2 id="upload-heading" className="text-base sm:text-lg font-semibold text-text-primary">
              Add a photo
            </h2>
          </div>

          <AnimatePresence mode="popLayout">
            {selectedStyle && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: 'auto', marginBottom: 20 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                className="overflow-hidden"
              >
                <div className="bg-surface rounded-2xl border border-accent/20 ring-1 ring-accent/10 p-4 sm:p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-semibold text-text-primary">
                      {titleCase(selectedStyle.id)}
                    </span>
                    <Badge variant="outline" className="text-[10px] uppercase tracking-wider py-0.5">Palette</Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedStyle.palette.map((color, i) => {
                      const hexColor = toHexColor(color);
                      const hasBorder = needsColorBorder(hexColor);
                      return (
                        <div
                          key={i}
                          className={`h-9 w-9 rounded-lg shadow-sm transition-transform hover:scale-110 ${
                            hasBorder ? 'border border-border/40' : ''
                          }`}
                          style={{ backgroundColor: hexColor }}
                          title={formatColorName(color)}
                          aria-label={`${formatColorName(color)} color swatch`}
                          role="img"
                        />
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          
          <div className="bg-surface rounded-2xl border border-border p-4 sm:p-5 shadow-sm mb-5 sm:mb-6">
            <Dropzone
              onFileAccepted={handleFileAccepted}
              maxSizeMB={config?.max_upload_mb ?? 10}
              allowedTypes={config?.allowed_types ?? ['image/jpeg', 'image/png', 'image/webp']}
              previewUrl={pendingPreviewUrl ?? undefined}
              onRemove={handleRemove}
            />
          </div>

          <div className="mb-5">
            <AdvancedOptions value={customization} onChange={setCustomization} />
          </div>

          <div className="flex flex-col gap-2 mt-4 pt-4 border-t border-border">
            {!providersLoading && !hasAllProviders && (
              <ProviderWarning className="mb-2" />
            )}
            
            <Button
              type="button"
              variant="primary"
              size="lg"
              onClick={handleAnalyzeClick}
              disabled={!canSubmit || providersLoading}
              loading={providersLoading}
              className="w-full h-[52px]"
            >
              Create my design
            </Button>

            {usage && usage.source === 'platform' && (
              <p className="text-xs text-text-secondary text-center">
                {usage.kill_switch
                  ? 'Free designs are paused for today. Use your own key in Settings.'
                  : `${Math.max(0, usage.limit_today - usage.used_today)} of ${usage.limit_today} free designs left today`}
              </p>
            )}

            <AnimatePresence>
              {!canSubmit && hasAllProviders && (
                <motion.p 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="text-sm text-text-tertiary text-center px-4" 
                  aria-live="polite"
                >
                  {!selectedStyleId && !pendingFile
                    ? 'Select a style and upload a photo.'
                    : !selectedStyleId
                    ? 'Select a design style to continue.'
                    : 'Upload a room photo to continue.'}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </section>
      </div>
    </div>
  );
}
