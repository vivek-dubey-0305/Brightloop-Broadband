import { AlertCircle, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { DocumentStatus } from "../../types";

const STATUS_STYLES: Record<
  DocumentStatus,
  { label: string; classes: string; icon: typeof Clock }
> = {
  queued: {
    label: "Queued",
    classes: "bg-slate-100 text-slate-700 border-slate-200",
    icon: Clock,
  },
  processing: {
    label: "Processing",
    classes: "bg-amber-50 text-amber-700 border-amber-200",
    icon: Loader2,
  },
  ready: {
    label: "Ready",
    classes: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: CheckCircle2,
  },
  failed: {
    label: "Failed",
    classes: "bg-rose-50 text-rose-700 border-rose-200",
    icon: AlertCircle,
  },
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const cfg = STATUS_STYLES[status];
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.classes}`}
    >
      <Icon
        className={`h-3.5 w-3.5 ${status === "processing" ? "animate-spin" : ""}`}
      />
      {cfg.label}
    </span>
  );
}
