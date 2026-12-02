import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import { preview } from "vite";
const portal = resolve(
  process.env.EMPLOYEE_PORTAL_DIR ||
    "../carteirinha-digital-front-end-funcionarios",
);
const { chromium } = createRequire(join(portal, "package.json"))("playwright");
const picture = await readFile(join(portal, "public/perfil_default.png"));
const base = "http://localhost:4295",
  api = "http://localhost:3099";
const output = resolve(
  process.env.LIST_EVIDENCE_DIR || "docs/evidencias/listagem-funcionarios",
);
await mkdir(output, { recursive: true });
const enc = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function token(exp = Math.floor(Date.now() / 1000) + 3600) {
  return [
    enc({ alg: "HS256" }),
    enc({ sub: 1, role: "secretary", exp }),
    randomBytes(32).toString("base64url"),
  ].join(".");
}
const people = Array.from({ length: 127 }, (_, i) => ({
  id: randomUUID(),
  name: "Pessoa Fictícia " + i,
  displayName: "Pessoa Fictícia " + i,
  email: "pessoa." + i + "@example.test",
  registrationNumber: String(30000 + i),
  accountStatus: i >= 125 ? "ARCHIVED" : i === 2 ? "BLOCKED" : "ACTIVE",
  assignmentTitles: ["Docente"],
  photo: {
    approvedPhotoId: i < 2 ? randomUUID() : null,
    pendingPhotoId: i === 125 ? randomUUID() : null,
    reviewStatus: i < 2 ? "APPROVED" : i === 125 ? "PENDING" : null,
  },
}));
const server = await preview({ preview: { port: 4295, strictPort: true } });
let browser, lastPage;
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
try {
  browser = await chromium.launch();
  const widths = process.env.LIST_TEST_WIDTHS
    ? process.env.LIST_TEST_WIDTHS.split(",").map(Number)
    : [320, 390, 768, 1440];
  if (
    !widths.length ||
    widths.some((width) => ![320, 390, 768, 1440].includes(width))
  )
    throw new Error("Larguras de teste inválidas.");
  for (const width of widths) {
    const context = await browser.newContext({
      viewport: { width, height: 940 },
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(20000);
    context.setDefaultNavigationTimeout(60000);
    const access = token();
    await context.addInitScript(
      (value) => localStorage.setItem("token", value),
      access,
    );
    const calls = [],
      photos = [];
    const held = deferred(),
      slow = deferred();
    const state = {
      holdLast: true,
      failPage: false,
      revoked: false,
      slowStarted: false,
    };
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === base
        ? route.continue()
        : route.abort(),
    );
    await context.route(api + "/**", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      const headers = {
        "access-control-allow-origin": base,
        "access-control-allow-headers":
          "authorization,content-type,cache-control",
        "access-control-allow-methods": "GET,OPTIONS",
      };
      const reply = (json, status = 200) =>
        route.fulfill({ json, status, headers });
      if (req.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      assert.equal(
        req.method(),
        "GET",
        "Nenhuma escrita é permitida nesta validação.",
      );
      assert.equal(req.headers().authorization, "Bearer " + access);
      if (state.revoked)
        return reply(
          { code: "SESSION_REVOKED", message: "Sessão expirada." },
          401,
        );
      if (path === "/secretaria/fotos-pendentes") return reply([]);
      if (path === "/funcionarios/fotos/resumo")
        return reply({ pendingCount: 0 });
      if (path === "/support/admin/summary") return reply({ pending: 0 });
      if (path === "/funcionarios") {
        const q = url.searchParams.get("q") || "",
          cursor = url.searchParams.get("cursor"),
          archived = url.searchParams.get("includeArchived") === "true";
        assert.equal(url.searchParams.get("limit"), "25");
        calls.push({ q, cursor, archived });
        if (q === "lenta") {
          state.slowStarted = true;
          await slow.promise;
          try {
            await reply({
              items: [
                {
                  ...people[0],
                  displayName: "Resposta antiga que deve ser ignorada",
                },
              ],
              nextCursor: null,
            });
          } catch (error) {
            if (!req.failure()) throw error;
          }
          return;
        }
        let matches = people.filter(
          (p) =>
            (archived || p.accountStatus !== "ARCHIVED") &&
            [p.name, p.email, p.registrationNumber].some((value) =>
              value
                .toLocaleLowerCase("pt-BR")
                .includes(q.toLocaleLowerCase("pt-BR")),
            ),
        );
        if (!q)
          matches = [
            ...matches.slice(0, 25),
            matches[24],
            ...matches.slice(25),
          ];
        const start = cursor ? Number(cursor.split(":")[1]) : 0;
        if (state.failPage && cursor)
          return reply({ message: "Falha fictícia na segunda página." }, 503);
        if (state.holdLast && !q && !archived && start === 125)
          await held.promise;
        return reply({
          items: matches.slice(start, start + 25),
          nextCursor:
            start + 25 < matches.length ? "cursor:" + (start + 25) : null,
          total: matches.length,
        });
      }
      const person = people.find((p) => path === "/funcionarios/" + p.id);
      if (person)
        return reply({
          ...person,
          socialName: null,
          rg: null,
          admissionDate: "2023-08-01",
          version: 1,
          assignments: [],
        });
      if (people.some((p) => path === "/funcionarios/" + p.id + "/acesso"))
        return reply({
          passwordDefined: true,
          firstAccessMethod: "REGISTRATION",
          lastLoginAt: null,
          lastAccessRequestAt: null,
          lastDeliveryState: null,
        });
      const photo = people.find(
        (p) =>
          p.photo.approvedPhotoId &&
          path ===
            "/funcionarios/" +
              p.id +
              "/fotos/" +
              p.photo.approvedPhotoId +
              "/conteudo",
      );
      if (photo) {
        photos.push(photo.id);
        return photo === people[1]
          ? reply({ message: "Foto fictícia indisponível." }, 503)
          : route.fulfill({ body: picture, contentType: "image/png", headers });
      }
      throw new Error("Endpoint inesperado " + path);
    });
    const page = await context.newPage();
    lastPage = page;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const total = page.getByRole("status", { name: "Total de funcionários" });
    const search = page.getByRole("searchbox", {
      name: "Nome, e-mail ou matrícula funcional",
    });
    const count = async (n) => {
      await total
        .filter({ hasText: "Total: " + n + " funcionários" })
        .waitFor();
      assert.equal(await page.locator("tbody tr").count(), n || 1);
    };
    const shot = async (name) => {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "Sem transbordamento horizontal da página.",
      );
      await page.screenshot({
        path: join(output, name + "-" + width + ".png"),
        animations: "disabled",
      });
    };
    await page.goto(base + "/funcionarios");
    await page
      .getByText("124 funcionários carregados. Buscando os demais…", {
        exact: true,
      })
      .waitFor();
    assert.match(await total.innerText(), /carregando/);
    assert.equal(await page.locator("tbody tr").count(), 124);
    await shot("carregamento-progressivo");
    state.holdLast = false;
    held.resolve();
    await count(125);
    assert.equal(calls.length, 6);
    assert.equal(
      new Set(calls.map((c) => c.cursor)).size,
      6,
      "Uma requisição por cursor.",
    );
    assert.equal(
      await page
        .getByRole("button", {
          name: /Próxima página|Primeira página|Pesquisar/,
        })
        .count(),
      0,
    );
    await page
      .getByAltText("Foto aprovada de Pessoa Fictícia 0", { exact: true })
      .waitFor();
    assert(
      await page
        .getByAltText("Foto aprovada de Pessoa Fictícia 0", { exact: true })
        .evaluate((img) => img.naturalWidth > 0),
    );
    await page
      .getByRole("img", {
        name: "Foto indisponível de Pessoa Fictícia 1",
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("img", {
        name: "Sem foto aprovada de Pessoa Fictícia 124",
        exact: true,
      })
      .waitFor();
    assert.equal(
      photos.filter((id) => id === people[0].id).length,
      1,
      "Acrescentar páginas não baixa a mesma foto novamente.",
    );
    await shot("listagem-completa");
    await page
      .getByRole("link", { name: "Pessoa Fictícia 124", exact: true })
      .scrollIntoViewIfNeeded();
    await shot("ultimo-registro");
    await search.fill("FICTÍCIA 124");
    await count(1);
    await page
      .getByRole("link", { name: "Pessoa Fictícia 124", exact: true })
      .waitFor();
    await shot("pesquisa-automatica");
    for (const [query, index] of [
      ["pessoa.100@example.test", 100],
      ["30050", 50],
    ]) {
      await search.fill(query);
      await page
        .getByRole("link", { name: "Pessoa Fictícia " + index, exact: true })
        .waitFor();
      await count(1);
      assert.equal(calls.at(-1).q, query);
    }
    await search.fill("");
    await count(125);
    const beforeFast = calls.length;
    await search.pressSequentially("30080", { delay: 20 });
    await page
      .getByRole("link", { name: "Pessoa Fictícia 80", exact: true })
      .waitFor();
    await count(1);
    assert.deepEqual(
      calls.slice(beforeFast).map((c) => c.q),
      ["30080"],
      "Digitação rápida é agrupada pelo debounce.",
    );
    await search.fill("");
    await count(125);
    await page.getByLabel("Mostrar arquivados").check();
    await count(127);
    await search.fill("30125");
    await page
      .getByRole("link", { name: "Pessoa Fictícia 125", exact: true })
      .waitFor();
    await count(1);
    assert(await page.getByLabel("Mostrar arquivados").isChecked());
    assert.equal(calls.at(-1).archived, true);
    await shot("pesquisa-arquivados");
    await page.getByLabel("Mostrar arquivados").uncheck();
    await count(0);
    assert.equal(calls.at(-1).q, "30125");
    assert.equal(calls.at(-1).archived, false);
    await page.getByLabel("Mostrar arquivados").check();
    await count(1);
    await search.fill("nao-existe");
    await count(0);
    await page
      .getByText("Nenhum funcionário encontrado para esta pesquisa.", {
        exact: true,
      })
      .waitFor();
    await search.fill("");
    await count(127);
    if (width === 1440) {
      state.failPage = true;
      await search.fill("Pessoa");
      await page.getByRole("alert").waitFor();
      assert.match(await total.innerText(), /indisponível/);
      assert.equal(await page.locator("tbody tr").count(), 25);
      await shot("falha-intermediaria");
      state.failPage = false;
      await page
        .getByRole("button", { name: "Tentar novamente", exact: true })
        .click();
      await count(127);
      const slowRequest = page.waitForRequest(
        (req) => new URL(req.url()).searchParams.get("q") === "lenta",
      );
      await search.fill("lenta");
      await slowRequest;
      await search.fill("30002");
      await page
        .getByRole("link", { name: "Pessoa Fictícia 2", exact: true })
        .waitFor();
      await count(1);
      slow.resolve();
      await page.waitForLoadState("networkidle");
      assert.equal(
        await page
          .getByText("Resposta antiga que deve ser ignorada", { exact: true })
          .count(),
        0,
      );
      await search.fill("30000");
      await page
        .getByRole("link", { name: "Pessoa Fictícia 0", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Cadastro de funcionário", exact: true })
        .waitFor();
      const enlarge = page.getByRole("button", {
        name: "Ampliar foto aprovada de Pessoa Fictícia 0",
        exact: true,
      });
      await enlarge.click();
      await page
        .getByRole("dialog", {
          name: "Foto aprovada de Pessoa Fictícia 0",
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("button", { name: "Fechar foto", exact: true })
        .click();
      await page.goto(base + "/funcionarios");
      await page
        .getByRole("link", { name: "Registrar funcionário", exact: true })
        .click();
      await page.waitForURL("**/funcionarios/novo");
      await page.goto(base + "/funcionarios");
      await page
        .getByRole("link", { name: "Importar Funcionários", exact: true })
        .click();
      await page.waitForURL("**/funcionarios/importar");
      await page.waitForFunction(() => {
        const input = document.querySelector("input[type=file]");
        return input && !input.disabled;
      });
      await page.goto(base + "/funcionarios");
      await count(125);
      state.revoked = true;
      await page.getByRole("searchbox").fill("sessao-revogada");
      await page.waitForFunction(() => !localStorage.getItem("token"));
      await page.waitForURL((url) => !url.pathname.startsWith("/funcionarios"));
      assert.equal(
        await page
          .getByAltText("Foto aprovada de Pessoa Fictícia 0", { exact: true })
          .count(),
        0,
      );
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      "PASS " +
        width +
        ": 125/127 funcionários, cursores, deduplicação, total, pesquisa automática, arquivados e fotos privadas (API simulada).",
    );
  }
  const expired = await browser.newContext({ serviceWorkers: "block" });
  let privateCalls = 0;
  await expired.addInitScript(
    (value) => localStorage.setItem("token", value),
    token(1),
  );
  await expired.route("**/*", (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin === base) return route.continue();
    if (origin === api) privateCalls++;
    return route.abort();
  });
  const page = await expired.newPage();
  await page.goto(base + "/funcionarios");
  await page.waitForFunction(() => !localStorage.getItem("token"));
  await page.waitForURL((url) => !url.pathname.startsWith("/funcionarios"));
  assert.equal(privateCalls, 0);
  await expired.close();
  console.log(
    "PASS sessão expirada: rota protegida e ausência de consultas privadas.",
  );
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
