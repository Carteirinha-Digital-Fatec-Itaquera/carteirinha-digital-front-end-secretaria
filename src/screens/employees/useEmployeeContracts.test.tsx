import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEmployeeContracts } from "./useEmployeeContracts";
import {
  getContractAttention,
  type ContractAttention,
} from "../../api/employee/employeeContracts";
const session = vi.hoisted(() => ({
  token: "",
  callbacks: new Set<() => void>(),
}));
vi.mock("../../api/auth/session", () => ({
  checkSession: () => ({ token: session.token }),
  onSessionClear: (fn: () => void) => {
    session.callbacks.add(fn);
    return () => session.callbacks.delete(fn);
  },
}));
vi.mock("../../api/employee/employeeContracts", () => ({
  getContractAttention: vi.fn(),
}));
let sequence = 0;
const data: ContractAttention = {
  checkedOn: "2026-12-08",
  totalEmployees: 127,
  expiredEmployees: 2,
  dueSoonEmployees: 125,
  items: [],
};
function Reader({ id }: { id: string }) {
  const state = useEmployeeContracts();
  return (
    <div data-testid={id}>
      {state.error || state.data?.totalEmployees || "aguardando"}
    </div>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  session.token = "fictitious-session-" + ++sequence;
  vi.mocked(getContractAttention).mockResolvedValue(data);
});
afterEach(cleanup);
describe("Resumo global de contratos", () => {
  it("compartilha consulta entre menu e lista e invalida uma vez por evento", async () => {
    render(
      <>
        <Reader id="menu" />
        <Reader id="list" />
      </>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("list")).toHaveTextContent("127"),
    );
    expect(getContractAttention).toHaveBeenCalledTimes(1);
    vi.mocked(getContractAttention).mockResolvedValue({
      ...data,
      totalEmployees: 126,
    });
    await act(async () => {
      window.dispatchEvent(new Event("employees:updated"));
    });
    await waitFor(() =>
      expect(screen.getByTestId("menu")).toHaveTextContent("126"),
    );
    expect(getContractAttention).toHaveBeenCalledTimes(2);
  });
  it("não converte indisponibilidade em zero contratos e permite atualização", async () => {
    vi.mocked(getContractAttention).mockRejectedValueOnce(
      new Error("API indisponível"),
    );
    render(<Reader id="list" />);
    await screen.findByText("API indisponível");
    await act(async () => {
      window.dispatchEvent(new Event("employees:updated"));
    });
    await screen.findByText("127");
  });
  it("descarta resposta tardia após encerramento da sessão", async () => {
    let resolve!: (v: ContractAttention) => void;
    vi.mocked(getContractAttention).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(<Reader id="list" />);
    await act(async () => {
      session.token = "";
      session.callbacks.forEach((fn) => fn());
      resolve(data);
    });
    expect(screen.getByTestId("list")).toHaveTextContent("aguardando");
    expect(screen.queryByText("127")).not.toBeInTheDocument();
  });
});
