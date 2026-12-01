import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import EmployeeImport from "./EmployeeImport";
vi.mock("../../components/menuLateral/MenuLateral", () => ({
  default: () => <nav>Menu</nav>,
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("habilita seleção do modelo oficial, sem cadastrar ao selecionar ou soltar o arquivo", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  render(
    <MemoryRouter initialEntries={["/funcionarios/importar"]}>
      <Routes>
        <Route path="/funcionarios/importar" element={<EmployeeImport />} />
        <Route path="/funcionarios" element={<p>Lista de funcionários</p>} />
      </Routes>
    </MemoryRouter>,
  );
  const file = screen.getByLabelText("Selecionar planilha de funcionários");
  await waitFor(() => expect(file).not.toBeDisabled());
  expect(file).toHaveAttribute("accept", ".xlsx,.csv");
  fireEvent.change(file, {
    target: { files: [new File(["synthetic"], "ficticia.xlsx")] },
  });
  expect(
    screen.getByRole("button", { name: "Analisar planilha" }),
  ).not.toBeDisabled();
  fireEvent.drop(
    screen.getByRole("region", { name: "Importação de funcionários" }),
    { dataTransfer: { files: [] } },
  );
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("link", { name: "Voltar para Funcionários" }),
  );
  expect(screen.getByText("Lista de funcionários")).toBeInTheDocument();
});
