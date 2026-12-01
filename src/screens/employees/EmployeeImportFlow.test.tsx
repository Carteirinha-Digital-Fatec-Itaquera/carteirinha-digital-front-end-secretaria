import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import EmployeeImport from "./EmployeeImportFlow";
import {
  analyzeEmployees,
  confirmImport,
  getImportBatch,
  getImportRows,
  type ImportBatch,
  type ImportRow,
} from "../../api/employee/employeeImport";
import { checkSession } from "../../api/auth/session";
vi.mock("../../components/menuLateral/MenuLateral", () => ({
  default: () => <nav>Menu</nav>,
}));
vi.mock("../../api/employee/employeeImport", () => ({
  analyzeEmployees: vi.fn(),
  confirmImport: vi.fn(),
  getImportBatch: vi.fn(),
  getImportRows: vi.fn(),
  downloadImportReport: vi.fn(),
}));
vi.mock("../../api/auth/session", () => ({
  checkSession: vi.fn(),
  onSessionClear: () => () => {},
}));
const batch: ImportBatch = {
  batchId: "11111111-1111-4111-8111-111111111111",
  schemaVersion: "2.0-fatec",
  mode: "CREATE_ONLY",
  state: "ANALYZED",
  revision: 1,
  reviewDigest: "digest-synthetic-for-tests",
  counts: {
    totalRows: 3,
    totalGroups: 3,
    readyCreate: 2,
    readyUpdate: 0,
    exists: 0,
    invalid: 1,
    ambiguous: 0,
    succeeded: 0,
    failed: 0,
    stale: 0,
    cancelled: 0,
  },
};
const rows: ImportRow[] = [0, 1, 2].map((i) => ({
  id: `row-${i}`,
  rowNumber: i + 2,
  groupId: `group-${i}`,
  decision: i < 2 ? "READY_CREATE" : "INVALID",
  state: i < 2 ? "PENDING" : "FAILED",
  errorCode: i < 2 ? null : "INVALID_ROW",
  errorMessage: i < 2 ? null : "E-mail institucional inválido",
  input: {
    name: `Pessoa Fictícia ${i}`,
    registrationNumber: `0000${i}`,
    email: `codex.ficticio.${i}@cps.sp.gov.br`,
    admissionDate: "2026-01-02",
    assignmentTitle: "Professor de Ensino Superior",
    contractType: i === 0 ? "INDETERMINADO" : "DETERMINADO",
    validityPending: i === 1,
  },
}));
function mount() {
  return render(
    <MemoryRouter initialEntries={["/funcionarios/importar"]}>
      <Routes>
        <Route path="/funcionarios/importar" element={<EmployeeImport />} />
        <Route path="/funcionarios" element={<p>Lista atualizada</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
async function preview() {
  mount();
  const file = screen.getByLabelText("Selecionar planilha de funcionários");
  await waitFor(() => expect(file).not.toBeDisabled());
  fireEvent.change(file, {
    target: { files: [new File(["synthetic"], "ficticia.xlsx")] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
  await screen.findByRole("heading", { name: "Prévia da importação" });
}
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.stubGlobal("crypto", webcrypto);
  vi.mocked(checkSession).mockReturnValue({
    token: null,
    generation: 0,
    notice: false,
  });
  vi.mocked(analyzeEmployees).mockResolvedValue(batch);
  vi.mocked(getImportRows).mockResolvedValue(rows);
  vi.mocked(confirmImport).mockResolvedValue({ ...batch, state: "RUNNING" });
  vi.mocked(getImportBatch).mockResolvedValue({
    ...batch,
    state: "COMPLETED",
    progress: {
      total: 2,
      processed: 2,
      succeeded: 2,
      failed: 0,
      cancelled: 0,
      percentage: 100,
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("Importação com análise e confirmação separadas", () => {
  it("selecionar arquivo não analisa nem cadastra; mostra erros por linha e validade pendente", async () => {
    mount();
    const file = screen.getByLabelText("Selecionar planilha de funcionários");
    await waitFor(() => expect(file).not.toBeDisabled());
    fireEvent.change(file, {
      target: { files: [new File(["synthetic"], "ficticia.xlsx")] },
    });
    expect(analyzeEmployees).not.toHaveBeenCalled();
    expect(confirmImport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
    await screen.findByText("E-mail institucional inválido");
    expect(screen.getByText("Pendente prorrogação")).toBeInTheDocument();
    expect(screen.getAllByText("02/01/2026")).toHaveLength(3);
  });
  it("cancela a confirmação sem cadastrar", async () => {
    await preview();
    fireEvent.click(
      screen.getByRole("button", { name: "Importar 2 novos funcionários" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(confirmImport).not.toHaveBeenCalled();
  });
  it("confirma somente grupos aptos e atualiza a lista após OK", async () => {
    await preview();
    fireEvent.click(
      screen.getByRole("button", { name: "Importar 2 novos funcionários" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar importação" }),
    );
    await screen.findByRole("dialog", { name: "Importando funcionários" });
    expect(confirmImport).toHaveBeenCalledTimes(1);
    expect(vi.mocked(confirmImport).mock.calls[0][1]).toEqual([
      "group-0",
      "group-1",
    ]);
    await screen.findByRole("heading", {
      name: "Funcionários importados com sucesso!",
    });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.getByText("Lista atualizada")).toBeInTheDocument();
  });
  it("não informa sucesso total em resultado parcial", async () => {
    vi.mocked(getImportBatch).mockResolvedValue({
      ...batch,
      state: "PARTIAL",
      progress: {
        total: 2,
        processed: 2,
        succeeded: 1,
        failed: 1,
        cancelled: 0,
        percentage: 100,
      },
    });
    await preview();
    fireEvent.click(
      screen.getByRole("button", { name: "Importar 2 novos funcionários" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar importação" }),
    );
    await screen.findByRole("heading", {
      name: "Importação concluída com pendências",
    });
    expect(
      screen.queryByText("Funcionários importados com sucesso!"),
    ).not.toBeInTheDocument();
  });
  it("não cadastra quando a análise falha ou o arquivo é inválido", async () => {
    vi.mocked(analyzeEmployees).mockRejectedValue(
      new Error("API indisponível"),
    );
    mount();
    const file = screen.getByLabelText("Selecionar planilha de funcionários");
    await waitFor(() => expect(file).not.toBeDisabled());
    fireEvent.change(file, {
      target: { files: [new File(["data"], "macro.xlsm")] },
    });
    await screen.findByRole("alert");
    expect(analyzeEmployees).not.toHaveBeenCalled();
    fireEvent.change(file, {
      target: { files: [new File(["data"], "ficticia.csv")] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
    await screen.findByText("API indisponível");
    expect(confirmImport).not.toHaveBeenCalled();
  });
  it("recupera o mesmo lote após atualização sem reenviar confirmação", async () => {
    vi.mocked(checkSession).mockReturnValue({
      token: "session-test-only",
      generation: 0,
      notice: false,
    });
    const digest = await webcrypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("session-test-only"),
    );
    const key =
      "employee-import.batch." +
      Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
    sessionStorage.setItem(key, JSON.stringify({ batchId: batch.batchId }));
    mount();
    await screen.findByRole("heading", {
      name: "Funcionários importados com sucesso!",
    });
    expect(getImportBatch).toHaveBeenCalledWith(
      batch.batchId,
      expect.any(AbortSignal),
    );
    expect(confirmImport).not.toHaveBeenCalled();
  });
  it.each([
    ["CANCELLED", "Importação cancelada"],
    ["EXPIRED", "Análise expirada"],
    ["COMPLETED", "Nenhum funcionário foi cadastrado"],
  ] as const)(
    "não anuncia sucesso para estado %s sem cadastro",
    async (state, title) => {
      vi.mocked(getImportBatch).mockResolvedValue({
        ...batch,
        state,
        progress: {
          total: 2,
          processed: 2,
          succeeded: 0,
          failed: 2,
          cancelled: 0,
          percentage: 100,
        },
      });
      await preview();
      fireEvent.click(
        screen.getByRole("button", { name: "Importar 2 novos funcionários" }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Confirmar importação" }),
      );
      await screen.findByRole("heading", { name: title });
      expect(
        screen.queryByText("Funcionários importados com sucesso!"),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "OK" }));
      expect(screen.queryByText("Lista atualizada")).not.toBeInTheDocument();
    },
  );
  it("mantém progresso real abaixo de 100 e impede confirmação duplicada enquanto a API demora", async () => {
    vi.mocked(getImportBatch).mockResolvedValue({
      ...batch,
      state: "RUNNING",
      progress: {
        total: 2,
        processed: 1,
        succeeded: 1,
        failed: 0,
        cancelled: 0,
        percentage: 50,
      },
    });
    await preview();
    fireEvent.click(
      screen.getByRole("button", { name: "Importar 2 novos funcionários" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar importação" }),
    );
    await screen.findByText("50%");
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "50");
    expect(
      screen.queryByRole("heading", {
        name: "Funcionários importados com sucesso!",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Importar 2 novos funcionários" }),
    ).toBeDisabled();
    expect(confirmImport).toHaveBeenCalledTimes(1);
  });
  it("não anuncia falha definitiva nem repete cadastro quando o acompanhamento fica indisponível", async () => {
    vi.mocked(getImportBatch).mockRejectedValue(new Error("API indisponível"));
    await preview();
    fireEvent.click(
      screen.getByRole("button", { name: "Importar 2 novos funcionários" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar importação" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "O estado do lote é desconhecido",
      ),
    );
    expect(
      screen.getByRole("dialog", { name: "Importando funcionários" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {
        name: "Funcionários importados com sucesso!",
      }),
    ).not.toBeInTheDocument();
    expect(confirmImport).toHaveBeenCalledTimes(1);
  });
});
