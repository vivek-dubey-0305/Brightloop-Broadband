import { FileText, RotateCw, Trash2 } from "lucide-react";
import { DocumentItem } from "../../types";
import { StatusBadge } from "./StatusBadge";

interface DocumentTableProps {
  documents: DocumentItem[];
  isLoading: boolean;
  error: string | null;
  onRetry: (id: string) => void;
  onDelete: (id: string) => void;
  retryingId: string | null;
  deletingId: string | null;
}

export function DocumentTable({
  documents,
  isLoading,
  error,
  onRetry,
  onDelete,
  retryingId,
  deletingId,
}: DocumentTableProps) {
  if (isLoading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        Loading documents...
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700"
      >
        Failed to load documents: {error}
      </div>
    );
  }

  if (documents.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <FileText className="h-9 w-9 mx-auto text-slate-300 mb-2" />
        <p className="text-sm font-medium text-slate-700">
          No documents uploaded yet
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Upload Brightloop Broadband policies, plans, or troubleshooting guides above.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
            <th className="py-3 px-4">Document</th>
            <th className="py-3 px-4">Version</th>
            <th className="py-3 px-4">Status</th>
            <th className="py-3 px-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-sm">
          {documents.map((doc) => (
            <tr key={doc.id} className="hover:bg-slate-50/70">
              <td className="py-3 px-4">
                <div className="font-medium text-slate-900">{doc.name}</div>
                {doc.status === "failed" && doc.error && (
                  <p className="text-xs text-rose-600 mt-0.5">{doc.error}</p>
                )}
              </td>
              <td className="py-3 px-4 text-slate-600">v{doc.version}</td>
              <td className="py-3 px-4">
                <StatusBadge status={doc.status} />
              </td>
              <td className="py-3 px-4 text-right">
                <div className="inline-flex items-center gap-2">
                  {doc.status === "failed" && (
                    <button
                      type="button"
                      disabled={retryingId === doc.id}
                      onClick={() => onRetry(doc.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 disabled:opacity-50"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={deletingId === doc.id}
                    onClick={() => onDelete(doc.id)}
                    aria-label={`Delete ${doc.name}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
