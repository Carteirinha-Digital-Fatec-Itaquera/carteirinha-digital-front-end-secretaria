import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { randomUUID, randomInt } from "node:crypto";
import { preview } from "vite";
const backend = resolve(
  process.env.EMPLOYEE_BACKEND_DIR || "../carteirinha-digital-backend",
);
const portal = resolve(
  process.env.EMPLOYEE_PORTAL_DIR ||
    "../carteirinha-digital-front-end-funcionarios",
);
if (!process.env.IMPORT_TEST_SESSION_FILE)
  throw new Error(
    "Use somente a sessão gerada pelo servidor local descartável.",
  );
const { token } = JSON.parse(
  await readFile(process.env.IMPORT_TEST_SESSION_FILE, "utf8"),
);
const XLSX = createRequire(join(backend, "package.json"))("xlsx");
const { chromium } = createRequire(join(portal, "package.json"))("playwright");
const base = "http://localhost:4294",
  api = "http://localhost:3099";
const output = resolve(
  process.env.IMPORT_EVIDENCE_DIR || "docs/evidencias/importacao",
);
await mkdir(output, { recursive: true });
const server = await preview({ preview: { port: 4294, strictPort: true } });
const part = process.env.IMPORT_BROWSER_PART || "all";
const syntheticPhoto = await readFile(
  join(portal, "public", "perfil_default.png"),
);
const runSeed = 50000 + randomInt(4000) * 10;
let browser, lastPage;
const shot = (page, name) =>
  page.screenshot({ path: join(output, name + ".png"), fullPage: true });
