import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PhotosScreen from "./PhotosScreen";
import { getPendingPhotos } from "../../../api/student/getPendingPhotos";
import { approvePhoto } from "../../../api/student/approvePhoto";
vi.mock("../../../api/student/getPendingPhotos", () => ({
  getPendingPhotos: vi.fn(),
}));
vi.mock("../../../api/student/approvePhoto", () => ({ approvePhoto: vi.fn() }));
vi.mock("../../../api/employee/employeePhotos", () => ({
  getEmployeePhotoSummary: vi.fn(async () => ({ pendingCount: 0 })),
}));
vi.mock("../../../components/menuLateral/MenuLateral", () => ({
  default: () => <nav>Menu</nav>,
}));
const photos = ["A", "B"].map((n, i) => ({
  ra: String(i + 1),
  name: `Aluno Fictício ${n}`,
  email: `teste${i}@example.test`,
  photo: "/photo.jpg",
}));
const failure = {
  code: "CONFLICT",
  status: "409",
  message: "Foto já avaliada",
  timestamp: "",
  path: "",
  errorFields: null,
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPendingPhotos)
    .mockReset()
    .mockResolvedValueOnce(photos)
    .mockResolvedValue([]);
  vi.mocked(approvePhoto).mockReset().mockResolvedValue({ ok: "" });
});
afterEach(cleanup);
function mount() {
  render(
    <MemoryRouter>
      <PhotosScreen />
    </MemoryRouter>,
  );
}
it.each([
  ["Aprovar", "Foto aprovada com sucesso!"],
  ["Reprovar", "Foto reprovada com sucesso!"],
])("modal individual após %s e botão OK", async (action, title) => {
  mount();
  const buttons = await screen.findAllByRole("button", { name: action });
  fireEvent.click(buttons[0]);
  await screen.findByRole("heading", { name: title });
  fireEvent.click(screen.getByRole("button", { name: "OK" }));
  expect(screen.queryByRole("dialog", { name: title })).not.toBeInTheDocument();
});
it.each([
  ["Aprovar selecionados (2)", "Fotos aprovadas com sucesso!"],
  ["Reprovar selecionados (2)", "Fotos reprovadas com sucesso!"],
])("modal múltiplo após %s", async (action, title) => {
  mount();
  await screen.findByText("Aluno Fictício A");
  fireEvent.click(screen.getByRole("button", { name: "Selecionar todos" }));
  fireEvent.click(screen.getByRole("button", { name: action }));
  await screen.findByRole("heading", { name: title });
  expect(approvePhoto).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/2 foto\(s\)/)).toBeInTheDocument();
});
it("inspeciona erros em respostas cumpridas e preserva motivo/seleção da foto com falha", async () => {
  vi.mocked(approvePhoto)
    .mockResolvedValueOnce({ ok: "" })
    .mockResolvedValueOnce(failure);
  mount();
  const reason = await screen.findByRole("textbox", {
    name: "Motivo da reprovação de Aluno Fictício B",
  });
  fireEvent.change(reason, { target: { value: "Motivo preservado" } });
  fireEvent.click(screen.getByRole("button", { name: "Selecionar todos" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Reprovar selecionados (2)" }),
  );
  await screen.findByRole("heading", {
    name: "Avaliação concluída parcialmente",
  });
  expect(
    screen.queryByText("Fotos reprovadas com sucesso!"),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(/1 concluída\(s\); 1 não concluída/),
  ).toBeInTheDocument();
  expect(reason).toHaveValue("Motivo preservado");
  expect(
    screen.getByRole("checkbox", {
      name: "Selecionar foto de Aluno Fictício B",
    }),
  ).toBeChecked();
  expect(screen.queryByText("Aluno Fictício A")).not.toBeInTheDocument();
  expect(approvePhoto).toHaveBeenCalledWith("2", false, "Motivo preservado");
});
it("não mostra sucesso quando todas as requisições falham na rede", async () => {
  vi.mocked(approvePhoto).mockRejectedValue(new Error("Offline"));
  mount();
  await screen.findByText("Aluno Fictício A");
  fireEvent.click(screen.getByRole("button", { name: "Selecionar todos" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Aprovar selecionados (2)" }),
  );
  await screen.findByRole("heading", {
    name: "Não foi possível concluir a avaliação",
  });
  expect(
    screen.getByText(/0 concluída\(s\); 2 não concluída/),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
});
it("impede envio duplicado enquanto a API está pendente", async () => {
  let finish!: (value: { ok: string }) => void;
  vi.mocked(approvePhoto).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  mount();
  const button = (await screen.findAllByRole("button", { name: "Aprovar" }))[0];
  fireEvent.click(button);
  fireEvent.click(button);
  expect(approvePhoto).toHaveBeenCalledTimes(1);
  expect(button).toBeDisabled();
  finish({ ok: "" });
  await screen.findByRole("heading", { name: "Foto aprovada com sucesso!" });
});
