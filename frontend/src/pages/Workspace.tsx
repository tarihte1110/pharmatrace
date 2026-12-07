import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { FilterBar } from '@/components/cabinet/FilterBar';
import { SourceDrawer } from '@/components/cabinet/SourceDrawer';
import { ChatBubble } from '@/components/chat/ChatBubble';
import { ChatInput } from '@/components/chat/ChatInput';
import { sendChatQuery } from '@/services/api';
import type {
  ChatMessage,
  DocumentTypeFilter,
  DrugCatalogEntry,
  SourceCitation,
} from '@/types/drug';

const QUICK_TOPICS = [
  {
    label: 'Doz Aşımı',
    question: 'Parasetamol doz aşımında toksisite bulguları ve başvuru eşikleri nelerdir?',
  },
  {
    label: 'Gebelik & Laktasyon',
    question: 'Gebelik ve emzirme döneminde bu ilacın kullanımına ilişkin prospektüs bilgisi nedir?',
  },
  {
    label: 'Böbrek / Karaciğer',
    question: 'Böbrek veya karaciğer yetmezliğinde doz ayarlaması nasıl yapılır?',
  },
  {
    label: 'Etkileşimler',
    question: 'Bu ilacın kontrendikasyonları ve önemli ilaç etkileşimleri nelerdir?',
  },
];

const SAMPLE_QUESTIONS = [
  {
    eyebrow: 'GÜVENLİLİK / DOZ',
    question: 'Parasetamol yüksek dozda karaciğeri nasıl etkiler?',
  },
  {
    eyebrow: 'ÖZEL POPÜLASYON',
    question: 'Gebelikte hangi ağrı kesiciler kullanılmamalıdır?',
  },
  {
    eyebrow: 'DOZ AYARLAMASI',
    question: 'Böbrek yetmezliğinde doz ayarlaması gerekir mi?',
  },
];

interface WorkspaceProps {
  initialMessages: ChatMessage[];
  onMessagesChange: (messages: ChatMessage[]) => void;
}

function getCitedSourceIds(answer: string) {
  const sourceIds = new Set<number>();
  const citationPattern = /\[Kaynak\s+(\d+)\]/g;
  let match: RegExpExecArray | null;

  while ((match = citationPattern.exec(answer)) !== null) {
    sourceIds.add(Number(match[1]));
  }

  return [...sourceIds];
}

function matchesDocumentFilter(source: SourceCitation, filter: DocumentTypeFilter) {
  if (filter === 'all') return true;
  const documentType = source.dokuman_tipi.toLocaleUpperCase('tr-TR').replace('Ü', 'U');
  return filter === 'KÜB' ? documentType.includes('KUB') : documentType.includes('KT');
}

