import { useState, useEffect, useRef } from 'react';
import { MessageSquare, Send, Loader2, AlertCircle, RotateCcw } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { Button } from '../primitives/Button';
import { getFriendlyApiError } from '../../utils/errors';
import { cn } from '../../lib/utils';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  usedVision?: boolean;
}

interface DesignChatResponse {
  reply: string;
  used_vision: boolean;
  stale_analysis_warning: boolean;
}

interface DesignAssistantChatProps {
  projectId: number;
  generationId: number;
  variationId?: number | null;
  isRefinement?: boolean;
}

function renderFormattedReply(text: string) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return null;
        const isBullet = /^[-*]\s+/.test(trimmed);
        const cleanLine = isBullet ? trimmed.replace(/^[-*]\s+/, '• ') : trimmed;
        // Render **bold** cleanly and strip any stray single * markers
        const parts = cleanLine.split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={idx} className={isBullet ? 'pl-1.5' : undefined}>
            {parts.map((part, j) => {
              if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
                return <strong key={j} className="font-semibold text-text-primary">{part.slice(2, -2)}</strong>;
              }
              return <span key={j}>{part.replace(/\*/g, '')}</span>;
            })}
          </p>
        );
      })}
    </div>
  );
}

const STARTER_PROMPTS = [
  'Why were these colors chosen?',
  'What should I buy or change first?',
  'How can I improve the lighting?',
];

export function DesignAssistantChat({
  projectId,
  generationId,
  variationId = null,
  isRefinement = false,
}: DesignAssistantChatProps) {
  const contextKey = `${projectId}:${generationId}:${variationId ?? 'none'}`;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Reset conversation context whenever project, generation, or variation changes
  useEffect(() => {
    setMessages([]);
    setInput('');
    setError(null);
    setLoading(false);
  }, [contextKey]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = { role: 'user', content: trimmed };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setError(null);
    setLoading(true);

    try {
      const res = await api.post<DesignChatResponse>(
        '/chat',
        {
          generation_id: generationId,
          variation_id: variationId ?? null,
          message: trimmed,
          history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) })),
        },
        30_000
      );

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: res.reply, usedVision: res.used_vision },
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : getFriendlyApiError(err, 'Could not get a response. Please try again.');
      setError(msg);
      // Roll back the unsent user message into input so the user can retry easily
      setMessages(messages);
      setInput(trimmed);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-accent" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-widest text-text-secondary">
            Ask about this design
          </h3>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              setError(null);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-text-tertiary hover:text-text-primary transition-colors"
            title="Clear conversation"
          >
            <RotateCcw className="h-3 w-3" />
            Clear
          </button>
        )}
      </div>

      {isRefinement && messages.length === 0 && (
        <p className="text-[11px] text-text-tertiary leading-relaxed">
          Visual questions inspect this edited version directly; stored room analysis reflects the original room.
        </p>
      )}

      {/* Starter prompts when conversation is empty */}
      {messages.length === 0 && (
        <div className="flex flex-wrap gap-1.5">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loading}
              onClick={() => void sendMessage(prompt)}
              className="rounded-full border border-border bg-surface-alt px-3 py-1.5 text-xs font-medium text-text-secondary hover:border-accent/50 hover:text-accent transition-colors text-left"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Scrollable conversation history */}
      {messages.length > 0 && (
        <div
          ref={scrollRef}
          className="max-h-64 overflow-y-auto space-y-3 pr-1"
        >
          {messages.map((m, i) => (
            <div
              key={i}
              className={cn(
                'rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap',
                m.role === 'user'
                  ? 'bg-accent text-white ml-6'
                  : 'bg-surface-alt border border-border text-text-primary mr-4'
              )}
            >
              {m.role === 'assistant' ? renderFormattedReply(m.content) : m.content}
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-text-tertiary px-2 py-1">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              <span>Thinking...</span>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-danger/30 bg-danger-subtle px-3 py-2 flex items-start gap-2 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{error}</span>
        </div>
      )}

      {/* Input row */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value.slice(0, 1000))}
          placeholder="Ask about colors, furniture, layout..."
          disabled={loading}
          maxLength={1000}
          className="min-w-0 flex-1 h-9 rounded-lg border border-border bg-surface-alt px-3 text-xs sm:text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent transition-all"
          aria-label="Ask a question about this design"
        />
        <Button
          type="submit"
          variant="primary"
          size="sm"
          disabled={loading || !input.trim()}
          loading={loading}
          aria-label="Send question"
          className="h-9 px-3 shrink-0"
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </div>
  );
}
