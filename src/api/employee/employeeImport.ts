import { apiRequest } from "../config/apiRequest";
import { privateFetch } from "../config/privateFetch";
import { GLOBAL_VAR } from "../config/globalVar";
export type ImportState =
  | "ANALYZED"
  | "RUNNING"
  | "COMPLETED"
  | "PARTIAL"
  | "CANCELLED"
  | "EXPIRED";
export interface ImportProgress {
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  percentage: number;
}
export interface ImportBatch {
  batchId: string;
  schemaVersion: string;
  mode: "CREATE_ONLY" | "UPDATE";
  state: ImportState;
  revision: number;
  reviewDigest: string;
  progress?: ImportProgress;
  counts: {
    totalRows: number;
    totalGroups: number;
    readyCreate: number;
    readyUpdate: number;
    exists: number;
    invalid: number;
    ambiguous: number;
    succeeded: number;
    failed: number;
    stale: number;
    cancelled: number;
    selectedGroups?: number;
  };
}
export interface ImportRow {
  id: string;
  rowNumber: number;
  groupId: string;
  decision: string;
  state: string;
  errorCode: string | null;
  errorMessage: string | null;
  input: {
    name?: string | null;
    email?: string | null;
    registrationNumber?: string | null;
    admissionDate?: string | null;
    assignmentTitle?: string | null;
    contractType?: string | null;
    validityPending?: boolean;
    validUntil?: string | null;
  };
}
const root = "/funcionarios/importacoes";
const path = (id: string) => `${root}/${encodeURIComponent(id)}`;
export function analyzeEmployees(file: File, signal?: AbortSignal) {
  const body = new FormData();
  body.set("file", file);
  body.set("mode", "CREATE_ONLY");
  return apiRequest<ImportBatch>(`${root}/analisar`, {
    method: "POST",
    body,
    signal,
  });
}
export const getImportBatch = (id: string, signal?: AbortSignal) =>
  apiRequest<ImportBatch>(path(id), { signal });
export async function getImportRows(id: string, signal?: AbortSignal) {
  const rows: ImportRow[] = [];
  let cursor: string | null = null;
  const seen = new Set<string>();
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const page = await apiRequest<{
      items: ImportRow[];
      nextCursor: string | null;
    }>(`${path(id)}/linhas?${query}`, { signal });
    rows.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor))
      throw new Error(
        "A API repetiu a página de resultados. Recarregue a análise.",
      );
    if (cursor) seen.add(cursor);
    if (rows.length > 1000)
      throw new Error("A prévia excedeu o limite de linhas.");
  } while (cursor);
  return rows;
}
export const confirmImport = (
  batch: ImportBatch,
  selectedGroupIds: string[],
  requestId: string,
  signal?: AbortSignal,
) =>
  apiRequest<ImportBatch>(`${path(batch.batchId)}/confirmar`, {
    method: "POST",
    signal,
    body: JSON.stringify({
      requestId,
      revision: batch.revision,
      reviewDigest: batch.reviewDigest,
      selectedGroupIds,
    }),
  });
export async function downloadImportReport(id: string) {
  const response = await privateFetch(
    `${GLOBAL_VAR.BASE_URL.replace(/\/+$/, "")}${path(id)}/relatorio?format=csv`,
  );
  if (!response.ok)
    throw new Error("Não foi possível obter o relatório. Tente novamente.");
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `relatorio-importacao-${id}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
