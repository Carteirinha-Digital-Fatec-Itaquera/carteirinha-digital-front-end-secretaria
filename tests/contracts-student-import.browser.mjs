import assert from "node:assert/strict";
import { readFile, writeFile, unlink, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { preview } from "vite";
const fixtureFile = process.env.FIXTURE_STATE_FILE;
if (!fixtureFile)
  throw new Error(
    "FIXTURE_STATE_FILE points to the local disposable fixture server.",
  );
const fixture = JSON.parse(await readFile(fixtureFile, "utf8"));
if (fixture.api !== "http://localhost:3099")
  throw new Error("Only the local fixture API is allowed.");
const portal = resolve(
  process.env.EMPLOYEE_PORTAL_DIR ||
    "../carteirinha-digital-front-end-funcionarios",
);
const { chromium } = createRequire(join(portal, "package.json"))("playwright");
const output = resolve(
  process.env.CONTRACTS_EVIDENCE_DIR ||
    "docs/evidencias/contratos-importacao-alunos",
);
await mkdir(output, { recursive: true });
const base = "http://localhost:4297";
const server = await preview({ preview: { port: 4297, strictPort: true } });
let browser, lastPage;
const shot = (page, name, width) =>
  page.screenshot({
    path: join(output, name + "-" + width + ".png"),
    fullPage: name === "previa-alunos",
  });
try {
  browser = await chromium.launch();
  for (const width of [320, 390, 768, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 940 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    context.setDefaultTimeout(30000);
    await context.addInitScript((token) => {
      if (!localStorage.getItem("token")) localStorage.setItem("token", token);
    }, fixture.token);
    await context.route("**/*", (route) =>
      ["localhost", "127.0.0.1"].includes(
        new URL(route.request().url()).hostname,
      )
        ? route.continue()
        : route.abort(),
    );
    const page = await context.newPage();
    lastPage = page;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + "/funcionarios");
    await page
      .getByRole("button", { name: "Ver detalhes", exact: true })
      .waitFor();
    await page
      .getByRole("status", { name: "Total de funcionários" })
      .filter({ hasText: /funcionários/ })
      .waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await shot(page, "lista-contratos", width);
    for (const action of ["renovar", "encerrar", "multiplo"]) {
      const person = fixture.fixtures.find(
        (f) => f.width === width && f.action === action,
      );
      assert(person);
      const attention = await fetch(
        fixture.api + "/funcionarios/contratos/atencao",
        { headers: { Authorization: "Bearer " + fixture.token } },
      ).then((r) => {
        assert(r.ok);
        return r.json();
      });
      if (!attention.items.some((i) => i.employeeId === person.id)) {
        const profile = await fetch(
          fixture.api + "/funcionarios/" + person.id,
          { headers: { Authorization: "Bearer " + fixture.token } },
        ).then((r) => {
          assert(r.ok);
          return r.json();
        });
        if (action === "encerrar")
          assert.equal(profile.accountStatus, "ARCHIVED");
        else if (action === "multiplo") {
          assert.equal(profile.accountStatus, "ACTIVE");
          assert(
            profile.assignments.some((a) => a.effectiveStatus === "ENDED"),
          );
        } else
          assert(
            profile.assignments.some(
              (a) =>
                a.title === "Docente" && a.validUntil > attention.checkedOn,
            ),
          );
        console.log(
          "Retomado: decisão de " +
            person.name +
            " já confirmada na execução anterior.",
        );
        continue;
      }

      await page
        .getByRole("button", { name: "Ver detalhes", exact: true })
        .click();
      const details = page.getByRole("dialog", {
        name: "Contratos que precisam de atenção",
      });
      await details.waitFor();
      const article = details.locator("article").filter({
        has: page.getByRole("heading", { name: person.name, exact: true }),
      });
      await article.scrollIntoViewIfNeeded();
      if (action === "renovar") await shot(page, "detalhes-vencimentos", width);
      await article
        .getByRole("button", {
          name: action === "renovar" ? "Renovar contrato" : "Não renovar",
          exact: true,
        })
        .click();
      const confirm = page.getByRole("dialog", {
        name:
          action === "renovar" ? "Renovar contrato?" : "Não renovar contrato?",
      });
      await confirm.waitFor();
      await confirm
        .getByLabel("Motivo da decisão")
        .fill("Decisão fictícia autorizada para teste isolado.");
      assert(
        await confirm.evaluate((el) => el.contains(document.activeElement)),
      );
      if (action === "renovar") await shot(page, "confirmar-renovacao", width);
      if (action === "encerrar")
        await shot(page, "confirmar-nao-renovacao", width);
      await confirm
        .getByRole("button", {
          name:
            action === "renovar"
              ? "Confirmar renovação"
              : "Confirmar não renovação",
          exact: true,
        })
        .click();
      const success = page.getByRole("dialog", {
        name:
          action === "renovar"
            ? "Contrato renovado com sucesso!"
            : "Contrato não renovado",
      });
      await success.waitFor();
      if (action === "encerrar")
        assert.match(await success.innerText(), /foi arquivado/);
      if (action === "multiplo")
        assert.match(
          await success.innerText(),
          /demais vínculos foram preservados/,
        );
      if (action === "renovar") await shot(page, "renovacao-concluida", width);
      await success.getByRole("button", { name: "OK", exact: true }).click();
    }
    await page.goto(base + "/upload-alunos");
    const fileInput = page.getByLabel("Selecionar planilha de alunos");
    await fileInput.waitFor({ state: "attached" });
    await page.waitForFunction(
      () => !document.querySelector("input[type=file]").disabled,
    );
    const ra = "00" + width + Date.now();
    const csv = [
      "RA,Aluno,Curso,Turno,Situação,Ciclo,E-mail",
      [
        ra,
        "Aluno Fictício Árvore Composto",
        "DSM",
        "Noturno",
        "Ativo",
        "2026-1",
        ra + "@example.test",
      ].join(","),
      [
        fixture.existingRa,
        "Aluno Fictício Existente",
        "DSM",
        "Noturno",
        "Ativo",
        "2026-1",
        fixture.existingRa + "@example.test",
      ].join(","),
      [
        "BAD" + width,
        "Aluno Fictício Inválido",
        "DSM",
        "Noturno",
        "Ativo",
        "2026-1",
        "email-invalido",
      ].join(","),
      [
        "DUP" + width,
        "Aluno Fictício Duplicado A",
        "DSM",
        "Noturno",
        "Ativo",
        "2026-1",
        "dupA" + width + "@example.test",
      ].join(","),
      [
        "DUP" + width,
        "Aluno Fictício Duplicado B",
        "DSM",
        "Noturno",
        "Ativo",
        "2026-1",
        "dupB" + width + "@example.test",
      ].join(","),
    ].join("\n");
    let confirmations = 0;
    page.on("request", (r) => {
      if (
        r.method() === "POST" &&
        r.url().includes("/importacoes-alunos/") &&
        r.url().endsWith("/confirmar")
      )
        confirmations++;
    });
    await fileInput.setInputFiles({
      name: "alunos-ficticios.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    assert.equal(confirmations, 0);
    let release;
    const gate = new Promise((done) => {
      release = done;
    });
    await page.route(
      fixture.api + "/secretaria/importacoes-alunos/analisar",
      async (route) => {
        const response = await route.fetch();
        await gate;
        await route.fulfill({ response });
      },
    );
    await page
      .getByRole("button", { name: "Analisar planilha", exact: true })
      .click();
    const analysis = page.getByRole("dialog", { name: "Analisando planilha" });
    await analysis.waitFor();
    assert.equal(await analysis.getByRole("progressbar").count(), 0);
    await page.keyboard.press("Escape");
    assert(await analysis.isVisible());
    await shot(page, "analise-alunos", width);
    release();
    await page.getByRole("heading", { name: "Prévia da importação" }).waitFor();
    assert.equal(confirmations, 0);
    assert.equal(await page.getByRole("row").count(), 6);
    assert(
      await page.getByText("E-mail inválido.", { exact: true }).isVisible(),
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await shot(page, "previa-alunos", width);
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Baixar relatório", exact: true })
      .click();
    assert((await download).suggestedFilename().endsWith(".csv"));
    await page
      .getByRole("button", { name: "Importar 1 novo aluno", exact: true })
      .click();
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
    assert.equal(confirmations, 0);
    await writeFile(fixtureFile + ".pause", "pause local fixture worker");
    await page
      .getByRole("button", { name: "Importar 1 novo aluno", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "Confirmar importação de alunos?" })
      .waitFor();
    await shot(page, "confirmar-alunos", width);
    await page
      .getByRole("button", { name: "Confirmar importação", exact: true })
      .click();
    const progress = page.getByRole("dialog", { name: "Importando alunos" });
    await progress.waitFor();
    await page.keyboard.press("Escape");
    assert(await progress.isVisible());
    await shot(page, "progresso-alunos", width);
    assert.equal(confirmations, 1);
    if (width === 390) {
      await page.reload();
      await page.getByRole("dialog", { name: "Importando alunos" }).waitFor();
      assert.equal(confirmations, 1);
    }
    await unlink(fixtureFile + ".pause");
    await page
      .getByRole("dialog", { name: "Alunos importados com sucesso!" })
      .waitFor();
    await shot(page, "resultado-alunos", width);
    assert.equal(confirmations, 1);
    assert.deepEqual(errors, []);
    console.log(
      "PASS " +
        width +
        ": contratos/renovação/encerramento/múltiplos vínculos + análise/prévia/confirmação/progresso/resultado/relatório de alunos (API e PostgreSQL locais reais).",
    );
    await context.close();
  }
  const anonymous = await browser.newPage();
  await anonymous.goto(base + "/upload-alunos");
  await anonymous.waitForURL("**/login");
  await anonymous.close();
} catch (e) {
  if (lastPage)
    await lastPage
      .screenshot({
        path: join(output, "diagnostico-falha.png"),
        fullPage: true,
      })
      .catch(() => {});
  throw e;
} finally {
  await unlink(fixtureFile + ".pause").catch(() => {});
  await browser?.close();
  await new Promise((done) => server.httpServer.close(done));
}
