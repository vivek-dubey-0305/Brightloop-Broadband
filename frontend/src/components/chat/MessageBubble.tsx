import { AlertTriangle, BookOpen, Bot, User } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { ChatMessage, Citation } from "../../types";

interface MessageBubbleProps {
  message: ChatMessage;
  onSelectCitation: (citation: Citation) => void;
}

export function MessageBubble({
  message,
  onSelectCitation,
}: MessageBubbleProps) {
  const isUser = message.role === "user";

  if (isUser) {
    return (
      <div className="flex justify-end gap-2.5">
        <div className="max-w-2xl bg-indigo-600 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm shadow-xs">
          {message.content}
        </div>
        <div className="h-8 w-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
          <User className="h-4 w-4" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start gap-2.5">
      <div className="h-8 w-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center shrink-0">
        <Bot className="h-4 w-4" />
      </div>
      <div className="max-w-2xl flex-1 space-y-2">
        <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-3 text-sm text-slate-800 shadow-xs">
          {message.error ? (
            <div className="flex items-start gap-2 text-rose-700">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{message.error}</span>
            </div>
          ) : message.content ? (
            <div className="prose prose-sm prose-slate max-w-none">
              <ReactMarkdown>{message.content}</ReactMarkdown>
              {message.isStreaming && (
                <span className="inline-block w-2 h-4 bg-indigo-500 animate-pulse ml-0.5 align-middle" />
              )}
            </div>
          ) : (
            <span className="text-slate-400 italic">Searching documents...</span>
          )}
        </div>

        {message.citations && message.citations.length > 0 && !message.declined && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <BookOpen className="h-3 w-3" />
              Sources:
            </span>
            {message.citations.map((citation) => (
              <button
                key={citation.chunkId}
                type="button"
                onClick={() => onSelectCitation(citation)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition-colors"
                title={`View passage from ${citation.documentName}`}
              >
                <span className="font-semibold">[{citation.id}]</span>
                <span>{citation.documentName}</span>
              </button>
            ))}
          </div>
        )}

        {message.metrics && (
          <p className="text-[11px] text-slate-400 px-1">
            Retrieval {message.metrics.retrievalMs}ms
            {message.metrics.ttftMs !== null && ` · TTFT ${message.metrics.ttftMs}ms`}
            {` · Total ${message.metrics.totalMs}ms`}
            {message.metrics.inputTokens !== null &&
              ` · Tokens ${message.metrics.inputTokens} in / ${message.metrics.outputTokens ?? 0} out`}
          </p>
        )}
      </div>
    </div>
  );
}
