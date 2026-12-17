import { DocumentItem, DocumentStatus } from "../types";
import { apiFetch } from "./client";

export async function listDocuments(): Promise<DocumentItem[]> {
  const data = await apiFetch<{ documents: DocumentItem[] }>("/api/documents");
  return data.documents;
}

export async function uploadDocument(file: File): Promise<{
  id: string;
  name: string;
  status: DocumentStatus;
}> {
  const formData = new FormData();
  formData.append("file", file);

  return apiFetch("/api/documents", {
    method: "POST",
    body: formData,
  });
}

export async function retryDocument(id: string): Promise<{
  id: string;
  name: string;
  status: DocumentStatus;
}> {
  return apiFetch(`/api/documents/${encodeURIComponent(id)}/retry`, {
    method: "POST",
  });
}

export async function deleteDocument(id: string): Promise<{
  deleted: boolean;
  id: string;
}> {
  return apiFetch(`/api/documents/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
