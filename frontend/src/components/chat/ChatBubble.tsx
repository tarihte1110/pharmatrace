import { useState } from 'react';
import { Check, Clipboard } from 'lucide-react';
import { CitationMessage } from '@/components/chat/CitationMessage';
import type { ChatMessage, SourceCitation } from '@/types/drug';

interface ChatBubbleProps {
  message: ChatMessage;
  selectedSourceId?: number | null;
  onSelectSource: (source: SourceCitation, message: ChatMessage) => void;
}

export function ChatBubble({ message, selectedSourceId, onSelectSource }: ChatBubbleProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copyAnswer() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    window.setTimeout(() => setCopyState('idle'), 2200);
  }

  if (message.role === 'user') {
    return (
      <article className="mx-auto w-full max-w-4xl border-t-2 border-primary pt-4">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-muted">
          <span>Soru</span>
          <span>{message.timestamp}</span>
          {message.drugTag && (
            <span className="rounded-md border border-tint-border bg-tint px-2 py-0.5 text-xs font-bold text-navy">
              @ {message.drugTag}
            </span>
          )}
        </p>
        <h2 className="font-display mt-1.5 text-[26px] font-bold leading-snug tracking-tight text-primary">
          {message.content}
        </h2>
      </article>
    );
  }

  const sources = message.sources ?? [];
  const drugs = new Set(sources.map((s) => s.ilac_adi)).size;
  const docTypes = [...new Set(sources.map((s) => s.dokuman_tipi))].join(' / ');

  return (
    <article className="mx-auto w-full max-w-4xl">
      <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-muted">
        <span className="text-navy">Yanıt</span>
        <span>{message.timestamp}</span>
        {message.cached && <span>Önbellekten</span>}
        {message.isPharmaceutical === false && <span className="text-secondary">Kapsam dışı</span>}
      </p>

      <CitationMessage
        content={message.content}
        sources={sources}
        activeSourceId={selectedSourceId}
        onSelectSource={(source) => onSelectSource(source, message)}
      />

      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-hairline pt-3 text-sm font-medium text-secondary">
        <p>
          {sources.length > 0 ? (
            <>
              <strong className="font-bold text-primary">{sources.length}</strong> kaynak bölüm ·{' '}
              <strong className="font-bold text-primary">{drugs}</strong> ilaç · {docTypes}
            </>
          ) : (
            'Kaynak bulunamadı'
          )}
        </p>
        <button
          type="button"
          onClick={copyAnswer}
          className="inline-flex h-9 items-center gap-2 rounded-md px-2.5 font-semibold text-cobalt transition-colors hover:bg-subtle"
        >
          {copyState === 'copied' ? <Check className="h-4 w-4" /> : <Clipboard className="h-4 w-4" />}
          {copyState === 'copied' ? 'Kopyalandı' : copyState === 'failed' ? 'Kopyalama başarısız' : 'Yanıtı kopyala'}
        </button>
      </div>
      <p className="mt-2 text-xs font-medium leading-5 text-muted">
        Bilgilendirme amaçlıdır; klinik değerlendirme ve tedavi kararlarının yerini almaz.
      </p>
    </article>
  );
}
