import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import UploadStudentsScreen from "./UploadStudentsScreen";
import {
  analyzeStudents,
  confirmStudentImport,
  getStudentImport,
  downloadStudentReport,
  type StudentImportBatch,
} from "../../../api/secretary/studentImport";
vi.mock("../../../components/menuLateral/MenuLateral", () => ({
  default: () => <nav>Menu</nav>,
}));
vi.mock("../../../api/auth/session", () => ({
  checkSession: () => ({ token: null, generation: 0 }),
  onSessionClear: () => () => {},
}));
vi.mock("../../../api/secretary/studentImport", () => ({
  analyzeStudents: vi.fn(),
  confirmStudentImport: vi.fn(),
  getStudentImport: vi.fn(),
  downloadStudentReport: vi.fn(),
}));
const batch: StudentImportBatch = {
  batchId: "11111111-1111-4111-8111-111111111111",
  fileName: "alunos-ficticios.csv",
  state: "ANALYZED",
  revision: 1,
  reviewDigest: "revisao-ficticia",
  expiresAt: "2099-01-01T00:00:00Z",
  counts: {
    totalRows: 4,
    readyCreate: 1,
    exists: 1,
    invalid: 1,
    problems: 1,
    succeeded: 0,
    failed: 0,
    ignored: 0,
  },
  progress: { total: 1, processed: 0, percent: 0 },
  rows: ["READY_CREATE", "EXISTS", "INVALID", "PROBLEM"].map((decision, i) => ({
    id: "row-" + i,
    rowNumber: i + 2,
    decision,
    state: "PENDING",
    errorMessage:
      i === 2 ? "E-mail inválido" : i === 3 ? "RA repetido no arquivo" : null,
    input: {
      ra: "00" + i,
      name: "Pessoa Fictícia " + i,
      email: "pessoa" + i + "@example.test",
      course: "DSM",
      period: "Noturno",
      status: "Em curso",
      admission: "2026-1",
      cpf: null,
      birthDate: null,
    },
  })),
};
const mount = () =>
  render(
    <MemoryRouter>
      <UploadStudentsScreen />
    </MemoryRouter>,
  );
const select = async (ext = "csv") => {
  const input = screen.getByLabelText("Selecionar planilha de alunos");
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, {
    target: { files: [new File(["ficticio"], "alunos-ficticios." + ext)] },
  });
};
const preview = async () => {
  mount();
  await select();
  fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
  await screen.findByRole("heading", { name: "Prévia da importação" });
};
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.mocked(downloadStudentReport).mockResolvedValue(undefined);
  vi.stubGlobal("crypto", webcrypto);
  vi.mocked(analyzeStudents).mockResolvedValue(batch);
  vi.mocked(confirmStudentImport).mockResolvedValue({
    ...batch,
    state: "RUNNING",
  });
  vi.mocked(getStudentImport).mockResolvedValue({
    ...batch,
    state: "COMPLETED",
    counts: { ...batch.counts, succeeded: 1, ignored: 3 },
    progress: { total: 1, processed: 1, percent: 100 },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("Importação de alunos sem cadastro na análise", () => {
  it.each(["xlsx", "xls", "csv", "txt", "pdf"])(
    "aceita seleção %s sem analisar ou confirmar",
    async (ext) => {
      mount();
      await select(ext);
      expect(analyzeStudents).not.toHaveBeenCalled();
      expect(confirmStudentImport).not.toHaveBeenCalled();
      expect(screen.getByText("alunos-ficticios." + ext)).toBeInTheDocument();
    },
  );
  it("mostra modal imediato sem percentual e bloqueia análise duplicada", async () => {
    vi.mocked(analyzeStudents).mockReturnValue(new Promise(() => {}));
    mount();
    await select();
    const button = screen.getByRole("button", { name: "Analisar planilha" });
    fireEvent.click(button);
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Analisando planilha" });
    expect(within(dialog).queryByRole("progressbar")).not.toBeInTheDocument();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog).toHaveAttribute("open");
    expect(analyzeStudents).toHaveBeenCalledTimes(1);
  });
  it("mostra contadores, dados acadêmicos e validações reais sem confirmar", async () => {
    await preview();
    for (const label of [
      "Total analisado",
      "Alunos aptos",
      "Alunos já cadastrados",
      "Registros inválidos",
      "Registros com problemas",
    ])
      expect(screen.getByText(label)).toBeInTheDocument();
    for (const header of [
      "RA",
      "Curso",
      "Turno",
      "Situação acadêmica",
      "Ingresso",
    ])
      expect(
        screen.getByRole("columnheader", { name: header }),
      ).toBeInTheDocument();
    expect(screen.getByText("RA repetido no arquivo")).toBeInTheDocument();
    expect(confirmStudentImport).not.toHaveBeenCalled();
  });
  it("cancela sem cadastrar e confirma somente aptos uma vez", async () => {
    await preview();
    fireEvent.click(
      screen.getByRole("button", { name: "Importar 1 novo aluno" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(confirmStudentImport).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Importar 1 novo aluno" }),
    );
    const button = screen.getByRole("button", { name: "Confirmar importação" });
    fireEvent.click(button);
    fireEvent.click(button);
    await screen.findByRole("dialog", { name: "Importando alunos" });
    expect(confirmStudentImport).toHaveBeenCalledTimes(1);
    expect(vi.mocked(confirmStudentImport).mock.calls[0][1]).toEqual(["row-0"]);
    await screen.findByText("Alunos importados com sucesso!");
  });
  it("fecha modal no erro, restaura foco e permite nova análise", async () => {
    vi.mocked(analyzeStudents).mockRejectedValueOnce(
      new Error("API indisponível"),
    );
    mount();
    await select();
    fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
    await screen.findByText("API indisponível");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Analisar planilha" }),
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Analisar planilha" }));
    await screen.findByText("Prévia da importação");
  });
  it("exibe resultado parcial e relatório sem anunciar sucesso total", async () => {
    vi.mocked(getStudentImport).mockResolvedValue({
      ...batch,
      state: "PARTIAL",
      counts: { ...batch.counts, succeeded: 0, failed: 1, ignored: 3 },
      progress: { total: 1, processed: 1, percent: 100 },
    });
    await preview();
    fireEvent.click(
      screen.getByRole("button", { name: "Importar 1 novo aluno" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar importação" }),
    );
    await screen.findByText("Importação concluída com pendências");
    expect(
      screen.queryByText("Alunos importados com sucesso!"),
    ).not.toBeInTheDocument();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Baixar relatório" }),
    );
    expect(downloadStudentReport).toHaveBeenCalledWith(batch.batchId);
  });
  it("bloqueia arquivo vazio e extensão indevida", async () => {
    mount();
    const input = screen.getByLabelText("Selecionar planilha de alunos");
    await waitFor(() => expect(input).not.toBeDisabled());
    for (const file of [
      new File(["x"], "falso.exe"),
      new File([], "vazio.csv"),
    ]) {
      fireEvent.change(input, { target: { files: [file] } });
      expect(
        screen.getByRole("button", { name: "Analisar planilha" }),
      ).toBeDisabled();
    }
    expect(analyzeStudents).not.toHaveBeenCalled();
  });
});
