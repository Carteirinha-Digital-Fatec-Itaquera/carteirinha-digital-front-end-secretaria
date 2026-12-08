import { MemoryRouter } from "react-router-dom";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EmployeeContractAttention from "./EmployeeContractAttention";
import { useEmployeeContracts } from "./useEmployeeContracts";
import {
  decideContract,
  type ContractAttentionItem,
} from "../../api/employee/employeeContracts";
import { ApiRequestError } from "../../api/config/apiRequest";
vi.mock("./useEmployeeContracts", () => ({ useEmployeeContracts: vi.fn() }));
vi.mock("../../api/employee/employeeContracts", () => ({
  decideContract: vi.fn(),
}));
const item: ContractAttentionItem = {
  employeeId: "employee",
  assignmentId: "assignment",
  name: "Pessoa Fictícia",
  registrationNumber: "0012345",
  title: "Docente",
  contractType: "DETERMINADO",
  admissionDate: "2020-01-01",
  startsOn: "2020-01-01",
  validUntil: "2026-12-08",
  days: 0,
  status: "DUE_SOON",
  expectedVersion: 4,
  nextValidUntil: "2027-12-08",
  canRenew: true,
  renewalBlockReason: null,
  otherOpenAssignments: 0,
};
const refresh = vi.fn().mockResolvedValue(undefined),
  changed = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useEmployeeContracts).mockReturnValue({
    data: {
      checkedOn: "2026-12-08",
      totalEmployees: 1,
      expiredEmployees: 0,
      dueSoonEmployees: 1,
      items: [item],
    },
    error: "",
    loading: false,
    refresh,
  });
  vi.mocked(decideContract).mockResolvedValue({
    employeeId: item.employeeId,
    assignmentId: item.assignmentId,
    action: "RENEW",
    name: item.name,
    previousValidUntil: item.validUntil,
    validUntil: item.nextValidUntil,
    archived: false,
    version: 5,
  });
});
afterEach(cleanup);
const mount = () =>
  render(
    <MemoryRouter>
      <EmployeeContractAttention onChanged={changed} />
    </MemoryRouter>,
  );
const choose = (label = "Renovar contrato") => {
  fireEvent.click(screen.getByRole("button", { name: "Ver detalhes" }));
  fireEvent.click(screen.getByRole("button", { name: label }));
};
describe("Decisão explícita de contrato", () => {
  it("mostra datas reais, exige motivo e cancela sem requisição", () => {
    mount();
    choose();
    const dialog = screen.getByRole("dialog", { name: "Renovar contrato?" });
    expect(within(dialog).getByText("08/12/2026")).toBeInTheDocument();
    expect(within(dialog).getByText("08/12/2027")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Confirmar renovação" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(decideContract).not.toHaveBeenCalled();
  });
  it("confirma uma vez e só mostra sucesso após a resposta real", async () => {
    let resolve!: (v: Awaited<ReturnType<typeof decideContract>>) => void;
    vi.mocked(decideContract).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    mount();
    choose();
    fireEvent.change(screen.getByLabelText("Motivo da decisão"), {
      target: { value: "Prorrogação autorizada" },
    });
    const btn = screen.getByRole("button", { name: "Confirmar renovação" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(decideContract).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText("Contrato renovado com sucesso!"),
    ).not.toBeInTheDocument();
    resolve({
      employeeId: item.employeeId,
      assignmentId: item.assignmentId,
      action: "RENEW",
      name: item.name,
      previousValidUntil: item.validUntil,
      validUntil: item.nextValidUntil,
      archived: false,
      version: 5,
    });
    await screen.findByRole("heading", {
      name: "Contrato renovado com sucesso!",
    });
    expect(refresh).toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it("reutiliza a mesma chave após falha de rede", async () => {
    vi.mocked(decideContract).mockRejectedValueOnce(new Error("Falha de rede"));
    mount();
    choose();
    fireEvent.change(screen.getByLabelText("Motivo da decisão"), {
      target: { value: "Renovação confirmada" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar renovação" }),
    );
    await screen.findByRole("alert");
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar renovação" }),
    );
    await screen.findByText("Contrato renovado com sucesso!");
    expect(vi.mocked(decideContract).mock.calls[0][3]).toBe(
      vi.mocked(decideContract).mock.calls[1][3],
    );
  });
  it("recarrega diante de conflito de versão e não anuncia sucesso", async () => {
    vi.mocked(decideContract).mockRejectedValue(
      new ApiRequestError(409, "Cadastro alterado"),
    );
    mount();
    choose();
    fireEvent.change(screen.getByLabelText("Motivo da decisão"), {
      target: { value: "Decisão administrativa" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar renovação" }),
    );
    await screen.findByText("Cadastro alterado");
    expect(refresh).toHaveBeenCalled();
    expect(
      screen.queryByText("Contrato renovado com sucesso!"),
    ).not.toBeInTheDocument();
  });
  it.each([true, false])(
    "adapta sucesso ao arquivamento efetivo %s",
    async (archived) => {
      vi.mocked(decideContract).mockResolvedValue({
        employeeId: item.employeeId,
        assignmentId: item.assignmentId,
        action: "END",
        name: item.name,
        previousValidUntil: item.validUntil,
        validUntil: null,
        archived,
        version: 5,
      });
      mount();
      choose("Não renovar");
      fireEvent.change(screen.getByLabelText("Motivo da decisão"), {
        target: { value: "Contrato não prorrogado" },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Confirmar não renovação" }),
      );
      await screen.findByRole("heading", { name: "Contrato não renovado" });
      expect(
        screen.getByText(
          archived
            ? /cadastro de Pessoa Fictícia foi arquivado/
            : /conta e os demais vínculos foram preservados/,
        ),
      ).toBeInTheDocument();
    },
  );
  it("não oferece renovação inválida e informa vencimento já passado", () => {
    vi.mocked(useEmployeeContracts).mockReturnValue({
      data: {
        checkedOn: "2026-12-08",
        totalEmployees: 1,
        expiredEmployees: 1,
        dueSoonEmployees: 0,
        items: [
          {
            ...item,
            days: -800,
            status: "EXPIRED",
            canRenew: false,
            renewalBlockReason: "Revisão administrativa necessária",
            otherOpenAssignments: 1,
          },
        ],
      },
      error: "",
      loading: false,
      refresh,
    });
    mount();
    expect(
      screen.getByText(/contrato expirado aguardando decisão/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver detalhes" }));
    expect(
      screen.getByRole("button", { name: "Renovar contrato" }),
    ).toBeDisabled();
    expect(
      screen.getByText("Revisão administrativa necessária"),
    ).toBeInTheDocument();
    expect(screen.getByText(/800 dia/)).toBeInTheDocument();
  });
});
