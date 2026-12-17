import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteDocument,
  listDocuments,
  retryDocument,
  uploadDocument,
} from "../api/documentsApi";
import { DocumentTable } from "../components/documents/DocumentTable";
import { UploadZone } from "../components/documents/UploadZone";

export function DocumentsPage() {
  const queryClient = useQueryClient();

  const {
    data: documents = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ["documents"],
    queryFn: listDocuments,
    refetchInterval: 2500,
  });

  const uploadMutation = useMutation({
    mutationFn: uploadDocument,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });

  const retryMutation = useMutation({
    mutationFn: retryDocument,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDocument,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Knowledge Base Documents</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Upload policy, plan, and troubleshooting files. Processing runs asynchronously in the background.
        </p>
      </div>

      <UploadZone
        isUploading={uploadMutation.isPending}
        onUpload={async (file) => {
          await uploadMutation.mutateAsync(file);
        }}
      />

      <DocumentTable
        documents={documents}
        isLoading={isLoading}
        error={error instanceof Error ? error.message : null}
        onRetry={(id) => retryMutation.mutate(id)}
        onDelete={(id) => deleteMutation.mutate(id)}
        retryingId={retryMutation.isPending ? retryMutation.variables : null}
        deletingId={deleteMutation.isPending ? deleteMutation.variables : null}
      />
    </div>
  );
}
