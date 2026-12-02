import {
  act,
  within,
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
  vi.useRealTimers();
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
  it("mostra um único retorno acima do título e navega para a lista", async () => {
    mount();
    const back = screen.getByRole("link", { name: "Voltar para Funcionários" });
    expect(
      screen.getAllByRole("link", { name: "Voltar para Funcionários" }),
    ).toHaveLength(1);
    const title = screen.getByRole("heading", {
      name: "Importar Funcionários",
    });
    expect(
      back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(back);
    expect(screen.getByText("Lista atualizada")).toBeInTheDocument();
  });
  it("abre análise imediatamente, bloqueia cliques repetidos e fecha somente depois das linhas", async () => {
    let finishAnalysis!: (value: ImportBatch) => void;
    let finishRows!: (value: ImportRow[]) => void;
    vi.mocked(analyzeEmployees).mockReturnValue(
      new Promise((resolve) => {
        finishAnalysis = resolve;
      }),
    );
    vi.mocked(getImportRows).mockReturnValue(
      new Promise((resolve) => {
        finishRows = resolve;
      }),
    );
    mount();
    const file = screen.getByLabelText("Selecionar planilha de funcionários");
    await waitFor(() => expect(file).not.toBeDisabled());
    fireEvent.change(file, {
      target: { files: [new File(["synthetic"], "conferencia.xlsx")] },
    });
    const action = screen.getByRole("button", { name: "Analisar planilha" });
    fireEvent.click(action);
    const dialog = await screen.findByRole("dialog", {
      name: "Analisando planilha",
    });
    expect(
      within(dialog).getByRole("status", { name: "Carregando" }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("progressbar")).not.toBeInTheDocument();
    expect(action).toBeDisabled();
    fireEvent.click(action);
    expect(analyzeEmployees).toHaveBeenCalledTimes(1);
    expect(confirmImport).not.toHaveBeenCalled();
    const cancel = new Event("cancel", { bubbles: true, cancelable: true });
    fireEvent(dialog, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    await act(async () => finishAnalysis(batch));
    expect(
      screen.getByRole("dialog", { name: "Analisando planilha" }),
    ).toBeInTheDocument();
    await act(async () => finishRows(rows));
    const heading = await screen.findByRole("heading", {
      name: "Prévia da importação",
    });
    expect(
      screen.queryByRole("dialog", { name: "Analisando planilha" }),
    ).not.toBeInTheDocument();
    expect(heading).toHaveFocus();
  });
  it("encerra modal em erro e devolve foco para permitir nova análise", async () => {
    let rejectAnalysis!: (error: Error) => void;
    vi.mocked(analyzeEmployees).mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectAnalysis = reject;
      }),
    );
    mount();
    const file = screen.getByLabelText("Selecionar planilha de funcionários");
    await waitFor(() => expect(file).not.toBeDisabled());
    fireEvent.change(file, {
      target: { files: [new File(["data"], "erro.csv")] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
    await screen.findByRole("dialog", { name: "Analisando planilha" });
    await act(async () =>
      rejectAnalysis(new Error("Não foi possível analisar o arquivo.")),
    );
    await screen.findByText("Não foi possível analisar o arquivo.");
    expect(
      screen.queryByRole("dialog", { name: "Analisando planilha" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Analisar planilha" }),
    ).toHaveFocus();
    expect(confirmImport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
    await screen.findByRole("heading", { name: "Prévia da importação" });
  });
  it("encerra o carregamento quando a consulta das linhas falha", async () => {
    vi.mocked(getImportRows).mockRejectedValueOnce(
      new Error("Falha ao obter os registros analisados."),
    );
    mount();
    const file = screen.getByLabelText("Selecionar planilha de funcionários");
    await waitFor(() => expect(file).not.toBeDisabled());
    fireEvent.change(file, {
      target: { files: [new File(["data"], "erro-linhas.csv")] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
    await screen.findByText("Falha ao obter os registros analisados.");
    expect(
      screen.queryByRole("dialog", { name: "Analisando planilha" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Analisar planilha" }),
    ).toBeEnabled();
    expect(confirmImport).not.toHaveBeenCalled();
  });
  it("mostra contadores reais, colunas e mensagens de validação sem códigos isolados", async () => {
    await preview();
    const summary = screen.getByLabelText("Resumo da análise");
    expect(
      within(summary).getByText("Registros analisados").parentElement,
    ).toHaveTextContent("3");
    expect(
      within(summary).getByText("Aptos para cadastro").parentElement,
    ).toHaveTextContent("2");
    expect(
      within(summary).getByText("Cadastros inválidos").parentElement,
    ).toHaveTextContent("1");
    for (const name of [
      "Linha",
      "Validação",
      "Matrícula funcional",
      "Nome",
      "E-mail",
      "Contrato",
      "Cargo / função",
      "Admissão",
      "Validade",
    ])
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    expect(screen.getByText("Dados inválidos")).toBeInTheDocument();
    expect(
      screen.getByText("E-mail institucional inválido"),
    ).toBeInTheDocument();
    expect(screen.queryByText("INVALID_ROW")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", {
        name: "Dados analisados da planilha com rolagem horizontal",
      }),
    ).toHaveAttribute("tabindex", "0");
  });
  it("não permite importar quando todas as linhas são inválidas", async () => {
    vi.mocked(getImportRows).mockResolvedValue([rows[2]]);
    vi.mocked(analyzeEmployees).mockResolvedValue({
      ...batch,
      counts: {
        ...batch.counts,
        totalRows: 1,
        totalGroups: 1,
        readyCreate: 0,
        invalid: 1,
      },
    });
    await preview();
    expect(
      screen.getByRole("button", { name: "Importar 0 novos funcionários" }),
    ).toBeDisabled();
    expect(confirmImport).not.toHaveBeenCalled();
  });
  it("recupera análise sem resposta após o limite seguro, sem confirmar cadastros", async () => {
    vi.useFakeTimers();
    vi.mocked(analyzeEmployees).mockImplementation(
      (_file, signal) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Abortado", "AbortError")),
            { once: true },
          ),
        ),
    );
    mount();
    await act(async () => {});
    fireEvent.change(
      screen.getByLabelText("Selecionar planilha de funcionários"),
      { target: { files: [new File(["data"], "sem-resposta.csv")] } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
    expect(
      screen.getByRole("dialog", { name: "Analisando planilha" }),
    ).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120001);
    });
    expect(
      screen.queryByRole("dialog", { name: "Analisando planilha" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "A análise demorou mais que o esperado",
    );
    expect(
      screen.getByRole("button", { name: "Analisar planilha" }),
    ).toBeEnabled();
    expect(confirmImport).not.toHaveBeenCalled();
  });
  it("não inventa contrato ou validade quando o modelo anterior não informa esses campos", async () => {
    vi.mocked(analyzeEmployees).mockResolvedValue({
      ...batch,
      schemaVersion: "1.0",
      counts: {
        ...batch.counts,
        totalRows: 1,
        totalGroups: 1,
        readyCreate: 1,
        invalid: 0,
      },
    });
    vi.mocked(getImportRows).mockResolvedValue([
      {
        ...rows[0],
        input: {
          ...rows[0].input,
          contractType: undefined,
          validityPending: false,
          validUntil: null,
        },
      },
    ]);
    await preview();
    expect(screen.getByText("Não informado")).toBeInTheDocument();
    expect(screen.getByText("Sem data informada")).toBeInTheDocument();
    expect(screen.queryByText("INDETERMINADO")).not.toBeInTheDocument();
    expect(screen.queryByText("Indeterminada")).not.toBeInTheDocument();
  });
  it.each([
    ["EXISTS", "Já cadastrado"],
    ["AMBIGUOUS", "Requer conferência"],
    ["READY_UPDATE", "Revisar atualização"],
  ])(
    "traduz a decisão %s e preserva a mensagem recebida da API",
    async (decision, label) => {
      vi.mocked(getImportRows).mockResolvedValue([
        {
          ...rows[0],
          decision,
          errorCode: "CODE_FROM_API",
          errorMessage: "Mensagem de validação recebida da API.",
        },
      ]);
      await preview();
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(
        screen.getByText("Mensagem de validação recebida da API."),
      ).toBeInTheDocument();
      expect(screen.queryByText(decision)).not.toBeInTheDocument();
      expect(screen.queryByText("CODE_FROM_API")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Importar 0 novos funcionários" }),
      ).toBeDisabled();
    },
  );
});
