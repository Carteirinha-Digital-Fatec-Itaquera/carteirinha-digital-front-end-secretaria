import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  listEmployees,
  type EmployeeItem,
} from "../../api/employee/employeeService";
import EmployeesList from "./EmployeesList";
vi.mock("../../api/employee/employeeService", () => ({
  listEmployees: vi.fn(),
}));
vi.mock("../../components/menuLateral/MenuLateral", () => ({
  default: () => <nav>Menu</nav>,
}));
vi.mock("./EmployeeApprovedPhoto", () => ({
  default: () => <span>Foto institucional</span>,
}));
type Page = Awaited<ReturnType<typeof listEmployees>>;
const employee: EmployeeItem = {
  id: "employee-example",
  name: "Pessoa Exemplo",
  displayName: "Pessoa Exemplo",
  email: "pessoa@example.test",
  registrationNumber: "FUNC-001",
  accountStatus: "ACTIVE",
  assignmentTitles: ["Docente"],
};
const people = (count: number): EmployeeItem[] =>
  Array.from({ length: count }, (_, i) => ({
    ...employee,
    id: "person-" + i,
    name: "Pessoa Fictícia " + i,
    displayName: "Pessoa Fictícia " + i,
    email: "pessoa." + i + "@example.test",
    registrationNumber: String(20000 + i),
  }));
function serve(all: EmployeeItem[]) {
  vi.mocked(listEmployees).mockImplementation(
    async (query, cursor, _signal, archived) => {
      const q = query.toLocaleLowerCase("pt-BR");
      const matches = all.filter(
        (p) =>
          (archived || p.accountStatus !== "ARCHIVED") &&
          [p.name, p.email, p.registrationNumber ?? ""].some((value) =>
            value.toLocaleLowerCase("pt-BR").includes(q),
          ),
      );
      const start = cursor ? Number(cursor.split(":")[1]) : 0;
      return {
        items: matches.slice(start, start + 25),
        nextCursor:
          start + 25 < matches.length ? "offset:" + (start + 25) : null,
      };
    },
  );
}
function setup(strict = false) {
  const list = (
    <MemoryRouter>
      <EmployeesList />
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{list}</StrictMode> : list);
}
const search = (query: string) =>
  fireEvent.change(
    screen.getByRole("searchbox", {
      name: "Nome, e-mail ou matrícula funcional",
    }),
    { target: { value: query } },
  );
const total = () =>
  screen.getByRole("status", { name: "Total de funcionários" });
