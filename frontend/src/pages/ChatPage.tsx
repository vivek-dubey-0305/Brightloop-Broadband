import { ChatWindow } from "../components/chat/ChatWindow";

export function ChatPage() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Support Q&A</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Streamed answers with exact source passage citations. Unsupported questions are declined.
        </p>
      </div>
      <ChatWindow />
    </div>
  );
}
