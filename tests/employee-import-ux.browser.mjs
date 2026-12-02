import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { randomUUID, randomBytes } from "node:crypto";
import { preview } from "vite";
const portal = resolve(
  process.env.EMPLOYEE_PORTAL_DIR ||
    "../carteirinha-digital-front-end-funcionarios",
);
const backend = resolve(
  process.env.EMPLOYEE_BACKEND_DIR || "../cd-import-back",
);
const { chromium } = createRequire(join(portal, "package.json"))("playwright");
const XLSX = createRequire(join(backend, "package.json"))("xlsx");
const base = "http://localhost:4296",
  api = "http://localhost:3099";
const output = resolve(
  process.env.IMPORT_UX_EVIDENCE_DIR || "docs/evidencias/importacao-ux",
);
await mkdir(output, { recursive: true });
const record = [
  [
    "41001",
    "Pessoa Fictícia Indeterminada",
    "INDETERMINADO",
    "Professor de Ensino Superior",
    45139,
    "",
    "pessoa.indeterminada@cps.sp.gov.br",
  ],
  [
    "41002",
    "Pessoa Fictícia Determinada",
    "DETERMINADO",
    "Professor de Ensino Superior",
    45139,
    46600,
    "pessoa.determinada@cps.sp.gov.br",
  ],
  [
    "41003",
    "Pessoa Fictícia Pendente",
    "DETERMINADO",
    "Assistente Administrativo",
    45139,
    "pendente prorrogação",
    "pessoa.pendente@cps.sp.gov.br",
  ],
  [
    "41004",
    "Pessoa Fictícia Existente",
    "INDETERMINADO",
    "Professor de Ensino Superior",
    45139,
    "",
    "pessoa.existente@cps.sp.gov.br",
  ],
  [
    "12",
    "Pessoa Fictícia Inválida",
    "INDETERMINADO",
    "Docente",
    45139,
    "",
    "pessoa.invalida@cps.sp.gov.br",
  ],
  [
    "41006",
    "Pessoa Fictícia com Conflito",
    "INDETERMINADO",
    "Docente",
    45139,
    "",
    "pessoa.conflito@cps.sp.gov.br",
  ],
];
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
    ...record,
  ]),
  "Dados Carteirinha Digital",
);
const file = {
  name: "funcionarios-ficticios.xlsx",
  mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  buffer: XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
};
const enc = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = [
  enc({ alg: "HS256" }),
  enc({ sub: 1, role: "secretary", exp: Math.floor(Date.now() / 1000) + 3600 }),
  randomBytes(32).toString("base64url"),
].join(".");
const deferred = () => {
  let resolve;
  return {
    promise: new Promise((done) => {
      resolve = done;
    }),
    release: () => resolve(),
  };
};
const server = await preview({ preview: { port: 4296, strictPort: true } });
let browser, lastPage;
try {
  browser = await chromium.launch();
  for (const width of [320, 390, 768, 1440]) {
    const batchId = randomUUID(),
      groups = record.map(() => randomUUID());
    const rows = record.map((r, i) => ({
      id: randomUUID(),
      rowNumber: i + 2,
      groupId: groups[i],
      decision:
        i < 3
          ? "READY_CREATE"
          : i === 3
            ? "EXISTS"
            : i === 4
              ? "INVALID"
              : "AMBIGUOUS",
      state: i < 3 ? "PENDING" : "FAILED",
      errorCode:
        i === 3
          ? "EMAIL_ALREADY_EXISTS"
          : i === 4
            ? "INVALID_OFFICIAL_ROW"
            : i === 5
              ? "IDENTITY_CONFLICT"
              : null,
      errorMessage:
        i === 3
          ? "Funcionário já cadastrado. O cadastro existente será preservado."
          : i === 4
            ? "Matrícula funcional inválida. Informe cinco dígitos."
            : i === 5
              ? "Matrícula e e-mail correspondem a cadastros diferentes. Confira os dados."
              : null,
      input: {
        registrationNumber: r[0],
        name: r[1],
        contractType: r[2],
        assignmentTitle: r[3],
        admissionDate: "2023-08-01",
        email: r[6],
        validUntil: i === 1 ? "2027-08-01" : null,
        validityPending: i === 2,
      },
    }));
    const batch = {
      batchId,
      schemaVersion: "2.0-fatec",
      mode: "CREATE_ONLY",
      state: "ANALYZED",
      revision: 1,
      reviewDigest: "synthetic-review-" + randomUUID(),
      counts: {
        totalRows: 6,
        totalGroups: 6,
        readyCreate: 3,
        readyUpdate: 0,
        exists: 1,
        invalid: 1,
        ambiguous: 1,
        succeeded: 0,
        failed: 0,
        stale: 0,
        cancelled: 0,
      },
    };
    const context = await browser.newContext({
      viewport: { width, height: 940 },
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(20000);
    await context.addInitScript(
      (value) => localStorage.setItem("token", value),
      token,
    );
    let analyzeGate = deferred(),
      rowsGate = deferred(),
      fail = true,
      analyses = 0,
      confirmations = 0,
      terminal = false,
      created = false;
    const pageErrors = [];
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === base
        ? route.continue()
        : route.abort(),
    );
    await context.route(api + "/**", async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        p = url.pathname;
      const headers = {
        "access-control-allow-origin": base,
        "access-control-allow-headers":
          "authorization,content-type,cache-control",
        "access-control-allow-methods": "GET,POST,OPTIONS",
      };
      const reply = (json, status = 200) =>
        route.fulfill({ json, status, headers });
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      assert.equal(request.headers().authorization, "Bearer " + token);
      assert(
        request.method() === "GET" ||
          (request.method() === "POST" &&
            (p === "/funcionarios/importacoes/analisar" ||
              p.endsWith("/confirmar"))),
        "Somente as operações simuladas de análise e confirmação são permitidas.",
      );
      if (p === "/secretaria/fotos-pendentes") return reply([]);
      if (p === "/funcionarios/fotos/resumo") return reply({ pendingCount: 0 });
      if (p === "/support/admin/summary") return reply({ pending: 0 });
      if (p === "/funcionarios/importacoes/analisar") {
        assert.equal(request.method(), "POST");
        analyses++;
        const gate = analyzeGate;
        await gate.promise;
        return fail
          ? reply(
              {
                message:
                  "API de análise temporariamente indisponível. Tente novamente.",
              },
              503,
            )
          : reply(batch, 201);
      }
      if (p === "/funcionarios/importacoes/" + batchId + "/linhas") {
        assert.equal(request.method(), "GET");
        if (!url.searchParams.has("cursor"))
          return reply({
            items: rows.slice(0, 3),
            nextCursor: "remaining-rows",
          });
        await rowsGate.promise;
        return reply({ items: rows.slice(3), nextCursor: null });
      }
      if (p === "/funcionarios/importacoes/" + batchId + "/confirmar") {
        assert.equal(request.method(), "POST");
        confirmations++;
        const body = request.postDataJSON();
        assert.deepEqual(body.selectedGroupIds, groups.slice(0, 3));
        assert.equal(body.revision, batch.revision);
        assert.equal(body.reviewDigest, batch.reviewDigest);
        return reply({ ...batch, state: "RUNNING" }, 202);
      }
      if (p === "/funcionarios/importacoes/" + batchId) {
        assert.equal(request.method(), "GET");
        created = terminal;
        const partial = width === 768;
        return reply({
          ...batch,
          state: terminal ? (partial ? "PARTIAL" : "COMPLETED") : "RUNNING",
          progress: {
            total: 3,
            processed: terminal ? 3 : 1,
            succeeded: terminal ? (partial ? 2 : 3) : 1,
            failed: terminal && partial ? 1 : 0,
            cancelled: 0,
            percentage: terminal ? 100 : 33,
          },
        });
      }
      if (p === "/funcionarios/importacoes/" + batchId + "/relatorio")
        return route.fulfill({
          body: "linha,estado\n2,SUCCEEDED\n",
          contentType: "text/csv",
          headers: {
            ...headers,
            "content-disposition":
              "attachment; filename=relatorio-ficticio.csv",
          },
        });
      if (p === "/funcionarios")
        return reply({
          items: created
            ? rows
                .slice(0, 3)
                .map((r) => ({
                  id: r.id,
                  name: r.input.name,
                  displayName: r.input.name,
                  email: r.input.email,
                  registrationNumber: r.input.registrationNumber,
                  accountStatus: "ACTIVE",
                  assignmentTitles: [r.input.assignmentTitle],
                  photo: { approvedPhotoId: null },
                }))
            : [],
          nextCursor: null,
        });
      throw Error("Rota inesperada: " + request.method() + " " + p);
    });
    const page = await context.newPage();
    lastPage = page;
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const capture = async (name, fullPage = false) => {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "A página não deve ter rolagem horizontal.",
      );
      await page.screenshot({
        path: join(output, name + "-" + width + ".png"),
        fullPage,
        animations: "disabled",
      });
    };
    await page.goto(base + "/funcionarios/importar");
    const back = page.getByRole("link", {
      name: "Voltar para Funcionários",
      exact: true,
    });
    const title = page.getByRole("heading", {
      name: "Importar Funcionários",
      exact: true,
    });
    await title.waitFor();
    assert.equal(await back.count(), 1);
    assert((await back.boundingBox()).y < (await title.boundingBox()).y);
    const picker = page.getByLabel("Selecionar planilha de funcionários");
    await page.waitForFunction(
      () => !document.querySelector("input[type=file]")?.disabled,
    );
    assert(
      await page
        .getByRole("button", { name: "Analisar planilha", exact: true })
        .isDisabled(),
    );
    if (width === 1440) {
      await back.click();
      await page.waitForURL("**/funcionarios");
      await page.goto(base + "/funcionarios/importar");
      await page.waitForFunction(
        () => !document.querySelector("input[type=file]")?.disabled,
      );
    }
    await picker.setInputFiles(file);
    assert.equal(analyses, 0);
    assert.equal(confirmations, 0);
    await page
      .getByRole("button", { name: "Analisar planilha", exact: true })
      .waitFor();
    await capture("arquivo-selecionado");
    await page
      .getByRole("button", { name: "Analisar planilha", exact: true })
      .click();
    const analysis = page.getByRole("dialog", {
      name: "Analisando planilha",
      exact: true,
    });
    await analysis.waitFor();
    assert.equal(await analysis.getByRole("progressbar").count(), 0);
    await analysis
      .getByRole("status", { name: "Carregando", exact: true })
      .waitFor();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await page.mouse.click(1, 1);
    assert(await analysis.isVisible());
    assert.equal(analyses, 1);
    assert.equal(confirmations, 0);
    await capture("analisando-planilha");
    analyzeGate.release();
    await page
      .getByRole("alert")
      .filter({ hasText: "API de análise temporariamente indisponível." })
      .waitFor();
    assert.equal(await analysis.count(), 0);
    await page.waitForFunction(() =>
      document.activeElement?.textContent?.includes("Analisar planilha"),
    );
    await capture("erro-na-analise");
    fail = false;
    analyzeGate = deferred();
    await page
      .getByRole("button", { name: "Analisar planilha", exact: true })
      .click();
    await analysis.waitFor();
    const finalRows = page.waitForRequest(
      (request) =>
        new URL(request.url()).searchParams.get("cursor") === "remaining-rows",
    );
    analyzeGate.release();
    await finalRows;
    assert(await analysis.isVisible());
    rowsGate.release();
    const heading = page.getByRole("heading", {
      name: "Prévia da importação",
      exact: true,
    });
    await heading.waitFor();
    assert.equal(await analysis.count(), 0);
    await page.waitForFunction(
      () => document.activeElement?.textContent === "Prévia da importação",
    );
    for (const [label, value] of [
      ["Registros analisados", 6],
      ["Aptos para cadastro", 3],
      ["Já cadastrados", 1],
      ["Cadastros inválidos", 1],
      ["Conflitos a revisar", 1],
    ])
      assert.equal(
        await page
          .getByText(label, { exact: true })
          .locator("..")
          .locator("dd")
          .innerText(),
        String(value),
      );
    assert.equal(await page.getByRole("columnheader").count(), 9);
    await page
      .getByText("Matrícula funcional inválida. Informe cinco dígitos.", {
        exact: true,
      })
      .waitFor();
    await page
      .getByText(
        "Matrícula e e-mail correspondem a cadastros diferentes. Confira os dados.",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await page.getByText("Apto ao cadastro", { exact: true }).count(),
      3,
    );
    assert.equal(
      await page.getByText("INVALID_OFFICIAL_ROW", { exact: true }).count(),
      0,
    );
    await capture("previa-da-importacao", true);
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Baixar relatório", exact: true })
      .click();
    assert((await download).suggestedFilename().endsWith(".csv"));
    await page
      .getByRole("button", {
        name: "Importar 3 novos funcionários",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog", { name: "Confirmar importação", exact: true })
      .waitFor();
    await capture("confirmar-importacao");
    if (width === 1440) {
      await page.getByRole("button", { name: "Cancelar", exact: true }).click();
      assert.equal(confirmations, 0);
      await page
        .getByRole("button", {
          name: "Importar 3 novos funcionários",
          exact: true,
        })
        .click();
    }
    await page
      .getByRole("button", { name: "Confirmar importação", exact: true })
      .click();
    const progress = page.getByRole("dialog", {
      name: "Importando funcionários",
      exact: true,
    });
    await progress.waitFor();
    await progress.getByText("33%", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert(await progress.isVisible());
    assert.equal(confirmations, 1);
    await capture("progresso-preservado");
    terminal = true;
    const outcome =
      width === 768
        ? "Importação concluída com pendências"
        : "Funcionários importados com sucesso!";
    await page.getByRole("heading", { name: outcome, exact: true }).waitFor();
    assert.equal(await progress.count(), 0);
    await capture("resultado-preservado");
    await page.getByRole("button", { name: "OK", exact: true }).click();
    await page.waitForURL("**/funcionarios");
    await page.getByRole("link", { name: record[0][1], exact: true }).waitFor();
    assert.equal(analyses, 2);
    assert.equal(confirmations, 1);
    assert.deepEqual(pageErrors, []);
    await context.close();
    console.log(
      "PASS " +
        width +
        ": voltar, arquivo, modal de análise/erro/foco, prévia, relatório, confirmação e progresso/conclusão (API simulada).",
    );
  }
} catch (error) {
  if (lastPage && !lastPage.isClosed())
    await lastPage.screenshot({
      path: join(output, "diagnostico-falha.png"),
      fullPage: true,
    });
  throw error;
} finally {
  await browser?.close();
  await new Promise((done) => server.httpServer.close(done));
}
