import { apiRequest } from "../config/apiRequest";
import { privateFetch } from "../config/privateFetch";
import { GLOBAL_VAR } from "../config/globalVar";
export interface StudentImportRow {
  id: string;
  rowNumber: number;
  decision: string;
  state: string;
  errorMessage: string | null;
  input: {
    ra: string;
    name: string;
    email: string;
    course: string;
    period?: string;
    status: string;
    admission: string;
    cpf: string | null;
    birthDate: string | null;
  };
}
export interface StudentImportBatch {
  processingWarning?: string | null;
  batchId: string;
  fileName: string;
  state: "ANALYZED" | "RUNNING" | "COMPLETED" | "PARTIAL" | "EXPIRED";
  revision: number;
  reviewDigest: string;
  expiresAt: string;
  counts: {
    totalRows: number;
    readyCreate: number;
    exists: number;
    invalid: number;
    problems: number;
    succeeded: number;
    failed: number;
    ignored: number;
  };
  progress: { total: number; processed: number; percent: number };
  rows: StudentImportRow[];
}
const root = "/secretaria/importacoes-alunos";
const path = (id: string) => root + "/" + encodeURIComponent(id);
export function analyzeStudents(file: File, signal?: AbortSignal) {
  const body = new FormData();
  body.set("file", file);
  return apiRequest<StudentImportBatch>(root + "/analisar", {
    method: "POST",
    body,
    signal,
  });
}
export const getStudentImport = (id: string, signal?: AbortSignal) =>
  apiRequest<StudentImportBatch>(path(id), { signal });
export const confirmStudentImport = (
  batch: StudentImportBatch,
  selectedRowIds: string[],
  requestId: string,
  signal?: AbortSignal,
) =>
  apiRequest<StudentImportBatch>(path(batch.batchId) + "/confirmar", {
    method: "POST",
    signal,
    body: JSON.stringify({
      requestId,
      revision: batch.revision,
      reviewDigest: batch.reviewDigest,
      selectedRowIds,
    }),
  });
export async function downloadStudentReport(id: string) {
  const response = await privateFetch(
    GLOBAL_VAR.BASE_URL.replace(/\/+$/, "") + path(id) + "/relatorio",
  );
  if (!response.ok)
    throw new Error("Não foi possível obter o relatório. Tente novamente.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "resultado-importacao-alunos.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
