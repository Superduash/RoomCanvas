import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { useNavigate } from 'react-router-dom';
import { Plus, History, Home, Search, Ruler, User, Settings, Palette } from 'lucide-react';
import { useHistory } from '../../api/queries';
import { useAuth } from '../../auth/AuthProvider';
import { resolveImageUrl } from '../../api/client';
import { formatStyleName, getProjectDisplayTitle } from '../../utils/formatters';
import { DESIGN_STYLES } from '../../data/designStyles';
import './CommandPalette.css';

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: history } = useHistory(8, !!user && open);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Navigation Menu"
      className="fixed inset-0 z-50"
      shouldFilter
    >
      <div className="fixed inset-0 bg-black/25 backdrop-blur-[1px]" onClick={() => setOpen(false)} aria-hidden="true" />
      <div className="relative mx-auto mt-20 sm:mt-24 max-w-lg mx-4 sm:mx-auto rounded-xl border border-border bg-surface shadow-xl overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className="h-4 w-4 text-text-tertiary flex-shrink-0" aria-hidden="true" />
          <Command.Input
            autoFocus
            placeholder="Jump to a page, style, or recent design…"
            aria-label="Navigation menu search"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-text-tertiary text-text-primary"
          />
        </div>
        <Command.List className="max-h-80 overflow-y-auto p-2" aria-label="Navigation options">
          <Command.Empty className="py-6 text-center text-sm text-text-tertiary">
            No matching destination found.
          </Command.Empty>

          <Command.Group heading="Navigate" className="cmd-group">
            <Command.Item onSelect={() => go('/')} className="cmd-item">
              <Home className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span>Home</span>
            </Command.Item>
            <Command.Item onSelect={() => go('/upload')} className="cmd-item">
              <Plus className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span>New Design</span>
            </Command.Item>
            <Command.Item onSelect={() => go('/history')} className="cmd-item">
              <History className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span>Library</span>
            </Command.Item>
            <Command.Item onSelect={() => go('/measure-live')} className="cmd-item">
              <Ruler className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span>Live AR Measure</span>
            </Command.Item>
            <Command.Item onSelect={() => go('/profile')} className="cmd-item">
              <User className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span>Profile &amp; Defaults</span>
            </Command.Item>
            <Command.Item onSelect={() => go('/settings')} className="cmd-item">
              <Settings className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span>Settings</span>
            </Command.Item>
          </Command.Group>

          <Command.Group heading="Explore Styles" className="cmd-group">
            {DESIGN_STYLES.slice(0, 6).map((s) => (
              <Command.Item
                key={s.id}
                value={`style ${s.name} ${s.tagline}`}
                onSelect={() => go(`/styles/${s.id}`)}
                className="cmd-item"
              >
                <Palette className="h-4 w-4 flex-shrink-0 text-text-tertiary" aria-hidden="true" />
                <span>{s.name}</span>
              </Command.Item>
            ))}
          </Command.Group>

          {history && history.length > 0 && (
            <Command.Group heading="Recent Designs" className="cmd-group">
              {history.map((g) => (
                <Command.Item
                  key={g.id}
                  onSelect={() => go(`/results/${g.latest_generation?.project_id ?? g.id}`)}
                  className="cmd-item"
                >
                  <img
                    src={resolveImageUrl(g.latest_generation.variations[0]?.image_path ?? g.original_image_path)}
                    alt=""
                    className="h-8 w-8 rounded object-cover flex-shrink-0"
                  />
                  <span className="line-clamp-2">
                    {getProjectDisplayTitle(g.room_type_detected, g.latest_generation?.analysis_json)} — {formatStyleName(g.style)}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
        </Command.List>
        <div className="border-t border-border px-4 py-2 text-xs text-text-tertiary flex justify-between">
          <span>↑↓ navigate · ↵ select</span>
          <span>esc close</span>
        </div>
      </div>
    </Command.Dialog>
  );
}
