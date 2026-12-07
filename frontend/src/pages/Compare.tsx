import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, ArrowRight, Loader2, X } from 'lucide-react';
import { SourceDrawer } from '@/components/cabinet/SourceDrawer';
import { CitationMessage } from '@/components/chat/CitationMessage';
import { fetchDrugCatalog, sendChatQuery } from '@/services/api';
import type { ChatResponse, DrugCatalogEntry, SourceCitation } from '@/types/drug';

const PRESETS = [
  'Kontrendikasyonları nelerdir?',
  'Yan etkileri nelerdir?',
  'Gebelik ve emzirme döneminde kullanımı nasıldır?',
  'Böbrek yetmezliğinde doz ayarlaması gerekir mi?',
];

interface Result {
  loading: boolean;
  error?: string;
  data?: ChatResponse;
  selected?: SourceCitation | null;
}

function citedIds(answer: string) {
  return [...answer.matchAll(/\[Kaynak\s+(\d+)\]/g)].map((m) => Number(m[1]));
}

function DrugPicker({
  label,
  catalog,
  value,
  onChange,
}: {
  label: string;
  catalog: DrugCatalogEntry[];
  value: DrugCatalogEntry | null;
  onChange: (d: DrugCatalogEntry | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return catalog
      .filter(
        (d) =>
          !q ||
          d.ilac_adi.toLocaleLowerCase('tr-TR').includes(q) ||
          d.etken_maddeler.some((e) => e.toLocaleLowerCase('tr-TR').includes(q)),
      )
      .slice(0, 8);
  }, [catalog, query]);

  if (value) {
    return (
      <div className="flex h-12 items-center justify-between gap-2 rounded-lg border border-tint-border bg-tint px-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{value.ilac_adi}</p>
          <p className="truncate text-xs text-secondary">{value.etken_maddeler.join(', ')}</p>
        </div>
        <button
          type="button"
          aria-label={`${label} seçimini kaldır`}
          onClick={() => onChange(null)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-navy hover:bg-surface"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        aria-label={label}
        placeholder={label}
        className="h-12 w-full rounded-lg border border-hairline bg-surface px-3 text-sm shadow-card placeholder:text-muted focus:border-cobalt focus:outline-none"
      />
      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-xl border border-hairline bg-surface shadow-float">
          {matches.length === 0 ? (
            <p className="px-4 py-4 text-sm text-secondary">Eşleşen ilaç bulunamadı.</p>
          ) : (
            matches.map((d) => (
              <button
                key={d.ilac_adi}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(d);
                  setQuery('');
                  setOpen(false);
                }}
                className="block w-full border-b border-hairline px-4 py-3 text-left last:border-b-0 hover:bg-subtle"
              >
                <span className="block text-sm font-semibold">{d.ilac_adi}</span>
                <span className="block text-xs text-secondary">{d.etken_maddeler.join(', ')}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function Column({ drug, result }: { drug: DrugCatalogEntry; result: Result }) {
  const [selected, setSelected] = useState<SourceCitation | null>(null);
  const [showSources, setShowSources] = useState(false);
  const sources = result.data?.sources ?? [];

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-hairline bg-surface p-5 shadow-card sm:p-6">
      <h3 className="font-display text-2xl font-semibold tracking-tight">{drug.ilac_adi}</h3>
      <p className="mb-4 text-xs text-secondary">{drug.etken_maddeler.join(', ')}</p>

      {result.loading && (
        <div className="flex items-center gap-3 py-6 text-sm font-medium text-secondary">
          <Loader2 className="h-5 w-5 animate-spin text-cobalt" />
          Kaynaklar taranıyor…
        </div>
      )}
      {result.error && (
        <div role="alert" className="flex items-start gap-3 py-4 text-sm leading-6 text-secondary">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-cobalt" />
          {result.error}
        </div>
      )}
      {result.data && (
        <>
          <CitationMessage
            content={result.data.answer}
            sources={sources}
            activeSourceId={selected?.source_id}
            onSelectSource={(s) => {
              setSelected(s);
              setShowSources(true);
            }}
          />
          <button
            type="button"
            aria-expanded={showSources}
            onClick={() => setShowSources((v) => !v)}
            className="mt-4 self-start rounded-lg border border-hairline px-3 py-2 text-sm font-semibold text-cobalt hover:bg-subtle"
          >
            {showSources ? 'Kaynakları gizle' : `${sources.length} kaynağı göster`}
          </button>
          {showSources && (
            <div className="mt-3 h-[420px] overflow-hidden rounded-xl border border-hairline">
              <SourceDrawer
                sources={sources}
                citedSourceIds={citedIds(result.data.answer)}
                selectedSource={selected}
                documentFilter="all"
                onSelectSource={setSelected}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function Compare() {
  const [catalog, setCatalog] = useState<DrugCatalogEntry[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [a, setA] = useState<DrugCatalogEntry | null>(null);
  const [b, setB] = useState<DrugCatalogEntry | null>(null);
  const [question, setQuestion] = useState('');
  const [results, setResults] = useState<[Result, Result] | null>(null);
  const [asked, setAsked] = useState<[DrugCatalogEntry, DrugCatalogEntry] | null>(null);

  useEffect(() => {
    fetchDrugCatalog()
      .then(setCatalog)
      .catch((e: unknown) => setCatalogError(e instanceof Error ? e.message : 'İlaç kataloğu alınamadı.'));
  }, []);

  const ready = a && b && question.trim() && a.ilac_adi !== b.ilac_adi;
  const busy = results?.some((r) => r.loading) ?? false;

  async function run(drug: DrugCatalogEntry, index: 0 | 1) {
    try {
      const data = await sendChatQuery({ question: question.trim(), ilac_filtresi: drug.ilac_adi });
      setResults((prev) => prev && (index === 0 ? [{ loading: false, data }, prev[1]] : [prev[0], { loading: false, data }]));
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Beklenmeyen bir hata oluştu.';
      setResults((prev) => prev && (index === 0 ? [{ loading: false, error }, prev[1]] : [prev[0], { loading: false, error }]));
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setAsked([a, b]);
    setResults([{ loading: true }, { loading: true }]);
    run(a, 0);
    run(b, 1);
  }

  return (
    <div className="chat-scroll min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <p className="text-sm font-semibold text-cobalt">İlaç karşılaştırma</p>
        <h2 className="font-display mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">
          İki ilacı aynı soruyla inceleyin
        </h2>
        <p className="mt-3 max-w-2xl text-base leading-7 text-secondary">
          Her ilaç yalnızca kendi KÜB / KT kaynaklarında aranır; yanıtlar yan yana ve kaynaklarıyla gelir.
        </p>

        <form onSubmit={onSubmit} className="mt-8 rounded-xl border border-hairline bg-surface p-5 shadow-card">
          {catalogError && (
            <p role="alert" className="mb-4 text-sm text-secondary">
              {catalogError} Sayfayı yenileyip tekrar deneyin.
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <DrugPicker label="1. ilaç" catalog={catalog} value={a} onChange={setA} />
            <DrugPicker label="2. ilaç" catalog={catalog} value={b} onChange={setB} />
          </div>
          {a && b && a.ilac_adi === b.ilac_adi && (
            <p className="mt-2 text-xs text-secondary">Karşılaştırmak için iki farklı ilaç seçin.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setQuestion(p)}
                className="rounded-md border border-hairline bg-canvas px-3 py-1.5 text-xs font-medium text-secondary hover:border-cobalt hover:text-primary"
              >
                {p}
              </button>
            ))}
          </div>
          <div className="mt-3 flex gap-3">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              aria-label="Karşılaştırma sorusu"
              placeholder="Ortak sorunuzu yazın…"
              className="h-12 min-w-0 flex-1 rounded-lg border border-hairline bg-surface px-3 text-base placeholder:text-muted focus:border-cobalt focus:outline-none"
            />
            <button
              type="submit"
              disabled={!ready || busy}
              className="inline-flex h-12 shrink-0 items-center gap-2 rounded-lg bg-navy px-5 text-sm font-bold text-surface transition-colors hover:bg-cobalt disabled:cursor-not-allowed disabled:bg-strong"
            >
              <span className="hidden sm:inline">Karşılaştır</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>

        {results && asked ? (
          <div className="mt-6 grid gap-4 pb-8 lg:grid-cols-2">
            <Column drug={asked[0]} result={results[0]} />
            <Column drug={asked[1]} result={results[1]} />
          </div>
        ) : (
          <p className="mt-6 rounded-xl border border-dashed border-strong px-5 py-8 text-center text-sm text-secondary">
            İki ilaç ve bir soru seçin; sonuçlar burada yan yana görünür.
          </p>
        )}
      </div>
    </div>
  );
}
