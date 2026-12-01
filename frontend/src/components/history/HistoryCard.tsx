import { memo, useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trash2, ImagePlus, MoreVertical, Edit2, Download, Eye, Copy, SplitSquareHorizontal } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { type Project } from '../../api/types';
import { resolveImageUrl } from '../../api/client';
import { useDeleteProject, useRenameGeneration, useDuplicateProject } from '../../api/queries';
import { Badge } from '../primitives/Badge';
import { Button } from '../primitives/Button';
import { Dialog } from '../primitives/Dialog';
import { Skeleton } from '../primitives/Skeleton';
import { formatRelativeTime, cn } from '../../lib/utils';
import { formatStyleName } from '../../utils/formatters';
import { ResponsiveImage } from '../common/ResponsiveImage';
import { toast } from '../../lib/toast';
import { getFriendlyApiError } from '../../utils/errors';
import { CompareSlider } from '../results/CompareSlider';

interface HistoryCardProps {
  project: Project;
  displayTitle?: string;
  viewMode?: 'grid' | 'list';
}

export const HistoryCard = memo(function HistoryCard({
  project: p,
  displayTitle,
  viewMode = 'grid',
}: HistoryCardProps) {
  const navigate = useNavigate();
  const projectTitle = displayTitle || p.room_type_detected || 'Untitled Design';
  const isPersonal = p.latest_generation.status === 'personal';
  const designType = isPersonal ? 'Personal design · Uploaded' : formatStyleName(p.style);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [renameTitle, setRenameTitle] = useState(projectTitle);
  const [isHovering, setIsHovering] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [touchCompare, setTouchCompare] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  const deleteProject = useDeleteProject();
  const renameGen = useRenameGeneration();
  const duplicateProject = useDuplicateProject();

  const g = p.latest_generation;

  const thumbnail = g.variations[0]?.image_path
    ? resolveImageUrl(g.variations[0].image_path, 400)
    : resolveImageUrl(p.original_image_path, 400);

  // Keep rename input synced when title changes externally
  useEffect(() => {
    setRenameTitle(projectTitle);
  }, [projectTitle]);

  // Close context menu on Escape or scroll
  useEffect(() => {
    if (!contextMenu && !menuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setMenuOpen(false);
      }
    };
    const handleScroll = () => {
      setContextMenu(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [contextMenu, menuOpen]);

  const closeAllMenus = useCallback(() => {
    setMenuOpen(false);
    setContextMenu(null);
  }, []);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(false);
    // Clamp coordinates so menu stays within viewport
    const menuW = 196;
    const menuH = 220;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y) });
  };

  const handleDelete = async () => {
    try {
      await deleteProject.mutateAsync(p.id);
      setDeleteOpen(false);
      toast.success('Project deleted');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      toast.error(getFriendlyApiError(err, `Delete failed: ${msg}`));
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTitle.trim()) return;
    try {
      await renameGen.mutateAsync({ id: p.id, title: renameTitle.trim() });
      setRenameOpen(false);
      toast.success('Project renamed');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      toast.error(getFriendlyApiError(err, `Rename failed: ${msg}`));
    }
  };

  const handleDuplicate = async () => {
    closeAllMenus();
    try {
      await duplicateProject.mutateAsync(p.id);
      toast.success('Design duplicated');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      toast.error(getFriendlyApiError(err, `Duplicate failed: ${msg}`));
    }
  };

  const handleDownload = async () => {
    closeAllMenus();
    const path = g.variations[0]?.image_path;
    if (!path) {
      toast.error('No generated image available to download.');
      return;
    }
    const url = resolveImageUrl(path);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `${projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${g.id}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
      toast.success('Download started');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      toast.error(getFriendlyApiError(err, `Download failed: ${msg}. Try right-clicking the image and saving.`));
    }
  };

  const statusBadge = () => {
    switch (g.status) {
      case 'pending':
      case 'analyzed':
        return <Badge variant="info" dot>Processing</Badge>;
      case 'failed':
      case 'failed_analysis':
        return <Badge variant="danger" dot>Failed</Badge>;
      default:
        return null;
    }
  };

  // Quick preview timer
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    if (isHovering && g.status === 'completed' && p.original_image_path) {
      timeout = setTimeout(() => setShowPreview(true), 600);
    } else {
      setShowPreview(false);
    }
    return () => clearTimeout(timeout);
  }, [isHovering, g.status, p.original_image_path]);

  const originalSrc = resolveImageUrl(p.original_image_path, 400);

  const renderMenuItems = (onDone: () => void) => (
    <>
      <button
        className="flex items-center gap-2.5 px-3 py-2 text-sm text-text-primary hover:bg-surface-alt transition-colors text-left w-full"
        onClick={() => {
          onDone();
          navigate(`/results/${p.id}`);
        }}
        role="menuitem"
      >
        <Eye className="h-4 w-4 text-text-tertiary" /> Open Design
      </button>
      <button
        className="flex items-center gap-2.5 px-3 py-2 text-sm text-text-primary hover:bg-surface-alt transition-colors text-left w-full"
        onClick={() => {
          onDone();
          setRenameTitle(projectTitle);
          setRenameOpen(true);
        }}
        role="menuitem"
      >
        <Edit2 className="h-4 w-4 text-text-tertiary" /> Rename
      </button>
      <button
        className="flex items-center gap-2.5 px-3 py-2 text-sm text-text-primary hover:bg-surface-alt transition-colors text-left w-full disabled:opacity-50"
        onClick={handleDuplicate}
        disabled={duplicateProject.isPending}
        role="menuitem"
      >
        <Copy className="h-4 w-4 text-text-tertiary" /> {duplicateProject.isPending ? 'Duplicating...' : 'Duplicate'}
      </button>
      {g.variations.length > 0 && (
        <button
          className="flex items-center gap-2.5 px-3 py-2 text-sm text-text-primary hover:bg-surface-alt transition-colors text-left w-full"
          onClick={handleDownload}
          role="menuitem"
        >
          <Download className="h-4 w-4 text-text-tertiary" /> Download
        </button>
      )}
      <div className="h-px bg-border my-1" />
      <button
        className="flex items-center gap-2.5 px-3 py-2 text-sm text-danger hover:bg-danger-subtle transition-colors text-left w-full"
        onClick={() => {
          onDone();
          setDeleteOpen(true);
        }}
        role="menuitem"
      >
        <Trash2 className="h-4 w-4" /> Delete
      </button>
    </>
  );

  return (
    <>
      <div
        className={cn(
          'flex rounded-2xl border border-border bg-surface shadow-sm group hover:border-accent/40 transition-all duration-base relative',
          viewMode === 'grid' ? 'flex-col h-full overflow-hidden' : 'flex-row h-32 items-center pr-3',
          menuOpen ? 'z-50' : 'z-10'
        )}
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        onContextMenu={handleContextMenu}
      >
        {/* Thumbnail Hero */}
        <div
          className={cn(
            'relative overflow-hidden bg-surface-alt',
            viewMode === 'grid' ? 'w-full aspect-[4/3]' : 'w-48 h-full min-h-[8rem] shrink-0'
          )}
        >
          <Link
            to={`/results/${p.id}`}
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            className="block w-full h-full relative select-none"
          >
            {!imgLoaded && (
              <div className="absolute inset-0 bg-surface-alt animate-pulse" />
            )}
            {/* Subtle blurred ambient backdrop so portrait/square images never crop or show harsh bars */}
            {imgLoaded && (
              <img
                src={thumbnail}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="absolute inset-0 w-full h-full object-cover blur-xl opacity-35 scale-110 pointer-events-none"
              />
            )}
            <ResponsiveImage
              src={thumbnail}
              thumb={g.variations[0]?.thumb_url ?? g.thumb_url}
              medium={g.variations[0]?.medium_url ?? g.medium_url}
              width={g.variations[0]?.width ?? g.width}
              height={g.variations[0]?.height ?? g.height}
              alt={`${projectTitle} (${designType})`}
              sizes="(min-width: 1024px) 33vw, 50vw"
              draggable={false}
              className="relative z-10 w-full h-full object-contain transition-all duration-300 ease-out group-hover:scale-[1.02]"
              onLoadComplete={() => setImgLoaded(true)}
            />
          </Link>

          {/* Quick Preview overlay — rendered OUTSIDE <Link> so dragging never triggers browser link drag */}
          <AnimatePresence>
            {(showPreview || touchCompare) && viewMode === 'grid' && g.status === 'completed' && p.original_image_path && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="absolute inset-0 z-20 bg-surface/95"
              >
                <CompareSlider
                  key={`compare-${p.id}`}
                  beforeSrc={originalSrc}
                  afterSrc={thumbnail}
                  fillParent
                  objectFit="contain"
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Gradient Overlay for bottom design-type text */}
          <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/80 via-black/40 to-transparent pointer-events-none z-30" />

          {/* Status Badge only when pending/failed (never covers Original badge) */}
          {statusBadge() && (
            <div className="absolute top-3 right-3 z-30 pointer-events-none">
              {statusBadge()}
            </div>
          )}

          {viewMode === 'grid' && (
            <div className="absolute bottom-3 left-4 right-3 flex justify-between items-end gap-2 z-30 pointer-events-none">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white leading-snug drop-shadow-md mb-0.5 line-clamp-1">
                  {designType}
                </p>
                <span className="text-white/80 text-[11px] font-medium drop-shadow-md">
                  {formatRelativeTime(p.last_updated_at)}
                </span>
              </div>
              {g.status === 'completed' && p.original_image_path && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setTouchCompare((prev) => !prev);
                  }}
                  className={cn(
                    'pointer-events-auto sm:hidden flex items-center justify-center h-8 w-8 rounded-full border backdrop-blur-md transition-colors',
                    touchCompare
                      ? 'bg-accent text-white border-accent'
                      : 'bg-black/55 text-white border-white/20 hover:bg-black/75'
                  )}
                  aria-label="Toggle before and after comparison"
                  aria-pressed={touchCompare}
                >
                  <SplitSquareHorizontal className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Card Body - Project Name & Action Menu */}
        <div
          className={cn(
            'flex items-center justify-between bg-surface z-30 flex-1 min-w-0',
            viewMode === 'grid' ? 'px-3.5 py-2.5' : 'px-5 py-3 h-full'
          )}
        >
          {viewMode === 'list' ? (
            <div className="flex-1 min-w-0 mr-4">
              <Link
                to={`/results/${p.id}`}
                className="block focus-visible:outline-none focus-visible:underline decoration-accent"
              >
                {!imgLoaded ? (
                  <Skeleton className="h-4 w-40 mb-1" />
                ) : (
                  <h3 className="text-base font-semibold text-text-primary mb-1 truncate">
                    {projectTitle}
                  </h3>
                )}
                <div className="flex items-center gap-2 text-xs text-text-secondary">
                  {!imgLoaded ? (
                    <Skeleton className="h-3 w-48" />
                  ) : (
                    <>
                      <span>{designType}</span>
                      <span>&bull;</span>
                      <span>{formatRelativeTime(p.last_updated_at)}</span>
                      <span>&bull;</span>
                      <span>
                        {p.version_count} {p.version_count === 1 ? 'Version' : 'Versions'}
                      </span>
                    </>
                  )}
                </div>
              </Link>
            </div>
          ) : (
            <Link
              to={`/results/${p.id}`}
              className="flex-1 min-w-0 mr-2 py-1 focus-visible:outline-none focus-visible:underline decoration-accent"
              title={projectTitle}
            >
              <h3 className="text-sm font-medium text-text-primary truncate group-hover:text-accent transition-colors">
                {projectTitle}
              </h3>
            </Link>
          )}

          {/* Action Menu (3-dot button) */}
          <div className="relative shrink-0">
            <button
              ref={menuButtonRef}
              className="flex items-center justify-center h-8 w-8 rounded-full text-text-secondary hover:text-text-primary hover:bg-surface-alt transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu(null);
                setMenuOpen((prev) => !prev);
              }}
              aria-label="More actions"
              aria-expanded={menuOpen}
            >
              <MoreVertical className="h-4 w-4" />
            </button>

            <AnimatePresence>
              {menuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-[80]"
                    onClick={() => setMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 4 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 bottom-full mb-1 w-48 bg-surface rounded-xl shadow-xl border border-border z-[90] py-1.5 flex flex-col"
                    role="menu"
                    style={{ isolation: 'isolate' }}
                  >
                    {renderMenuItems(() => setMenuOpen(false))}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Google Docs-style Right-Click Context Menu */}
      <AnimatePresence>
        {contextMenu && (
          <>
            <div
              className="fixed inset-0 z-[90]"
              onClick={() => setContextMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu(null);
              }}
              aria-hidden="true"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.12 }}
              style={{ top: contextMenu.y, left: contextMenu.x }}
              className="fixed w-48 bg-surface rounded-xl shadow-2xl border border-border z-[100] py-1.5 flex flex-col"
              role="menu"
            >
              {renderMenuItems(() => setContextMenu(null))}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Delete Project Dialog */}
      <Dialog
        open={deleteOpen}
        onClose={() => !deleteProject.isPending && setDeleteOpen(false)}
        title="Delete Project?"
        description="This will permanently delete this project and all of its refinements. This action cannot be undone."
      >
        <p className="text-text-secondary text-sm mb-6">
          Are you sure you want to delete <strong className="text-text-primary">{projectTitle}</strong>? This will permanently remove the original photo, all generated variations, and refinements.
        </p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={() => setDeleteOpen(false)} disabled={deleteProject.isPending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={deleteProject.isPending}>
            {deleteProject.isPending ? 'Deleting...' : 'Delete'}
          </Button>
        </div>
      </Dialog>

      {/* Rename Project Dialog */}
      <Dialog
        open={renameOpen}
        onClose={() => !renameGen.isPending && setRenameOpen(false)}
        title="Rename Project"
      >
        <form onSubmit={handleRename}>
          <div className="mb-6">
            <label htmlFor={`rename-${g.id}`} className="block text-sm font-medium text-text-secondary mb-2">
              Project Name
            </label>
            <input
              id={`rename-${g.id}`}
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
    </>
  );
}, (prev, next) => {
  return (
    prev.project.id === next.project.id &&
    prev.project.last_updated_at === next.project.last_updated_at &&
    prev.project.room_type_detected === next.project.room_type_detected &&
    prev.displayTitle === next.displayTitle &&
    prev.viewMode === next.viewMode
  );
});

export function HistoryCardSkeleton() {
  return (
    <div className="flex flex-col rounded-2xl border border-border bg-surface overflow-hidden shadow-sm">
      <Skeleton className="w-full aspect-[4/3] rounded-none" />
      <div className="px-3.5 py-3 flex items-center justify-between">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-6 w-6 rounded-full" />
      </div>
    </div>
  );
}

export function EmptyHistory() {
  return (
    <div className="flex flex-col items-center justify-center py-24 px-6 text-center">
      {/* Modern architectural empty state */}
      <div className="mb-8 relative flex items-center justify-center" aria-hidden="true">
        <div className="absolute inset-0 bg-accent/5 rounded-full blur-2xl scale-150" />
        <div className="relative h-32 w-48 border border-dashed border-border-strong rounded-2xl flex items-center justify-center bg-surface">
          <ImagePlus className="h-8 w-8 text-text-tertiary" />
        </div>
      </div>
      <h2 className="text-2xl font-semibold tracking-tight text-text-primary mb-3">
        Your library is empty
      </h2>
      <p className="text-base text-text-secondary max-w-sm mb-8 leading-relaxed">
        Upload a photo and generate your first AI redesign to see it appear here.
      </p>
      <Link to="/upload">
        <Button variant="primary" size="lg">
          Create First Design
        </Button>
      </Link>
    </div>
  );
}
