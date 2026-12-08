import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import MenuLateral from "./MenuLateral";
vi.mock("../../api/config/apiRequest", () => ({
  apiRequest: vi
    .fn()
    .mockImplementation((path: string) =>
      Promise.resolve(
        path === "/funcionarios/contratos/atencao"
          ? {
              checkedOn: "2026-12-08",
              totalEmployees: 2,
              expiredEmployees: 1,
              dueSoonEmployees: 1,
              items: [],
            }
          : { pending: 0 },
      ),
    ),
}));
let sessionToken: string;

describe("Menu responsivo da Secretaria", () => {
  beforeEach(() => {
    vi.stubGlobal("innerWidth", 390);
    sessionToken = [
      Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
        "base64url",
      ),
      Buffer.from(
        JSON.stringify({
          sub: 1,
          role: "secretary",
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
      ).toString("base64url"),
      randomBytes(32).toString("base64url"),
    ].join(".");
    // JSDOM does not implement the native dialog API; browser checks cover focus trapping.
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true;
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false;
      },
    });
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  const setup = () =>
    render(
      <MemoryRouter initialEntries={["/students"]}>
        <MenuLateral pendingPhotoCount={null} />
        <Routes>
          <Route path="/students" element={<h1>Alunos</h1>} />
          <Route path="/register" element={<h1>Cadastro</h1>} />
          <Route path="/login" element={<h1>Login</h1>} />
        </Routes>
      </MemoryRouter>,
    );
  it("fecha o painel ao navegar sem remover a sessão", async () => {
    localStorage.setItem("token", sessionToken);
    await act(async () => {
      setup();
    });
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Registrar aluno" }));
    expect(
      screen.getByRole("heading", { name: "Cadastro" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(localStorage.getItem("token")).toBe(sessionToken);
  });
  it("apresenta a contagem real de contratos no menu de funcionários", async () => {
    localStorage.setItem("token", sessionToken);
    await act(async () => {
      setup();
    });
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    expect(
      screen.getByRole("button", {
        name: "Funcionários: 2 contratos precisam de atenção",
      }),
    ).toBeInTheDocument();
  });
  it("fecha por Escape e mantém o botão de abertura disponível", async () => {
    await act(async () => {
      setup();
    });
    const trigger = screen.getByRole("button", { name: "Abrir menu" });
    fireEvent.click(trigger);
    fireEvent(
      screen.getByRole("dialog"),
      new Event("cancel", { cancelable: true }),
    );
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
  });
  it("confirma o logout antes de encerrar a sessão", async () => {
    localStorage.setItem("token", sessionToken);
    await act(async () => {
      setup();
    });

    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    fireEvent.click(screen.getByRole("button", { name: "Deslogar" }));

    expect(
      screen.getByRole("dialog", { name: "Sair da conta?" }),
    ).toBeInTheDocument();
    expect(localStorage.getItem("token")).toBe(sessionToken);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(localStorage.getItem("token")).toBe(sessionToken);
    expect(
      screen.queryByRole("dialog", { name: "Sair da conta?" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    fireEvent.click(screen.getByRole("button", { name: "Deslogar" }));
    fireEvent.click(screen.getByRole("button", { name: "Sair" }));

    expect(localStorage.getItem("token")).toBeNull();
    expect(screen.getByRole("heading", { name: "Login" })).toBeInTheDocument();
  });
});
