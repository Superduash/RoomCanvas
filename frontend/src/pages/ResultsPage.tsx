import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link, useSearchParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Download, Check, RefreshCw, Share2, ChevronLeft, AlertTriangle, Layers, Clock, Sparkles,
  SplitSquareHorizontal, Image as ImageIcon, ArrowLeftRight, Trash2, Edit2, Copy, Ruler
} from 'lucide-react';
import { Dialog } from '../components/primitives/Dialog';
import React, { Suspense } from 'react';
import { AnalysisStepper } from '../components/analysis/AnalysisStepper';
import { CompareSliderSkeleton } from '../components/results/CompareSlider';
const CompareSlider = React.lazy(() => import('../components/results/CompareSlider').then(m => ({ default: m.CompareSlider })));
const DesignEditorPanel = React.lazy(() => import('../components/refine/DesignEditorPanel').then(m => ({ default: m.DesignEditorPanel })));
import {
  FurnitureList, DimensionCard, PaletteSwatches, BudgetCard, TextBlock, DesignRationale
} from '../components/results/RecommendationPanel';
import { DesignAssistantChat } from '../components/results/DesignAssistantChat';
import { MeasurementOverlay } from '../components/measurement/MeasurementOverlay';
import { Button } from '../components/primitives/Button';
import { Badge } from '../components/primitives/Badge';
import { Skeleton, SkeletonText } from '../components/primitives/Skeleton';
import {
  useProjectTimeline,
  useGenerateDesign,
  useDeleteGeneration,
  useDeleteRefinement,
  useRenameGeneration,
  useDuplicateProject,
  useDeleteProject,
  useActiveProvider,
  useActiveTextProvider,
  useUserPreferences
} from '../api/queries';
import { useUIStore } from '../store/uiStore';
import { resolveImageUrl } from '../api/client';
import { formatRelativeTime } from '../lib/utils';
import type { AnalyzeResponse } from '../api/types';
import { toast } from '../lib/toast';
import { getFriendlyApiError, getGenerationErrorInfo } from '../utils/errors';
import { CopyDetailsButton } from '../components/common/CopyDetailsButton';
import { formatStyleName, getProjectDisplayTitle } from '../utils/formatters';
import { toId } from '../utils/ids';

type ViewMode = 'compare' | 'side-by-side' | 'generated';