function sheet(index) {
  const rows = [0, 1, 2].map((i) => [
    String(runSeed + index * 10 + i),
    `Pessoa Fictícia Importação ${runSeed}-${index}-${i}`,
    i ? "DETERMINADO" : "INDETERMINADO",
    "Professor de Ensino Superior",
    "2023-08-01",
    i === 1 ? "2099-12-31" : i === 2 ? "pendente prorrogação" : "",
    `codex.browser.${runSeed}.${index}.${i}@cps.sp.gov.br`,
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      [
        "Matr",
        "Nome",
        "Contrato",
        "Emprego",
        "Admissão",
        "Validade máxima",
        "e-mail institucional",
      ],
      ...rows,
    ]),
    "Dados Carteirinha Digital",
  );
  return {
    rows,
    buffer: XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
  };
}
try {
  browser = await chromium.launch();
  for (const [index, width] of (part === "photos"
    ? []
    : [320, 390, 768, 1440]
  ).entries()) {
    const context = await browser.newContext({
      viewport: { width, height: 940 },
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(45000);
    await context.addInitScript(
      (value) => localStorage.setItem("token", value),
      token,
    );
    await context.route("**/*", (route) =>
      [base, api].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort(),
    );
    // Menu-only endpoint outside the employee integration harness.
    await context.route(api + "/secretaria/fotos-pendentes", (route) =>
      route.fulfill({ json: [] }),
    );
    let confirmations = 0,
      analyses = 0;
    context.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/confirmar"))
        confirmations++;
      if (request.method() === "POST" && request.url().endsWith("/analisar"))
        analyses++;
    });
    if (width === 390)
      await context.route(
        api + "/funcionarios/importacoes/*/confirmar",
        async (route) => {
          const response = await route.fetch();
          assert.equal(response.status(), 202);
          await route.abort("connectionreset");
        },
        { times: 1 },
      );
    const page = await context.newPage();
    lastPage = page;
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto(base + "/funcionarios/importar");
    await page
      .getByLabel("Selecionar planilha de funcionários")
      .waitFor({ state: "attached" });
    await page
      .getByRole("button", { name: "Selecionar planilha", exact: true })
      .waitFor();
    await page.waitForFunction(
      () => !document.querySelector("input[type=file]")?.disabled,
    );
    const fixture = sheet(index);
    await page.getByLabel("Selecionar planilha de funcionários").setInputFiles({
      name: "funcionarios-ficticios.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: fixture.buffer,
    });
    assert.equal(analyses, 0);
    assert.equal(confirmations, 0);
    await shot(page, `upload-${width}`);
    await page
      .getByRole("button", { name: "Analisar planilha", exact: true })
      .click();
    await page.getByRole("heading", { name: "Prévia da importação" }).waitFor();
    assert.equal(analyses, 1);
    assert.equal(confirmations, 0);
    await page.getByText("Pendente prorrogação", { exact: true }).waitFor();
    await page.getByText("Indeterminada", { exact: true }).waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "A página não pode transbordar horizontalmente.",
    );
    await shot(page, `previa-${width}`);
    if (width === 768) {
      const conflict = fixture.rows[1];
      const response = await context.request.post(api + "/funcionarios", {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          requestId: randomUUID(),
          name: "Cadastro fictício já existente",
          email: conflict[6],
          registrationNumber: conflict[0],
          admissionDate: "2023-08-01",
          assignments: [{ title: "Professor de Ensino Superior" }],
        },
      });
      assert.equal(response.status(), 201);
    }
    await page
      .getByRole("button", { name: "Importar 3 novos funcionários" })
      .click();
    await page.getByRole("dialog", { name: "Confirmar importação" }).waitFor();
    await shot(page, `confirmacao-${width}`);
    if (width === 1440) {
      await page.getByRole("button", { name: "Cancelar", exact: true }).click();
      assert.equal(confirmations, 0);
      await page
        .getByRole("button", { name: "Importar 3 novos funcionários" })
        .click();
    }
    await page
      .getByRole("button", { name: "Confirmar importação", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "Importando funcionários" })
      .waitFor();
    await page.keyboard.press("Escape");
    assert(
      await page
        .getByRole("dialog", { name: "Importando funcionários" })
        .isVisible(),
    );
    await shot(page, `progresso-${width}`);
    if (width === 320) await page.reload();
    const expected =
      width === 768
        ? "Importação concluída com pendências"
        : "Funcionários importados com sucesso!";
    await page.getByRole("heading", { name: expected, exact: true }).waitFor();
    assert.equal(confirmations, 1, "Recuperação não deve repetir cadastro.");
    await shot(page, `resultado-${width}`);
    if (width === 768) {
      const download = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "Baixar relatório", exact: true })
        .last()
        .click();
      assert((await download).suggestedFilename().endsWith(".csv"));
    }
    await page.getByRole("button", { name: "OK", exact: true }).click();
    await page.waitForURL("**/funcionarios");
    const search = page.getByRole("searchbox", {
      name: "Nome, e-mail ou matrícula funcional",
    });
    await search.fill(fixture.rows[0][1]);
    await search.press("Enter");
    await page.getByText(fixture.rows[0][1], { exact: true }).waitFor();
    assert.deepEqual(pageErrors, []);
    await context.close();
    console.log(
      `Importação real HTTP/PostgreSQL e responsividade ${width}: aprovada nos testes automatizados.`,
    );
  }
  // Student photo dialogs use explicitly mocked API responses, never production photos.
  for (const width of part === "import" ? [] : [320, 390, 768, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 940 },
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(20000);
    await context.addInitScript(
      (value) => localStorage.setItem("token", value),
      token,
    );
    await context.route("**/*", (route) =>
      [base, api].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort(),
    );
    let queue = ["A", "B", "C"].map((letter, i) => ({
      ra: String(i + 1),
      name: "Aluno Fictício " + letter,
      email: `aluno.ficticio.${i}@example.test`,
      photo: base + "/foto-ficticia.png",
    }));
    await context.route(base + "/foto-ficticia.png", (route) =>
      route.fulfill({ body: syntheticPhoto, contentType: "image/png" }),
    );
    let partial = false;
    const reviews = [];
    await context.route(api + "/secretaria/fotos-pendentes", (route) =>
      route.fulfill({ json: queue }),
    );
    await context.route(api + "/secretaria/aprovar-foto/*", async (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1);
      const body = route.request().postDataJSON();
      reviews.push({ id, ...body });
      if (partial && id === "2")
        return route.fulfill({
          status: 409,
          json: { code: "CONFLICT", message: "Foto já avaliada" },
        });
      queue = queue.filter((row) => row.ra !== id);
      await route.fulfill({ json: { ok: true } });
    });
    const page = await context.newPage();
    lastPage = page;
    await page.goto(base + "/fotos");
    await page
      .getByRole("textbox", {
        name: "Motivo da reprovação de Aluno Fictício A",
      })
      .waitFor();
    await page
      .getByRole("button", { name: "Aprovar", exact: true })
      .first()
      .click();
    await page
      .getByRole("heading", { name: "Foto aprovada com sucesso!", exact: true })
      .waitFor();
    await shot(page, `foto-aprovada-${width}`);
    await page.getByRole("button", { name: "OK", exact: true }).click();
    await page
      .getByRole("textbox", {
        name: "Motivo da reprovação de Aluno Fictício B",
      })
      .fill("Motivo fictício preservado");
    partial = true;
    await page
      .getByRole("button", { name: "Selecionar todos", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Reprovar selecionados (2)" })
      .click();
    await page
      .getByRole("heading", { name: "Avaliação concluída parcialmente" })
      .waitFor();
    await shot(page, `fotos-parcial-${width}`);
    await page.getByRole("button", { name: "OK", exact: true }).click();
    assert.equal(
      await page
        .getByRole("textbox", {
          name: "Motivo da reprovação de Aluno Fictício B",
        })
        .inputValue(),
      "Motivo fictício preservado",
    );
    assert(
      await page
        .getByRole("checkbox", { name: "Selecionar foto de Aluno Fictício B" })
        .isChecked(),
    );
    partial = false;
    await page
      .getByRole("button", { name: "Reprovar selecionados (1)" })
      .click();
    await page
      .getByRole("heading", { name: "Fotos reprovadas com sucesso!" })
      .waitFor();
    assert(
      reviews.some(
        (row) =>
          row.id === "2" &&
          row.rejectionReason === "Motivo fictício preservado",
      ),
    );
    await shot(page, `fotos-reprovadas-${width}`);
    await page.getByRole("button", { name: "OK", exact: true }).click();
    assert(await page.getByText("Nenhuma solicitação pendente.").isVisible());
    await context.close();
    console.log(
      `Modais de alunos com API simulada ${width}: aprovados nos testes automatizados.`,
    );
  }
} catch (error) {
  if (lastPage && !lastPage.isClosed())
    await shot(lastPage, "falha-diagnostico");
  throw error;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
