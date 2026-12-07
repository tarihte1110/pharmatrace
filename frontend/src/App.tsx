import { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { Sidebar } from '@/components/layout/Sidebar';
import type { View } from '@/components/layout/Sidebar';
import { useHistory } from '@/hooks/useHistory';
import { Compare } from '@/pages/Compare';
import { Methodology } from '@/pages/Methodology';
import { Workspace } from '@/pages/Workspace';
import { fetchHealth } from '@/services/api';
import type { HealthResponse } from '@/types/drug';

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [offline, setOffline] = useState(false);
  const [view, setView] = useState<View>('workspace');
  const [menuOpen, setMenuOpen] = useState(false);
  const history = useHistory();
  const { active, update } = history;

  useEffect(() => {
    fetchHealth()
      .then((data) => {
        setHealth(data);
        setOffline(false);
      })
      .catch(() => setOffline(true));
  }, []);

  const handleMessages = useCallback(
    (messages: Parameters<typeof update>[1]) => update(active.id, messages),
    [update, active.id],
  );

  const sidebarProps = {
    view,
    sessions: history.sessions,
    activeId: active.id,
    health,
    offline,
    onNewResearch: history.create,
    onSelectSession: history.select,
    onDeleteSession: history.remove,
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas font-sans text-primary antialiased">
      <div className="hidden lg:block">
        <Sidebar {...sidebarProps} onViewChange={setView} />
      </div>

      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Menüyü kapat"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 h-full w-full bg-scrim"
          />
          <div className="absolute inset-y-0 left-0 max-w-[85vw] shadow-float">
            <Sidebar
              {...sidebarProps}
              onViewChange={(v) => {
                setView(v);
                setMenuOpen(false);
              }}
              onSelectSession={(id) => {
                history.select(id);
                setMenuOpen(false);
              }}
              onNewResearch={() => {
                history.create();
                setMenuOpen(false);
              }}
              onClose={() => setMenuOpen(false)}
            />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-hairline bg-surface px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Menüyü aç"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-secondary hover:bg-subtle"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-display text-lg font-semibold tracking-tight">PharmaTrace</span>
        </header>

        {view === 'workspace' && (
          <Workspace key={active.id} initialMessages={active.messages} onMessagesChange={handleMessages} />
        )}
        {view === 'compare' && <Compare />}
        {view === 'methodology' && <Methodology />}
      </div>
    </div>
  );
}