export function ResultsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const safeId = toId(projectId);
  const versionParam = searchParams.get('v');
  const requestedVersionId = toId(versionParam);

  const setActiveGenerationId = useUIStore((s) => s.setActiveGenerationId);
  const lastCustomizationMap = useUIStore((s) => s.lastCustomization);
  const [viewMode, setViewMode] = useState<ViewMode>('compare');
  const [showMenuForId, setShowMenuForId] = useState<number | null>(null);
  const [downloadDone, setDownloadDone] = useState(false);
  const [showMeasurement, setShowMeasurement] = useState(false);

  const { data: activeProvider, isLoading: providerLoading } = useActiveProvider();
  const hasProvider = activeProvider?.is_available ?? false;

  const { data: activeTextProvider } = useActiveTextProvider();
  const { data: userPrefs } = useUserPreferences(true);

  // Fetch the entire project timeline
  const { data: projectDetails, isLoading, isError } = useProjectTimeline(safeId);

  // Determine the active generation based on URL param or default to latest
  const activeGeneration = useMemo(() => {
    if (!projectDetails) return null;
    if (requestedVersionId) {
      const found = projectDetails.timeline.find(g => g.id === requestedVersionId);
      if (found) return found;
    }
    return projectDetails.project.latest_generation;
  }, [projectDetails, requestedVersionId]);

  // Sync to store for other components (like RefinementPanel which needs the specific generation ID)
  useEffect(() => {
    if (activeGeneration) setActiveGenerationId(activeGeneration.id);
    return () => setActiveGenerationId(null);
  }, [activeGeneration, setActiveGenerationId]);

  // Notify once when active generation transitions from pending/analyzed -> completed
  const prevStatusRef = useRef<{ id: number; status: string } | null>(null);
  useEffect(() => {
    if (!activeGeneration) return;
    const prev = prevStatusRef.current;
    if (
      prev &&
      prev.id === activeGeneration.id &&
      (prev.status === 'pending' || prev.status === 'analyzed') &&
      activeGeneration.status === 'completed'
    ) {
      toast.success('Your design is ready');
    }
    prevStatusRef.current = { id: activeGeneration.id, status: activeGeneration.status };
  }, [activeGeneration]);

  const navigate = useNavigate();
  const generateDesign = useGenerateDesign();
  const deleteGeneration = useDeleteGeneration();
  const deleteRefinement = useDeleteRefinement();
  const renameGen = useRenameGeneration();
  const duplicateProject = useDuplicateProject();
  const deleteProject = useDeleteProject();

  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');

  // Parse analysis JSON once for the active generation
  const analysisData = useMemo<AnalyzeResponse | null>(() => {
    if (!activeGeneration?.analysis_json) return null;
    try {
      return JSON.parse(activeGeneration.analysis_json) as AnalyzeResponse;
    } catch {
      return null;
    }
  }, [activeGeneration?.id, activeGeneration?.analysis_json]);

  const handleDeleteVersion = async (generationId: number) => {
    if (!projectDetails) return;
    try {
      const isRoot = projectDetails.timeline.find(g => g.id === generationId)?.parent_generation_id === null;
      if (isRoot) {
        await deleteGeneration.mutateAsync(generationId);
      } else {
        await deleteRefinement.mutateAsync(generationId);
      }
      toast.success('Version deleted.');

      // If we just deleted the active version, navigate away so we don't land on a dead page.
      if (activeGeneration?.id === generationId) {
        const remainingTimeline = projectDetails.timeline.filter(g => g.id !== generationId);
        if (remainingTimeline.length > 0) {
          // Go to the latest generation in the remaining timeline
          const nextTarget = remainingTimeline[remainingTimeline.length - 1];
          setSearchParams({ v: nextTarget.id.toString() }, { replace: true });
        } else {
          // Fallback to history if everything is somehow gone (shouldn't happen since root isn't deletable if it has children)
          navigate('/history', { replace: true });
        }
      }
    } catch (err) {
      toast.error('Failed to delete version.');
    }
  };

  if (isLoading) {
    return <ResultsSkeleton />;
  }

  // Bad URL param (NaN or missing ID) — redirect to history
  if (!safeId) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center page-enter">
        <div className="h-16 w-16 rounded-2xl bg-surface-alt border border-border flex items-center justify-center mb-6 shadow-sm">
          <AlertTriangle className="h-7 w-7 text-text-tertiary" />
        </div>
        <h1 className="text-xl font-semibold text-text-primary mb-2">Invalid project</h1>
        <p className="text-base text-text-secondary mb-8">This link doesn't point to a valid project.</p>
        <Link to="/history"><Button variant="primary" size="lg">Back to History</Button></Link>
      </div>
    );
  }

  // Only show the error screen when we're certain it's a real error (confirmed by React Query
  // after all retries), not a transient race right after navigation.
  if ((isError && !projectDetails) || (!isLoading && !isError && !projectDetails)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center page-enter">
        <div className="h-16 w-16 rounded-2xl bg-surface-alt border border-border flex items-center justify-center mb-6 shadow-sm">
          <AlertTriangle className="h-7 w-7 text-text-tertiary" />
        </div>
        <h1 className="text-xl font-semibold text-text-primary mb-2">Couldn't load this project</h1>
        <p className="text-base text-text-secondary mb-8">This project might have been deleted or never completed.</p>
        <Link to="/history"><Button variant="primary" size="lg">Back to History</Button></Link>
      </div>
    );
  }

  // Data not ready yet — show skeleton while query refetches
  if (!projectDetails || !activeGeneration) {
    return <ResultsSkeleton />;
  }

  const project = projectDetails.project;
  const timeline = projectDetails.timeline;

  const isCompleted = activeGeneration.status === 'completed';
  const isPersonal = activeGeneration.status === 'personal';
  const isFailed = activeGeneration.status === 'failed' || activeGeneration.status === 'failed_analysis';
  const isRootGeneration = activeGeneration.parent_generation_id === null;
  const isRefinement = !isRootGeneration;

  // Use selected variation if set, otherwise fall back to first
  const variation = activeGeneration.selected_variation_id
    ? (activeGeneration.variations.find(v => v.id === activeGeneration.selected_variation_id) ?? activeGeneration.variations[0])
    : activeGeneration.variations[0];

  // The original image for the compare slider is ALWAYS the root project's image
  const originalSrc = resolveImageUrl(project.original_image_path);
  const generatedSrc = variation ? resolveImageUrl(variation.image_path) : '';

  const handleDownload = async () => {
    const url = generatedSrc || originalSrc;
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `roomcanvas-${activeGeneration.id}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      setDownloadDone(true);
      setTimeout(() => setDownloadDone(false), 1200);
    } catch {
      toast.error('Download failed — try right-clicking the image and saving.');
    }
  };

  const canShareFile = typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function';

  const handleShare = async () => {
    const url = generatedSrc || originalSrc;
    if (!url || !canShareFile) return;
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const file = new File([blob], `roomcanvas-${activeGeneration.id}.jpg`, { type: blob.type || 'image/jpeg' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ title: 'RoomCanvas Design', files: [file] });
      }
    } catch {
      // User cancelled
    }
  };

  const handleGenerateAgain = async () => {
    try {
      const result = await generateDesign.mutateAsync({ analysisId: activeGeneration.id, forceNew: true });
      toast.success('New version started.');
      setSearchParams({ v: result.id.toString() });
    } catch (err) {
      toast.error(getFriendlyApiError(err, 'Failed to regenerate'));
    }
  };



  const projectTitle = getProjectDisplayTitle(project.room_type_detected, activeGeneration.analysis_json);
  // True when we have no real title yet (still generating / analysis pending)
  const titleIsPending = projectTitle === 'Untitled Design' && (activeGeneration.status === 'pending' || activeGeneration.status === 'analyzed');

  const handleRenameProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTitle.trim()) return;
    try {
      await renameGen.mutateAsync({ id: project.id, title: renameTitle.trim() });
      setRenameOpen(false);
      toast.success('Project renamed');
    } catch (err) {
      toast.error(getFriendlyApiError(err, 'Failed to rename project'));
    }
  };

  const handleDuplicateProject = async () => {
    try {
      const copy = await duplicateProject.mutateAsync(project.id);
      toast.success('Project duplicated');
      navigate(`/results/${copy.id}`);
    } catch (err) {
      toast.error(getFriendlyApiError(err, 'Failed to duplicate project'));
    }
  };

  const handleDeleteProject = async () => {
    try {
      await deleteProject.mutateAsync(project.id);
      setDeleteProjectOpen(false);
      toast.success('Project deleted');
      navigate('/history');
    } catch (err) {
      toast.error(getFriendlyApiError(err, 'Failed to delete project'));
    }
  };

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-10 page-enter">
      {/* Breadcrumb & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/history">
            <Button variant="ghost" size="sm" icon={<ChevronLeft className="h-4 w-4" />} className="px-2">
              Library
            </Button>
          </Link>
          <span className="text-text-tertiary">/</span>
          <span className="text-sm font-medium text-text-primary truncate">
            {titleIsPending ? <Skeleton className="h-4 w-32 inline-block" /> : projectTitle}
          </span>
        </div>

        {/* Action row */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setRenameTitle(projectTitle);
              setRenameOpen(true);
            }}
            icon={<Edit2 className="h-4 w-4" />}
          >
            Rename
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleDuplicateProject}
            loading={duplicateProject.isPending}
            icon={<Copy className="h-4 w-4" />}
          >
            Duplicate
          </Button>
          {isCompleted && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleDownload}
              icon={
                <AnimatePresence mode="wait">
                  {downloadDone
                    ? <motion.span key="check" initial={{ scale: 0 }} animate={{ scale: 1 }}><Check className="h-4 w-4 text-success" /></motion.span>
                    : <motion.span key="dl"><Download className="h-4 w-4" /></motion.span>
                  }
                </AnimatePresence>
              }
            >
              Download
            </Button>
          )}
          {isCompleted && canShareFile && (
            <Button variant="secondary" size="sm" onClick={handleShare} icon={<Share2 className="h-4 w-4" />}>
              Share
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setShowMeasurement(true)} icon={<Layers className="h-4 w-4" />}>
            Measure Room
          </Button>
          {isCompleted && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleGenerateAgain}
              loading={generateDesign.isPending || providerLoading}
              disabled={!hasProvider && !providerLoading}
              title={!hasProvider && !providerLoading ? "No generation provider available" : undefined}
              icon={<RefreshCw className="h-4 w-4" />}
            >
              Try another take
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteProjectOpen(true)}
            className="text-danger hover:bg-danger-subtle hover:text-danger"
            aria-label="Delete project"
            title="Delete project"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Failed state */}
      {showMeasurement && originalSrc && (
        <MeasurementOverlay
          originalImageUrl={originalSrc}
          generatedImageUrl={isCompleted && variation ? generatedSrc : null}
          imageId={activeGeneration.id}
          onClose={() => setShowMeasurement(false)}
        />
      )}

      {isFailed && (() => {
        const errInfo = getGenerationErrorInfo(activeGeneration.error, activeGeneration.error_code);
        return (
          <div className="rounded-xl border border-danger bg-danger-subtle p-6 mb-8 flex items-start gap-3 shadow-sm">
            <AlertTriangle className="h-5 w-5 text-danger flex-shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-danger mb-1">Design failed</h2>
              <p className="text-sm text-danger/85">{errInfo.message}</p>
              <div className="flex flex-wrap items-center gap-2 mt-4">
                {errInfo.fix && (
                  <Link to={errInfo.fix.to}>
                    <Button size="sm" variant="primary">{errInfo.fix.label}</Button>
                  </Link>
                )}
                <Button size="sm" variant="destructive" onClick={handleGenerateAgain} icon={<RefreshCw className="h-4 w-4" />}>
                  Try again
                </Button>
                <CopyDetailsButton rawError={activeGeneration.error} generationId={activeGeneration.id} code={errInfo.code} />
              </div>
            </div>
          </div>
        );
      })()}

      <div className="grid grid-cols-1 lg:grid-cols-[65fr_35fr] gap-10 lg:gap-12 items-start">

        {/* Left: Image workspace & Timeline */}
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                {activeGeneration.status === 'pending' || activeGeneration.status === 'analyzed' ? (
                  <Badge variant="info" dot>Generating</Badge>
                ) : isPersonal ? (
                  <Badge variant="accent" dot>Personal</Badge>
                ) : isCompleted ? null : (
                  <Badge variant="danger" dot>Failed</Badge>
                )}
                {!isRootGeneration && (
                  <Badge variant="accent" dot>Refinement</Badge>
                )}
                {!isPersonal && (
                  <Badge variant="outline">{formatStyleName(activeGeneration.style)}</Badge>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-text-primary">
                  {titleIsPending ? <Skeleton className="h-9 w-56 inline-block" /> : projectTitle}
                </h1>
                <button
                  type="button"
                  onClick={() => {
                    setRenameTitle(projectTitle);
                    setRenameOpen(true);
                  }}
                  className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-surface-alt transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  aria-label="Rename project"
                  title="Rename project"
                >
                  <Edit2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* View mode toggle */}
            {isCompleted && (
              <div className="flex flex-wrap rounded-lg border border-border bg-surface p-1 shadow-xs w-fit" role="group" aria-label="View mode">
                <button
                  onClick={() => setViewMode('compare')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold transition-all duration-fast rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${viewMode === 'compare' ? 'bg-surface-alt text-text-primary shadow-sm border border-border/50' : 'text-text-secondary hover:text-text-primary hover:bg-black/[0.02] border border-transparent'
                    }`}
                  aria-pressed={viewMode === 'compare'}
                >
                  <SplitSquareHorizontal className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Compare</span>
                </button>
                <button
                  onClick={() => setViewMode('side-by-side')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold transition-all duration-fast rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${viewMode === 'side-by-side' ? 'bg-surface-alt text-text-primary shadow-sm border border-border/50' : 'text-text-secondary hover:text-text-primary hover:bg-black/[0.02] border border-transparent'
                    }`}
                  aria-pressed={viewMode === 'side-by-side'}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Side by Side</span>
                </button>
                <button
                  onClick={() => setViewMode('generated')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold transition-all duration-fast rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${viewMode === 'generated' ? 'bg-surface-alt text-text-primary shadow-sm border border-border/50' : 'text-text-secondary hover:text-text-primary hover:bg-black/[0.02] border border-transparent'
                    }`}
                  aria-pressed={viewMode === 'generated'}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Final Only</span>
                </button>
              </div>
            )}
          </div>

          {/* Image display */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="bg-surface rounded-2xl border border-border shadow-sm p-2"
          >
            {isPersonal ? (
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden relative bg-surface-alt/40 flex items-center justify-center">
                  <img
                    src={originalSrc}
                    alt={project.room_type_detected || 'Personal room'}
                    className="w-full max-h-[75vh] object-contain object-center"
                    fetchPriority="high"
                    decoding="async"
                  />
                  <span className="absolute top-3 left-3 z-10 bg-surface/90 backdrop-blur-md px-3 py-1 text-xs font-semibold rounded-full shadow-sm border border-border">
                    Personal Room
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 px-1 pb-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Ruler className="h-4 w-4" />}
                    onClick={() => setShowMeasurement(true)}
                  >
                    Measure Room (Photo)
                  </Button>
                  <Link to="/measure-live">
                    <Button variant="ghost" size="sm" icon={<Sparkles className="h-4 w-4" />}>
                      Live AR Measure
                    </Button>
                  </Link>
                </div>
              </div>
            ) : !isCompleted && !isFailed ? (
              <RegeneratingState
                generationId={activeGeneration.id}
                stage={activeGeneration.stage}
                stageDetail={activeGeneration.stage_detail}
                isCompleted={isCompleted}
                isFailed={isFailed}
              />
            ) : isCompleted && variation ? (
              <>
                {viewMode === 'compare' && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.4, delay: 0.2 }}
                    className="rounded-xl overflow-hidden"
                  >
                    <Suspense fallback={<CompareSliderSkeleton />}>
                      <CompareSlider
                        key={generatedSrc}
                        beforeSrc={originalSrc}
                        afterSrc={generatedSrc}
                        beforeLabel="Before"
                        afterLabel="After"
                        objectFit="contain"
                      />
                    </Suspense>
                  </motion.div>
                )}
                {viewMode === 'side-by-side' && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.4, delay: 0.2 }}
                    className="grid grid-cols-1 md:grid-cols-2 gap-4"
                  >
                    <div className="rounded-xl overflow-hidden relative bg-surface-alt/40 flex items-center justify-center aspect-[4/3] sm:aspect-[16/10] w-full">
                      <span className="absolute top-3 left-3 z-10 bg-surface/90 backdrop-blur-md px-3 py-1.5 text-xs font-semibold tracking-wide uppercase rounded-full shadow-sm">Before</span>
                      <img src={originalSrc} alt="Original room" className="w-full h-full object-contain object-center" fetchPriority="high" decoding="async" />
                    </div>
                    <div className="rounded-xl overflow-hidden relative bg-surface-alt/40 flex items-center justify-center aspect-[4/3] sm:aspect-[16/10] w-full">
                      <span className="absolute top-3 right-3 z-10 bg-surface/90 backdrop-blur-md px-3 py-1.5 text-xs font-semibold tracking-wide uppercase rounded-full shadow-sm">After</span>
                      <img src={generatedSrc} alt="Redesigned room" className="w-full h-full object-contain object-center" loading="eager" fetchPriority="high" decoding="async" />
                    </div>
                  </motion.div>
                )}
                {viewMode === 'generated' && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.4, delay: 0.2 }}
                    className="rounded-xl overflow-hidden bg-surface-alt/40 flex items-center justify-center"
                  >
                    <img src={generatedSrc} alt="Redesigned room" className="w-full h-auto max-h-[75vh] object-contain" loading="eager" fetchPriority="high" decoding="async" />
                  </motion.div>
                )}
              </>
            ) : (
              <div className="rounded-xl overflow-hidden relative bg-surface-alt/40 flex items-center justify-center">
                <span className="absolute top-3 left-3 z-10 bg-surface/90 backdrop-blur-md px-3 py-1.5 text-xs font-semibold tracking-wide uppercase rounded-full shadow-sm text-text-primary">Original</span>
                <img src={originalSrc} alt="Original room" className="w-full h-auto max-h-[75vh] object-contain" fetchPriority="high" decoding="async" />
              </div>
            )}
          </motion.div>

          {/* Timeline UI */}
          {timeline.length > 1 && (
            <div className="bg-surface rounded-2xl border border-border shadow-sm p-5">
              <div className="flex items-center gap-2 mb-4">
                <Clock className="h-4 w-4 text-text-secondary" />
                <h3 className="text-sm font-semibold text-text-primary">Version History</h3>
              </div>

              <div className="flex overflow-x-auto gap-3 pb-2 snap-x hide-scrollbar">
                {timeline.map((g, index) => {
                  const isActive = g.id === activeGeneration.id;
                  const isRoot = g.parent_generation_id === null;
                  const hasChildren = timeline.some(child => child.parent_generation_id === g.id);
                  const isDeleteDisabled = isRoot && hasChildren;
                  const thumb = g.variations[0]?.image_path ? resolveImageUrl(g.variations[0].image_path, 200) : resolveImageUrl(project.original_image_path, 200);
                  const label = isRoot ? 'Original Base' : `Refinement ${timeline.length - index - (timeline.some(x => x.parent_generation_id === null) ? 1 : 0)}`;

                  return (
                    <VersionThumbnail
                      key={g.id}
                      generation={g}
                      isActive={isActive}
                      isDeleteDisabled={isDeleteDisabled}
                      isDeleting={(deleteGeneration.isPending || deleteRefinement.isPending) && showMenuForId === g.id}
                      thumbUrl={thumb}
                      label={label}
                      onSelect={(id) => setSearchParams({ v: id.toString() })}
                      onDelete={async (id) => {
                        await handleDeleteVersion(id);
                      }}
                      onMenuOpen={(isOpen) => setShowMenuForId(isOpen ? g.id : null)}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: Panel */}
        <div className="space-y-6 lg:border-l lg:border-border lg:pl-10">

          {/* Design Editor Panel */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <Layers className="h-5 w-5 text-accent" />
              <h2 className="text-lg font-semibold text-text-primary">Edit Design</h2>
            </div>

            {/* Context for what was generated */}
            {isRefinement && activeGeneration.redesign_prompt?.trim() && (
              <div className="mb-4 rounded-xl border border-accent/20 bg-accent-subtle p-4">
                <p className="text-xs font-semibold uppercase tracking-widest text-accent mb-2">Current Edit</p>
                <p className="text-sm text-text-primary leading-relaxed text-lg italic">&ldquo;{activeGeneration.redesign_prompt}&rdquo;</p>
              </div>
            )}

            <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}>
              <DesignEditorPanel
                generationId={activeGeneration.id}
                projectId={project.id}
                disabled={!isCompleted && !isPersonal}
                defaultDimensions={analysisData?.estimated_dimensions}
                initialOptions={lastCustomizationMap[project.id]}
                // Edit the design currently shown (incl. the first generated design) instead of
                // re-diffusing from the original photo; only generate when no design exists yet.
                isRefinement={isCompleted && !!variation}
              />
            </Suspense>
          </div>

          <div className="border-t border-border" />

          {/* AI Analysis Recommendations */}
          {analysisData && activeGeneration.status !== 'failed_analysis' && (() => {
            const textProviderName = activeTextProvider?.provider_name?.toLowerCase() || '';
            const isGroq = textProviderName.includes('groq');

            const confidence = analysisData.analysis_confidence ?? 1.0;
            const showWarning = confidence < 0.7;

            const caps = {
              dimensions: !isGroq && confidence >= 0.7,
              budget: !isGroq && confidence >= 0.7,
              palette: !isGroq && confidence >= 0.7,
              furniture: confidence >= 0.7,
              lighting: confidence >= 0.7
            };

            // Analyses re-run on this design's image describe the current version, not the original room
            const isInheritedAnalysis = isRefinement && analysisData.analysis_source !== 'generated_image';
            // Prices are in the currency the analysis was made in (older analyses were USD)
            const analysisCurrency = analysisData.currency || 'USD';

            return (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <Sparkles className="h-5 w-5 text-accent" />
                  <h2 className="text-lg font-semibold text-text-primary">
                    {isInheritedAnalysis ? 'Original Room Analysis' : 'AI Analysis'}
                  </h2>
                </div>
                {isInheritedAnalysis && (
                  <p className="text-xs text-text-tertiary mb-4 leading-relaxed">
                    Reference scan from the original room before this edit — items, colours, and budget may differ in this edited version.
                  </p>
                )}
                <div className="space-y-6">
                  {showWarning && (
                    <div className="rounded-xl border border-warning bg-warning-subtle p-5 flex items-start gap-3 shadow-sm">
                      <AlertTriangle className="h-5 w-5 text-warning flex-shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-sm font-semibold text-warning mb-1">Limited Room Analysis</h4>
                        <p className="text-sm text-warning/90 leading-relaxed">
                          The selected analysis model could not identify every room detail. RoomCanvas will continue using the available information, so the redesign may be less accurate than with a complete analysis.
                        </p>
                      </div>
                    </div>
                  )}

                  {analysisData.design_rationale && (
                    <DesignRationale
                      overview={analysisData.design_rationale.overview}
                      observations={analysisData.design_rationale.observations}
                      watchOut={analysisData.design_rationale.watch_out}
                    />
                  )}

                  {caps.dimensions &&
                    (analysisData.estimated_dimensions?.width_ft ?? 0) > 0 &&
                    (analysisData.estimated_dimensions?.length_ft ?? 0) > 0 ? (
                    <DimensionCard
                      width={analysisData.estimated_dimensions.width_ft}
                      length={analysisData.estimated_dimensions.length_ft}
                      confidence={analysisData.estimated_dimensions.confidence}
                      units={userPrefs?.units || 'imperial'}
                      onMeasureClick={() => setShowMeasurement(true)}
                    />
                  ) : null}

                  {caps.budget && (analysisData.budget_summary?.grand_total?.max ?? 0) > 0 ? (
                    <BudgetCard
                      summary={analysisData.budget_summary}
                      items={[...(analysisData.movable_objects || []), ...(analysisData.built_in_objects || [])]}
                      fallbackEstimate={(analysisData as any).estimated_budget_range}
                      currency={analysisCurrency}
                    />
                  ) : caps.budget && (analysisData as any).estimated_budget_range ? (
                    <BudgetCard
                      items={[...(analysisData.movable_objects || []), ...(analysisData.built_in_objects || [])]}
                      fallbackEstimate={(analysisData as any).estimated_budget_range}
                    />
                  ) : null}

                  {caps.palette && analysisData.color_palette?.length > 0 && !analysisData.color_palette.some(c => c.hex.toLowerCase() === '#808080') && (
                    <PaletteSwatches swatches={analysisData.color_palette} />
                  )}

                  {caps.furniture && (() => {
                    const allObjects = [...(analysisData.movable_objects || []), ...(analysisData.built_in_objects || [])];
                    return allObjects.length > 0 && (
                      <FurnitureList items={allObjects} currency={analysisCurrency} />
                    );
                  })()}

                  {caps.lighting ? (
                    analysisData.lighting_suggestions && (
                      <TextBlock label="Lighting Strategy" content={analysisData.lighting_suggestions} />
                    )
                  ) : (
                    <TextBlock
                      label="Lighting Strategy"
                      content="Limited analysis available. The redesign was generated using the visible room context."
                    />
                  )}

                  {analysisData.layout_notes && (
                    <TextBlock label="Spatial Layout" content={analysisData.layout_notes} />
                  )}

                  {!analysisData.design_rationale && analysisData.style_explanation && (
                    <blockquote className="border-l-2 border-accent pl-4 text-sm text-text-secondary italic leading-relaxed py-1">
                      {analysisData.style_explanation}
                    </blockquote>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Compact Conversational Assistant */}
          <DesignAssistantChat
            projectId={project.id}
            generationId={activeGeneration.id}
            variationId={variation?.id ?? null}
            isRefinement={isRefinement && analysisData?.analysis_source !== 'generated_image'}
          />
        </div>
      </div>

      {/* Rename Project Dialog */}
      <Dialog
        open={renameOpen}
        onClose={() => !renameGen.isPending && setRenameOpen(false)}
        title="Rename Project"
      >
        <form onSubmit={handleRenameProject}>
          <div className="mb-6">
            <label htmlFor="project-rename-input" className="block text-sm font-medium text-text-secondary mb-2">
              Project Name
            </label>
            <input
              id="project-rename-input"
              type="text"
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              className="w-full h-10 rounded-lg border border-border bg-surface-alt px-3 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent"
              placeholder="e.g. Modern Living Room"
              autoFocus
              required
            />
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="ghost" onClick={() => setRenameOpen(false)} disabled={renameGen.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={renameGen.isPending || !renameTitle.trim()}>
              {renameGen.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Delete Project Dialog */}
      <Dialog
        open={deleteProjectOpen}
        onClose={() => !deleteProject.isPending && setDeleteProjectOpen(false)}
        title="Delete Project?"
        description="This will permanently delete this project and all of its refinements. This action cannot be undone."
      >
        <p className="text-text-secondary text-sm mb-6">
          Are you sure you want to delete <strong className="text-text-primary">{projectTitle}</strong>?
        </p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={() => setDeleteProjectOpen(false)} disabled={deleteProject.isPending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleDeleteProject} loading={deleteProject.isPending}>
            Delete
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="mx-auto max-w-[1400px] px-6 py-10">
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] xl:grid-cols-[1fr_420px] gap-10">
        <div className="space-y-6">
          <div className="flex flex-col gap-3 mb-8">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-10 w-64" />
          </div>
          <Skeleton className="w-full aspect-[4/3] sm:aspect-[16/10] lg:aspect-[16/9] rounded-2xl" />
        </div>
        <div className="space-y-8 lg:border-l lg:border-border lg:pl-10">
          <div className="space-y-4">
            <Skeleton className="h-8 w-40" />
            <SkeletonText lines={3} />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
          <div className="border-t border-border" />
          <div className="space-y-6">
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

const REGEN_STEPS = [
  'Applying your changes...',
  'Understanding your request...',
  'Rendering materials and lighting...',
  'Finalizing your design...',
];

function stageToStepIndex(stage?: string | null): number {
  switch (stage) {
    case 'queued':
    case 'uploading':
      return 0;
    case 'scanning':
    case 'planning':
      return 1;
    case 'designing':
      return 2;
    case 'saving':
    case 'verifying':
    case 'done':
      return 3;
    default:
      return 0;
  }
}

function RegeneratingState({
  generationId,
  stage,
  stageDetail,
  isCompleted,
  isFailed,
}: {
  generationId: number;
  stage?: string | null;
  stageDetail?: string | null;
  isCompleted: boolean;
  isFailed: boolean;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setElapsedSec(0);
    if (isCompleted || isFailed) return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [generationId, isCompleted, isFailed]);

  const currentStep = isCompleted || isFailed ? REGEN_STEPS.length - 1 : stageToStepIndex(stage);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const { api } = await import('../api/client');
      await api.post(`/generate/${generationId}/cancel`);
      toast.info('Generation cancelled');
    } catch {
      toast.error('Could not cancel right now');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="w-full aspect-[4/3] sm:aspect-[16/10] lg:aspect-[16/9] flex flex-col items-center justify-center gap-4 bg-surface-alt rounded-xl border border-border p-6 shadow-inner">
      <div className="max-w-md w-full">
        <AnalysisStepper steps={REGEN_STEPS} currentIndex={currentStep} />
      </div>
      {stageDetail && (
        <p className="text-xs font-medium text-text-secondary">{stageDetail}</p>
      )}
      {elapsedSec >= 90 && !isCompleted && !isFailed && (
        <div className="flex flex-col items-center gap-2 pt-2">
          <p className="text-xs text-text-tertiary">This is taking longer than usual…</p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={cancelling}
            onClick={handleCancel}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

interface VersionThumbnailProps {
  generation: any;
  isActive: boolean;
  isDeleteDisabled: boolean;
  isDeleting: boolean;
  thumbUrl: string;
  label: string;
  onSelect: (id: number) => void;
  onDelete: (id: number) => Promise<void>;
  onMenuOpen: (isOpen: boolean) => void;
}

function VersionThumbnail({ generation, isActive, isDeleteDisabled, isDeleting, thumbUrl, label, onSelect, onDelete, onMenuOpen }: VersionThumbnailProps) {
  const [showMenu, setShowMenu] = useState(false);

  useEffect(() => {
    onMenuOpen(showMenu);
  }, [showMenu, onMenuOpen]);

  return (
    <div
      className="relative group"
      onContextMenu={(e) => {
        e.preventDefault();
        if (!isDeleteDisabled) setShowMenu(true);
      }}
      title={isDeleteDisabled ? "Can't delete the original version while refinements exist" : undefined}
    >
      <button
        onClick={() => onSelect(generation.id)}
        className={`relative flex-shrink-0 w-32 rounded-xl overflow-hidden snap-start transition-all duration-200 border-2 text-left ${isActive ? 'border-accent shadow-md scale-[1.02]' : 'border-transparent hover:border-border-strong opacity-80 hover:opacity-100'
          }`}
      >
        <div className="aspect-[4/3] w-full">
          <img src={thumbUrl} className="w-full h-full object-cover" alt="Version thumbnail" />
        </div>
        <div className={`p-2 ${isActive ? 'bg-accent/5' : 'bg-surface-alt'}`}>
          <div className="text-[10px] font-medium text-text-tertiary mb-0.5 uppercase tracking-wide">
            {label}
          </div>
          <div className="text-xs font-medium text-text-primary truncate">
            {generation.status === 'pending' || generation.status === 'analyzed' ? 'Generating...' : formatRelativeTime(generation.created_at)}
          </div>
        </div>

        {isActive && (
          <div className="absolute top-1 right-1 bg-accent rounded-full p-0.5">
            <Check className="h-2 w-2 text-white" strokeWidth={4} />
          </div>
        )}
      </button>

      {!isDeleteDisabled && (
        <button
          onClick={(e) => { e.stopPropagation(); setShowMenu(true); }}
          className="absolute top-1.5 right-1.5 h-7 w-7 rounded-full bg-black/70 text-white flex items-center justify-center transition-opacity z-10 opacity-90 hover:opacity-100"
          aria-label="Delete this version"
        >
          <Trash2 size={13} />
        </button>
      )}

      {showMenu && (
        <Dialog open={true} onClose={() => setShowMenu(false)} title="Delete this version?">
          <p className="text-sm text-text-secondary mb-6">This design version will be permanently deleted. This can't be undone.</p>
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setShowMenu(false)} disabled={isDeleting}>Cancel</Button>
            <Button variant="destructive" loading={isDeleting} onClick={async () => {
              await onDelete(generation.id);
              setShowMenu(false);
            }}>Delete</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
