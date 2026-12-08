import { apiRequest } from "../config/apiRequest";
export interface ContractAttentionItem {
  employeeId: string;
  assignmentId: string;
  name: string;
  registrationNumber: string | null;
  title: string;
  contractType: string;
  admissionDate: string;
  startsOn: string | null;
  validUntil: string;
  days: number;
  status: "EXPIRED" | "DUE_SOON";
  expectedVersion: number;
  nextValidUntil: string;
  canRenew: boolean;
  renewalBlockReason: string | null;
  otherOpenAssignments: number;
}
export interface ContractAttention {
  checkedOn: string;
  totalEmployees: number;
  expiredEmployees: number;
  dueSoonEmployees: number;
  items: ContractAttentionItem[];
}
export interface ContractDecisionResult {
  employeeId: string;
  assignmentId: string;
  action: "RENEW" | "END";
  name: string;
  previousValidUntil: string;
  validUntil: string | null;
  archived: boolean;
  version: number;
}
export function getContractAttention(signal?: AbortSignal) {
  return apiRequest<ContractAttention>("/funcionarios/contratos/atencao", {
    signal,
  });
}
export async function decideContract(
  item: ContractAttentionItem,
  action: "RENEW" | "END",
  reason: string,
  requestId: string,
  signal?: AbortSignal,
) {
  const result = await apiRequest<ContractDecisionResult>(
    "/funcionarios/" +
      encodeURIComponent(item.employeeId) +
      "/funcoes/" +
      encodeURIComponent(item.assignmentId) +
      "/decisao",
    {
      method: "POST",
      body: JSON.stringify({
        requestId,
        expectedVersion: item.expectedVersion,
        expectedValidUntil: item.validUntil,
        action,
        reason,
      }),
      signal,
    },
  );
  window.dispatchEvent(new Event("employees:updated"));
  return result;
}
