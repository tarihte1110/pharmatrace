import { useState } from 'react';
import { Columns2, Moon, Plus, Sun, Trash2, Workflow, MessagesSquare, X } from 'lucide-react';
import brandLogo from '@/assets/logo/logo.png';
import type { Session } from '@/hooks/useHistory';
import type { HealthResponse } from '@/types/drug';

export type View = 'workspace' | 'compare' | 'methodology';

interface SidebarProps {
  view: View;
  onViewChange: (view: View) => void;
  sessions: Session[];
  activeId: string;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onNewResearch: () => void;
  health: HealthResponse | null;
  offline: boolean;
  onClose?: () => void;
}

const NAV: { view: View; label: string; icon: typeof Columns2 }[] = [
  { view: 'workspace', label: 'Araştırma', icon: MessagesSquare },
  { view: 'compare', label: 'İlaç Karşılaştırma', icon: Columns2 },
  { view: 'methodology', label: 'Sistem Mimarisi', icon: Workflow },
];

function formatDate(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  function toggle() {
    const next = !dark;
    setDark(next);
    if (next) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem('pharmatrace.theme', next ? 'dark' : 'light');
    } catch {
      // shortcut: tercih kalıcı olmaz, depolama kapalıysa her açılışta sistem teması kullanılır
    }
  }
  return { dark, toggle };
}

export function Sidebar({
  view,
  onViewChange,
  sessions,
  activeId,
  onSelectSession,
  onDeleteSession,
  onNewResearch,
  health,
  offline,
  onClose,
}: SidebarProps) {
  const theme = useTheme();
  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-hairline bg-surface">
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 px-5">
        <div className="flex items-center gap-2.5">
          <img src={brandLogo} alt="" className="logo-mark h-9 w-auto object-contain" />
          <div>
            <h1 className="font-display text-xl font-semibold leading-5 tracking-tight">PharmaTrace</h1>
            <p className="text-xs font-semibold text-muted">KÜB / KT arşivi</p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Menüyü kapat"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-secondary hover:bg-subtle"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="px-4 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewResearch();
            onViewChange('workspace');
          }}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-tint-border bg-tint text-sm font-bold text-navy transition-colors hover:border-cobalt"
        >
          <Plus className="h-4 w-4" />
          Yeni Araştırma
        </button>
      </div>

      <nav aria-label="Ana gezinme" className="space-y-1 px-3">
        {NAV.map(({ view: v, label, icon: Icon }) => (
          <button
            key={v}
            type="button"
            aria-current={view === v ? 'page' : undefined}
            onClick={() => onViewChange(v)}
            className={`flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-semibold transition-colors ${
              view === v ? 'bg-subtle text-navy' : 'text-secondary hover:bg-canvas hover:text-primary'
            }`}
          >
            <Icon className="h-[18px] w-[18px]" />
            {label}
          </button>
        ))}
      </nav>

      <div className="mt-5 flex min-h-0 flex-1 flex-col px-3">
        <h2 className="px-3 pb-2 text-sm font-bold text-muted">
          Geçmiş araştırmalar
        </h2>
        <div className="chat-scroll -mx-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1 pb-3">
          {sessions.length === 0 ? (
            <p className="px-3 py-2 text-sm leading-6 text-muted">
              Henüz araştırma yok. Sorduğun sorular burada saklanır.
            </p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className={`group flex items-center rounded-lg transition-colors ${
                  view === 'workspace' && s.id === activeId ? 'bg-subtle' : 'hover:bg-canvas'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectSession(s.id);
                    onViewChange('workspace');
                  }}
                  className="min-w-0 flex-1 px-3 py-2 text-left"
                >
                  <span className="block truncate text-sm font-medium text-primary">{s.title}</span>
                  <span className="font-mono text-[11px] text-muted">{formatDate(s.updatedAt)}</span>
                </button>
                <button
                  type="button"
                  aria-label={`"${s.title}" araştırmasını sil`}
                  onClick={() => onDeleteSession(s.id)}
                  className="mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted opacity-0 transition-opacity hover:bg-surface hover:text-primary focus-visible:opacity-100 group-hover:opacity-100 max-lg:opacity-100"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-hairline px-5 py-4">
        <button
          type="button"
          onClick={theme.toggle}
          aria-label={theme.dark ? 'Açık temaya geç' : 'Koyu temaya geç'}
          className="order-last flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-primary"
        >
          {theme.dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
        </button>
        <span
          title={offline ? 'Hizmet erişilemiyor' : health ? health.model : 'Durum kontrol ediliyor'}
          className="flex min-w-0 flex-1 items-center gap-2 text-xs font-semibold text-secondary"
        >
          <span className={`h-2 w-2 rounded-full ${health && !offline ? 'bg-online' : 'bg-muted'}`} />
          {offline ? 'Hizmet erişilemiyor' : health ? 'Hizmet aktif' : 'Durum kontrol ediliyor'}
          {health && !offline && (
            <span className="ml-auto font-mono tracking-tight text-muted">
              {health.indexed_chunks.toLocaleString('tr-TR')} bölüm
            </span>
          )}
        </span>
      </div>
    </aside>
  );
}
