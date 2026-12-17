import { Upload } from "lucide-react";
import { useRef, useState } from "react";

const MAX_SIZE_BYTES = 1_000_000;

interface UploadZoneProps {
  onUpload: (file: File) => Promise<void>;
  isUploading: boolean;
}

export function UploadZone({ onUpload, isUploading }: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setLocalError(null);

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".md") && !lower.endsWith(".txt")) {
      setLocalError("Only .md and .txt files are supported.");
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setLocalError("File exceeds the 1 MB limit.");
      return;
    }

    try {
      await onUpload(file);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Upload failed.");
    }
  };

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors bg-white ${
          isDragging
            ? "border-indigo-500 bg-indigo-50/40"
            : "border-slate-300 hover:border-slate-400"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".md,.txt"
          className="hidden"
          onChange={(e) => {
            void handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Upload className="h-8 w-8 mx-auto text-slate-400 mb-2" />
        <p className="text-sm font-medium text-slate-800">
          Drop a <code className="text-indigo-600">.md</code> or{" "}
          <code className="text-indigo-600">.txt</code> file here, or{" "}
          <button
            type="button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="text-indigo-600 hover:text-indigo-700 underline font-semibold disabled:opacity-50"
          >
            browse
          </button>
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Maximum 1 MB per file. Uploading an existing filename replaces the previous version.
        </p>
      </div>

      {localError && (
        <p role="alert" className="text-sm text-rose-600 font-medium">
          {localError}
        </p>
      )}
    </div>
  );
}