function deferred() {
  let resolve!: (page: Page) => void;
  const promise = new Promise<Page>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.mocked(listEmployees)
    .mockReset()
    .mockResolvedValue({ items: [employee], nextCursor: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Consulta completa de funcionários", () => {
  it("preserva tabela, identidade e links administrativos, sem navegação manual ou lupa obrigatória", async () => {
    setup();
    await screen.findByRole("link", { name: "Pessoa Exemplo" });
    for (const name of [
      "Foto",
      "Matrícula funcional",
      "Situação",
      "Funções",
      "Nome",
      "E-mail",
      "Consultar",
    ])
      expect(
        screen.getByRole("columnheader", { name }),
      ).toBeInTheDocument();
    expect(screen.getByText("pessoa@example.test")).toBeInTheDocument();
    expect(screen.getByText("Docente")).toBeInTheDocument();
    expect(screen.getByText("Ativa")).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: "Consultar funcionário Pessoa Exemplo",
      }),
    ).toHaveAttribute("href", "/funcionarios/" + employee.id);
    expect(
      screen.getByRole("link", { name: "Registrar funcionário" }),
    ).toHaveAttribute("href", "/funcionarios/novo");
    expect(
      screen.getByRole("link", { name: "Importar Funcionários" }),
    ).toHaveAttribute("href", "/funcionarios/importar");
    expect(
      screen.queryByRole("button", { name: "Pesquisar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Paginação de funcionários" }),
    ).not.toBeInTheDocument();
    expect(total()).toHaveTextContent("Total: 1 funcionários");
  });
  it.each([0, 12, 25, 26, 151])(
    "carrega todos os %i funcionários sem limite oculto",
    async (count) => {
      serve(people(count));
      setup();
      await waitFor(() =>
        expect(total()).toHaveTextContent("Total: " + count + " funcionários"),
      );
      expect(screen.getAllByRole("row")).toHaveLength(count ? count + 1 : 2);
      expect(listEmployees).toHaveBeenCalledTimes(
        Math.max(1, Math.ceil(count / 25)),
      );
      expect(
        screen.queryByRole("button", { name: "Próxima página" }),
      ).not.toBeInTheDocument();
      if (count > 0)
        expect(
          screen.getByRole("link", {
            name: "Pessoa Fictícia " + (count - 1),
          }),
        ).toBeInTheDocument();
    },
  );
  it("reúne páginas por cursor opaco sem duplicar funcionários e calcula o total real", async () => {
    vi.mocked(listEmployees)
      .mockResolvedValueOnce({ items: [employee], nextCursor: "opaque/+:one" })
      .mockResolvedValueOnce({
        items: [
          employee,
          { ...employee, id: "other", displayName: "Outra Pessoa" },
        ],
        nextCursor: null,
      });
    setup();
    await waitFor(() =>
      expect(total()).toHaveTextContent("Total: 2 funcionários"),
    );
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(listEmployees).toHaveBeenNthCalledWith(
      2,
      "",
      "opaque/+:one",
      expect.any(AbortSignal),
      false,
    );
  });
  it("mostra páginas progressivamente sem apresentar um total parcial como definitivo", async () => {
    const next = deferred();
    vi.mocked(listEmployees)
      .mockResolvedValueOnce({ items: people(25), nextCursor: "next" })
      .mockReturnValueOnce(next.promise);
    setup();
    await screen.findByText("25 funcionários carregados. Buscando os demais…");
    expect(total()).toHaveTextContent("Total: carregando…");
    expect(total()).not.toHaveTextContent("25 funcionários");
    expect(screen.getAllByRole("row")).toHaveLength(26);
    await act(async () =>
      next.resolve({ items: [...people(26).slice(25)], nextCursor: null }),
    );
    await waitFor(() =>
      expect(total()).toHaveTextContent("Total: 26 funcionários"),
    );
  });
  it("interrompe cursor repetido em vez de entrar em loop ou declarar total completo", async () => {
    vi.mocked(listEmployees).mockResolvedValue({
      items: [employee],
      nextCursor: "same",
    });
    setup();
    await screen.findByRole("alert");
    expect(listEmployees).toHaveBeenCalledTimes(2);
    expect(total()).toHaveTextContent("Total: indisponível");
    expect(screen.getByRole("alert")).toHaveTextContent("A API não avançou");
  });
  it("interrompe páginas sem novos registros mesmo quando os cursores continuam mudando", async () => {
    let index = 0;
    vi.mocked(listEmployees).mockImplementation(async () => ({
      items: [employee],
      nextCursor: "cursor-" + ++index,
    }));
    setup();
    await screen.findByRole("alert");
    expect(listEmployees).toHaveBeenCalledTimes(4);
    expect(total()).toHaveTextContent("indisponível");
  });
  it("preserva páginas já carregadas em falha intermediária e recupera a consulta completa sem duplicar", async () => {
    vi.mocked(listEmployees)
      .mockResolvedValueOnce({ items: people(25), nextCursor: "next" })
      .mockRejectedValueOnce(new Error("offline"));
    setup();
    await screen.findByRole("alert");
    expect(screen.getAllByRole("row")).toHaveLength(26);
    expect(total()).toHaveTextContent("indisponível");
    expect(
      screen.getByText(
        "25 funcionários carregados; a consulta não foi concluída.",
      ),
    ).toBeInTheDocument();
    serve(people(26));
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() =>
      expect(total()).toHaveTextContent("Total: 26 funcionários"),
    );
    expect(screen.getAllByRole("row")).toHaveLength(27);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("expõe falha inicial sem anunciar lista vazia ou total zero", async () => {
    vi.mocked(listEmployees).mockRejectedValueOnce(new Error("offline"));
    setup();
    await screen.findByRole("alert");
    expect(total()).toHaveTextContent("indisponível");
    expect(
      screen.queryByText("Nenhum funcionário cadastrado nesta consulta."),
    ).not.toBeInTheDocument();
  });
  it("não duplica a primeira requisição no StrictMode", async () => {
    setup(true);
    await waitFor(() =>
      expect(total()).toHaveTextContent("Total: 1 funcionários"),
    );
    expect(listEmployees).toHaveBeenCalledTimes(1);
  });
});

