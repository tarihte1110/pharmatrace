import { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import type { DocumentTypeFilter } from '@/types/drug';

interface FilterBarProps {
  ilacFiltresi: string;
  etkenFiltresi: string;
  documentFilter: DocumentTypeFilter;
  onIlacChange: (val: string) => void;
  onEtkenChange: (val: string) => void;
  onDocumentFilterChange: (filter: DocumentTypeFilter) => void;
}

const DOCUMENT_FILTERS: { value: DocumentTypeFilter; label: string }[] = [
  { value: 'all', label: 'Tümü' },
  { value: 'KÜB', label: 'KÜB' },
  { value: 'KT', label: 'KT' },
];

const inputClass =
  'h-10 w-full rounded-lg border border-hairline bg-surface px-3 text-sm font-medium text-primary placeholder:text-muted focus:border-cobalt focus:outline-none';

export function FilterBar({
  ilacFiltresi,
  etkenFiltresi,
  documentFilter,
  onIlacChange,
  onEtkenChange,
  onDocumentFilterChange,
}: FilterBarProps) {
  const [open, setOpen] = useState(false);
  const chips = [
    ilacFiltresi && { label: `İlaç: ${ilacFiltresi}`, clear: () => onIlacChange(''), name: 'İlaç filtresini kaldır' },
    etkenFiltresi && { label: `Etken: ${etkenFiltresi}`, clear: () => onEtkenChange(''), name: 'Etken madde filtresini kaldır' },
    documentFilter !== 'all' && {
      label: `Belge: ${documentFilter}`,
      clear: () => onDocumentFilterChange('all'),
      name: 'Belge tipi filtresini kaldır',
    },
  ].filter(Boolean) as { label: string; clear: () => void; name: string }[];

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="filter-panel"
          onClick={() => setOpen((v) => !v)}
          className={`inline-flex h-9 items-center gap-2 rounded-md border px-3.5 text-sm font-semibold transition-colors ${
            open || chips.length > 0
              ? 'border-cobalt bg-tint text-cobalt'
              : 'border-hairline bg-surface text-secondary hover:border-strong hover:text-primary'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filtreler
          {chips.length > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-md bg-cobalt px-1 text-xs font-bold text-surface">
              {chips.length}
            </span>
          )}
        </button>

        {chips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            onClick={chip.clear}
            className="inline-flex h-9 max-w-full items-center gap-2 rounded-md border border-hairline bg-surface px-3 text-xs font-semibold text-secondary hover:border-strong"
          >
            <span className="truncate">{chip.label}</span>
            <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only">{chip.name}</span>
          </button>
        ))}
      </div>

      {open && (
        <div
          id="filter-panel"
          className="mt-3 grid gap-3 rounded-xl border border-hairline bg-surface p-4 shadow-card sm:grid-cols-[1fr_1fr_auto]"
        >
          <label>
            <span className="mb-1 block text-xs font-semibold text-secondary">İlaç adı</span>
            <input
              type="text"
              value={ilacFiltresi}
              onChange={(e) => onIlacChange(e.target.value)}
              placeholder="Örn. Parol"
              className={inputClass}
            />
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-secondary">Etken madde</span>
            <input
              type="text"
              value={etkenFiltresi}
              onChange={(e) => onEtkenChange(e.target.value)}
              placeholder="Örn. Parasetamol"
              className={inputClass}
            />
          </label>
          <div>
            <span className="mb-1 block text-xs font-semibold text-secondary">Belge tipi</span>
            <div
              role="group"
              aria-label="Belge tipi"
              className="inline-flex h-10 items-center rounded-lg border border-hairline bg-subtle p-0.5"
            >
              {DOCUMENT_FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  aria-pressed={documentFilter === filter.value}
                  onClick={() => onDocumentFilterChange(filter.value)}
                  className={`h-8 min-w-12 rounded-md px-3 text-sm font-semibold transition-colors ${
                    documentFilter === filter.value
                      ? 'bg-surface text-navy shadow-card'
                      : 'text-secondary hover:text-primary'
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