export function Workspace({ initialMessages, onMessagesChange }: WorkspaceProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState('');
  const [ilacFiltresi, setIlacFiltresi] = useState('');
  const [etkenFiltresi, setEtkenFiltresi] = useState('');
  const [documentFilter, setDocumentFilter] = useState<DocumentTypeFilter>('all');
  const [taggedDrug, setTaggedDrug] = useState<DrugCatalogEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastAnswer = [...initialMessages].reverse().find((m) => m.role === 'assistant');
  const [activeSources, setActiveSources] = useState<SourceCitation[]>(lastAnswer?.sources ?? []);
  const [citedSourceIds, setCitedSourceIds] = useState<number[]>(
    lastAnswer ? getCitedSourceIds(lastAnswer.content) : [],
  );
  const [selectedSource, setSelectedSource] = useState<SourceCitation | null>(null);
  const firstRender = useRef(true);
  const [mobileSourcesOpen, setMobileSourcesOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    onMessagesChange(messages);
  }, [messages, onMessagesChange]);

  useEffect(() => {
    if (messages.length === 0 && !loading) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function handleAsk(questionText: string, drugTag = taggedDrug) {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: trimmed,
      drugTag: drugTag?.ilac_adi,
      timestamp: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setTaggedDrug(null);
    setLoading(true);

    try {
      const response = await sendChatQuery({
        question: trimmed,
        ilac_filtresi: drugTag?.ilac_adi || ilacFiltresi,
        etken_madde_filtresi: etkenFiltresi,
        dokuman_tipi: documentFilter === 'all' ? null : documentFilter === 'KÜB' ? 'KUB' : 'KT',
      });

      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: response.answer,
        sources: response.sources,
        isPharmaceutical: response.is_pharmaceutical,
        cached: response.cached,
        timestamp: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setActiveSources(response.sources);
      const sourceIds = getCitedSourceIds(response.answer);
      setCitedSourceIds(sourceIds);
      setSelectedSource(
        response.sources.find((source) => sourceIds.includes(source.source_id)) ??
          response.sources[0] ??
          null,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Beklenmeyen bir hata oluştu.');
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    handleAsk(input, taggedDrug);
  }

  const hasSources = activeSources.length > 0;
  const filterBar = (
      <FilterBar
        ilacFiltresi={ilacFiltresi}
        etkenFiltresi={etkenFiltresi}
        documentFilter={documentFilter}
        onIlacChange={setIlacFiltresi}
        onEtkenChange={setEtkenFiltresi}
        onDocumentFilterChange={setDocumentFilter}
      />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        className={`mx-auto grid min-h-0 w-full max-w-[1800px] flex-1 grid-cols-1 overflow-hidden ${
          hasSources ? 'lg:grid-cols-[minmax(0,1fr)_440px] xl:grid-cols-[minmax(0,1fr)_480px]' : ''
        }`}
      >
        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <div className="chat-scroll min-h-0 flex-1 space-y-6 overflow-y-auto overflow-x-hidden px-4 py-6 pb-10 sm:px-8 sm:py-8 sm:pb-12">
            {messages.length === 0 && (
              <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center py-6 sm:py-10">
                <p className="text-sm font-semibold text-cobalt">TİTCK resmî KÜB ve KT arşivi</p>
                <h2 className="font-display mt-2 text-3xl font-bold leading-tight tracking-tight text-primary sm:text-4xl">
                  Prospektüste ne arıyorsunuz?
                </h2>
                <p className="mt-2 max-w-xl text-base font-medium leading-7 text-secondary">
                  Her yanıt, dayandığı resmî belge bölümüne bağlanır; kaynağı yanında görürsünüz.
                </p>

                <div className="mt-6">
                  <ChatInput
                    inline
                    value={input}
                    loading={loading}
                    taggedDrug={taggedDrug}
                    onChange={setInput}
                    onTaggedDrugChange={setTaggedDrug}
                    onSubmit={onSubmit}
                  />
                  <div className="mt-3">{filterBar}</div>
                </div>

                <section className="mt-10" aria-labelledby="samples-heading">
                  <h3 id="samples-heading" className="mb-1 text-sm font-bold text-primary">
                    Örnek sorular
                  </h3>
                  <ul className="border-t border-strong">
                    {SAMPLE_QUESTIONS.map(({ eyebrow, question }) => (
                      <li key={question} className="border-b border-hairline">
                        <button
                          type="button"
                          onClick={() => handleAsk(question)}
                          className="grid w-full gap-0.5 px-1 py-3.5 text-left transition-colors hover:bg-subtle sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-4"
                        >
                          <span className="text-sm font-semibold text-muted">{eyebrow}</span>
                          <span className="text-base font-semibold leading-6 text-primary">{question}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 text-sm font-medium leading-6 text-secondary">
                    <span className="font-bold text-primary">Sık konular: </span>
                    {QUICK_TOPICS.map(({ label, question }, i) => (
                      <span key={label}>
                        {i > 0 && ' · '}
                        <button
                          type="button"
                          onClick={() => handleAsk(question)}
                          className="font-semibold text-cobalt underline decoration-tint-border underline-offset-4 hover:decoration-cobalt"
                        >
                          {label}
                        </button>
                      </span>
                    ))}
                  </p>
                </section>

                <p className="mt-10 border-t border-hairline pt-4 text-xs font-medium leading-5 text-muted">
                  PharmaTrace resmî prospektüs kayıtlarında bilgi erişimi sağlar; klinik değerlendirme ve tedavi kararlarının yerini almaz.
                </p>
              </div>
            )}

            {messages.map((message) => (
              <ChatBubble
                key={message.id}
                message={message}
                selectedSourceId={selectedSource?.source_id}
                onSelectSource={(source, sourceMessage) => {
                  setActiveSources(sourceMessage.sources ?? []);
                  setCitedSourceIds(getCitedSourceIds(sourceMessage.content));
                  setSelectedSource(source);
                  if (!matchesDocumentFilter(source, documentFilter)) {
                    setDocumentFilter('all');
                  }
                  setMobileSourcesOpen(true);
                }}
              />
            ))}

            {loading && (
              <div className="mx-auto flex w-full max-w-4xl items-center gap-3 rounded-xl border border-hairline bg-surface px-5 py-4 text-sm shadow-card font-medium text-secondary">
                <Loader2 className="h-5 w-5 animate-spin text-cobalt" />
                <span>Resmi kaynaklar taranıyor, klinik yanıt hazırlanıyor…</span>
              </div>
            )}

            {error && (
              <div role="alert" className="mx-auto flex w-full max-w-4xl items-start gap-3 rounded-xl border border-hairline bg-surface px-5 py-4 text-sm shadow-card font-medium leading-6 text-secondary">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-cobalt" />
                <span>{error}</span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {messages.length > 0 && (
            <div className="shrink-0 border-t border-hairline bg-canvas pb-4 pt-3">
              <div className="mb-2 px-4 sm:px-6">{filterBar}</div>
              <ChatInput
                value={input}
                loading={loading}
                taggedDrug={taggedDrug}
                onChange={setInput}
                onTaggedDrugChange={setTaggedDrug}
                onSubmit={onSubmit}
              />
            </div>
          )}
        </section>

        {hasSources && (
          <section className="hidden min-h-0 overflow-hidden lg:block">
            <SourceDrawer
              sources={activeSources}
              citedSourceIds={citedSourceIds}
              selectedSource={selectedSource}
              documentFilter={documentFilter}
              onSelectSource={setSelectedSource}
            />
          </section>
        )}
      </div>

      {mobileSourcesOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Kaynak panelini kapat"
            onClick={() => setMobileSourcesOpen(false)}
            className="absolute inset-0 h-full w-full bg-scrim"
          />
          <div className="absolute inset-x-0 bottom-0 flex h-[85dvh] flex-col overflow-hidden rounded-t-xl border-t border-hairline bg-canvas shadow-float sm:left-auto sm:right-0 sm:top-0 sm:h-full sm:w-[480px] sm:rounded-none">
            <div aria-hidden="true" className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-strong sm:hidden" />
            <div className="min-h-0 flex-1">
              <SourceDrawer
                sources={activeSources}
                citedSourceIds={citedSourceIds}
                selectedSource={selectedSource}
                documentFilter={documentFilter}
                onSelectSource={setSelectedSource}
                onClose={() => setMobileSourcesOpen(false)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