describe("Pesquisa automática no backend", () => {
  it.each(["FICTÍCIA 120", "pessoa.120@example.test", "20120"])(
    "pesquisa %s além da primeira página sem Enter ou clique",
    async (query) => {
      serve(people(121));
      setup();
      await waitFor(() =>
        expect(total()).toHaveTextContent("Total: 121 funcionários"),
      );
      search(query);
      await waitFor(() =>
        expect(total()).toHaveTextContent("Total: 1 funcionários"),
      );
      expect(
        screen.getByRole("link", { name: "Pessoa Fictícia 120" }),
      ).toBeInTheDocument();
      expect(listEmployees).toHaveBeenLastCalledWith(
        query,
        null,
        expect.any(AbortSignal),
        false,
      );
    },
  );
  it("debounce de 300ms agrupa digitação rápida e também funciona ao apagar ou limpar", async () => {
    vi.useFakeTimers();
    serve(people(3));
    setup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    search("P");
    search("Pe");
    search("Pessoa Fictícia 1");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299);
    });
    expect(listEmployees).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(listEmployees).toHaveBeenCalledTimes(2);
    expect(total()).toHaveTextContent("Total: 1 funcionários");
    search("Pessoa Fictícia");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(total()).toHaveTextContent("Total: 3 funcionários");
    search("");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(listEmployees).toHaveBeenLastCalledWith(
      "",
      null,
      expect.any(AbortSignal),
      false,
    );
    expect(total()).toHaveTextContent("Total: 3 funcionários");
  });
  it("não refaz a consulta por espaços externos que não mudam a pesquisa", async () => {
    vi.useFakeTimers();
    setup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    search("   ");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(listEmployees).toHaveBeenCalledTimes(1);
  });
  it("mantém a consulta anterior identificada durante atualização e rejeita resposta atrasada", async () => {
    setup();
    await screen.findByRole("link", { name: "Pessoa Exemplo" });
    const old = deferred();
    vi.mocked(listEmployees).mockReturnValueOnce(old.promise);
    search("antiga");
    await waitFor(() => expect(listEmployees).toHaveBeenCalledTimes(2));
    const signal = vi.mocked(listEmployees).mock.calls[1][2]!;
    expect(
      screen.getByRole("link", { name: "Pessoa Exemplo" }),
    ).toBeInTheDocument();
    expect(total()).toHaveTextContent("carregando");
    vi.mocked(listEmployees).mockResolvedValueOnce({
      items: [{ ...employee, id: "current", displayName: "Resultado atual" }],
      nextCursor: null,
    });
    search("atual");
    expect(signal.aborted).toBe(true);
    await screen.findByRole("link", { name: "Resultado atual" });
    await act(async () =>
      old.resolve({
        items: [{ ...employee, id: "late", displayName: "Resposta tardia" }],
        nextCursor: "do-not-follow",
      }),
    );
    expect(screen.queryByText("Resposta tardia")).not.toBeInTheDocument();
    expect(listEmployees).toHaveBeenCalledTimes(3);
  });
  it("cancela uma página antiga e substitui completamente os registros na nova consulta", async () => {
    const old = deferred();
    vi.mocked(listEmployees)
      .mockResolvedValueOnce({ items: [employee], nextCursor: "old-next" })
      .mockReturnValueOnce(old.promise);
    setup();
    await waitFor(() => expect(listEmployees).toHaveBeenCalledTimes(2));
    const signal = vi.mocked(listEmployees).mock.calls[1][2]!;
    vi.mocked(listEmployees).mockResolvedValueOnce({
      items: [{ ...employee, id: "new", displayName: "Nova consulta" }],
      nextCursor: null,
    });
    search("nova");
    await screen.findByRole("link", { name: "Nova consulta" });
    expect(signal.aborted).toBe(true);
    expect(
      screen.queryByRole("link", { name: "Pessoa Exemplo" }),
    ).not.toBeInTheDocument();
    await act(async () =>
      old.resolve({ items: people(5), nextCursor: "ignored" }),
    );
    expect(screen.getAllByRole("row")).toHaveLength(2);
  });
  it("preserva pesquisa e total ao alternar arquivados, sempre começando pelo primeiro cursor", async () => {
    const all = people(121);
    all[120].accountStatus = "ARCHIVED";
    serve(all);
    setup();
    await waitFor(() =>
      expect(total()).toHaveTextContent("Total: 120 funcionários"),
    );
    search("20120");
    await screen.findByText(
      "Nenhum funcionário encontrado para esta pesquisa.",
    );
    expect(total()).toHaveTextContent("Total: 0 funcionários");
    fireEvent.click(screen.getByLabelText("Mostrar arquivados"));
    await screen.findByRole("link", {
      name: "Pessoa Fictícia 120",
    });
    expect(total()).toHaveTextContent("Total: 1 funcionários");
    expect(listEmployees).toHaveBeenLastCalledWith(
      "20120",
      null,
      expect.any(AbortSignal),
      true,
    );
    search("");
    await waitFor(() =>
      expect(total()).toHaveTextContent("Total: 121 funcionários"),
    );
    expect(screen.getByLabelText("Mostrar arquivados")).toBeChecked();
  });
  it("distingue lista vazia e pesquisa sem resultados e restaura ao limpar", async () => {
    serve([]);
    setup();
    await screen.findByText("Nenhum funcionário cadastrado nesta consulta.");
    search("ausente");
    await screen.findByText(
      "Nenhum funcionário encontrado para esta pesquisa.",
    );
    serve([employee]);
    search("");
    await screen.findByRole("link", { name: "Pessoa Exemplo" });
    expect(total()).toHaveTextContent("Total: 1 funcionários");
  });
  it("mantém a consulta anterior em falha de pesquisa e permite recuperação", async () => {
    setup();
    await screen.findByRole("link", { name: "Pessoa Exemplo" });
    vi.mocked(listEmployees).mockRejectedValueOnce(new Error("offline"));
    search("outra");
    await screen.findByRole("alert");
    expect(
      screen.getByRole("link", { name: "Pessoa Exemplo" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/A última consulta permanece/)).toBeInTheDocument();
    expect(total()).toHaveTextContent("indisponível");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(total()).toHaveTextContent("Total: 1 funcionários"));
  });
  it("aborta a consulta ao sair da tela", async () => {
    const waiting = deferred();
    vi.mocked(listEmployees).mockReturnValue(waiting.promise);
    const view = setup();
    await waitFor(() => expect(listEmployees).toHaveBeenCalledTimes(1));
    const signal = vi.mocked(listEmployees).mock.calls[0][2]!;
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () =>
      waiting.resolve({ items: [employee], nextCursor: null }),
    );
  });
});
