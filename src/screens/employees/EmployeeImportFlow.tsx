import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CloudArrowUpIcon } from "@phosphor-icons/react";
import EmployeesLayout from "./EmployeesLayout";
import Modal from "../../components/modal/Modal";
import MessageModal from "../../components/messageModal/MessageModal";
import { checkSession, onSessionClear } from "../../api/auth/session";
import { ApiRequestError } from "../../api/config/apiRequest";
import {
  analyzeEmployees,
  confirmImport,
  downloadImportReport,
  getImportBatch,
  getImportRows,
  type ImportBatch,
  type ImportRow,
} from "../../api/employee/employeeImport";
import upload from "../student/upload/style.module.css";
import styles from "./employeeImport.module.css";

const terminal = (batch: ImportBatch | null) =>
  Boolean(batch && !["ANALYZED", "RUNNING"].includes(batch.state));
const date = (value?: string | null) =>
  value ? value.split("-").reverse().join("/") : "—";
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Não foi possível consultar a importação.";
const prefix = "employee-import.batch.";
export default function EmployeeImport() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [error, setError] = useState("");
  const [resultDismissed, setResultDismissed] = useState(false);
  const [resuming, setResuming] = useState(true);
  const gate = useRef(false),
    mounted = useRef(true),
    requestId = useRef(""),
    storageKey = useRef("");
  const controller = useRef(new AbortController());
  const input = useRef<HTMLInputElement>(null);
  const remember = (id: string) => {
    try {
      if (storageKey.current)
        sessionStorage.setItem(
          storageKey.current,
          JSON.stringify({ batchId: id, requestId: requestId.current }),
        );
    } catch {
      /* storage unavailable */
    }
  };
  useEffect(() => {
    mounted.current = true;
    controller.current = new AbortController();
    const signal = controller.current.signal;
    const unsubscribe = onSessionClear(() => {
      controller.current.abort();
      try {
        for (const key of Object.keys(sessionStorage))
          if (key.startsWith(prefix)) sessionStorage.removeItem(key);
      } catch {
        /* unavailable */
      }
      setBatch(null);
      setRows([]);
      setFile(null);
      setError("");
    });
    void (async () => {
      try {
        const token = checkSession().token;
        if (!token) return;
        const digest = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(token),
        );
        if (signal.aborted) return;
        storageKey.current =
          prefix +
          Array.from(new Uint8Array(digest), (b) =>
            b.toString(16).padStart(2, "0"),
          ).join("");
        const stored = sessionStorage.getItem(storageKey.current);
        if (!stored) return;
        const saved = JSON.parse(stored) as {
          batchId: string;
          requestId?: string;
        };
        if (!/^[\da-f-]{36}$/i.test(saved.batchId)) return;
        requestId.current = saved.requestId ?? "";
        const current = await getImportBatch(saved.batchId, signal);
        const preview = await getImportRows(saved.batchId, signal);
        if (!signal.aborted) {
          setBatch(current);
          setRows(preview);
        }
      } catch (cause) {
        if (!signal.aborted)
          setError(
            "Não foi possível recuperar o acompanhamento. " + message(cause),
          );
      } finally {
        if (!signal.aborted) setResuming(false);
      }
    })();
    return () => {
      mounted.current = false;
      controller.current.abort();
      unsubscribe();
    };
  }, []);
  const tracking = batch?.state === "RUNNING" || uncertain || confirming;
  const batchId = batch?.batchId,
    batchState = batch?.state;
  useEffect(() => {
    if (!batchId || !tracking || confirming) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let delay = 2000;
      try {
        const value = await getImportBatch(batchId, abort.signal);
        if (abort.signal.aborted) return;
        setBatch(value);
        setError("");
        setUncertain(false);
        if (terminal(value) || value.state === "ANALYZED") return;
      } catch (cause) {
        if (abort.signal.aborted) return;
        setError(
          "Conexão interrompida. O estado do lote é desconhecido; o processamento pode continuar no servidor. " +
            message(cause),
        );
        delay = 8000;
      }
      timer = setTimeout(() => void poll(), delay);
    };
    timer = setTimeout(() => void poll(), 500);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [batchId, batchState, tracking, confirming]);
  const chooseFile = (next: File | undefined) => {
    if (busy || tracking || resuming || !next) return;
    if (
      !/\.(xlsx|csv)$/i.test(next.name) ||
      next.size > 2 * 1024 * 1024 ||
      next.size === 0
    ) {
      setError("Selecione um arquivo .xlsx ou .csv não vazio, de até 2 MB.");
      return;
    }
    setFile(next);
    setBatch(null);
    setRows([]);
    setError("");
    setResultDismissed(false);
    requestId.current = "";
    try {
      if (storageKey.current) sessionStorage.removeItem(storageKey.current);
    } catch {
      /* unavailable */
    }
  };
  const analyze = async () => {
    if (!file || gate.current) return;
    gate.current = true;
    setBusy(true);
    setError("");
    try {
      const value = await analyzeEmployees(file, controller.current.signal);
      remember(value.batchId);
      const preview = await getImportRows(
        value.batchId,
        controller.current.signal,
      );
      if (mounted.current) {
        setBatch(value);
        setRows(preview);
      }
    } catch (cause) {
      if (mounted.current) setError(message(cause));
    } finally {
      gate.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const eligible = [
    ...new Set(
      rows
        .filter((row) => row.decision === "READY_CREATE")
        .map((row) => row.groupId),
    ),
  ];
  const confirm = async () => {
    if (
      !batch ||
      !eligible.length ||
      gate.current ||
      batch.state !== "ANALYZED"
    )
      return;
    gate.current = true;
    setConfirming(true);
    setConfirmVisible(false);
    setError("");
    requestId.current ||= crypto.randomUUID();
    remember(batch.batchId);
    try {
      const value = await confirmImport(
        batch,
        eligible,
        requestId.current,
        controller.current.signal,
      );
      const current = terminal(value)
        ? await getImportBatch(value.batchId, controller.current.signal)
        : value;
      if (mounted.current) setBatch(current);
    } catch (cause) {
      if (mounted.current) {
        const rejected =
          cause instanceof ApiRequestError &&
          cause.status >= 400 &&
          cause.status < 500;
        setUncertain(!rejected);
        setError(
          rejected
            ? message(cause)
            : "Não foi possível confirmar a resposta. Consultando o lote antes de qualquer nova tentativa. " +
                message(cause),
        );
      }
    } finally {
      gate.current = false;
      if (mounted.current) setConfirming(false);
    }
  };
  const report = () => {
    if (batch)
      void downloadImportReport(batch.batchId).catch((cause) =>
        setError(message(cause)),
      );
  };
  const progress = batch?.progress;
  const fullSuccess =
    batch?.state === "COMPLETED" &&
    Boolean(progress?.succeeded) &&
    progress?.succeeded === progress?.total &&
    !progress?.failed;
  const finishTitle = fullSuccess
    ? "Funcionários importados com sucesso!"
    : batch?.state === "CANCELLED"
      ? "Importação cancelada"
      : batch?.state === "EXPIRED"
        ? "Análise expirada"
        : progress?.succeeded
          ? "Importação concluída com pendências"
          : "Nenhum funcionário foi cadastrado";
  const finish = () => {
    setResultDismissed(true);
    try {
      if (storageKey.current) sessionStorage.removeItem(storageKey.current);
    } catch {
      /* unavailable */
    }
    if ((progress?.succeeded ?? 0) > 0) navigate("/funcionarios");
  };
  return (
    <EmployeesLayout title="Importar Funcionários" list>
      <p className={styles.description}>
        Selecione a planilha oficial ou o modelo anterior. A análise não
        cadastra funcionários e os cadastros existentes serão preservados.
      </p>
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      {resuming && <p role="status">Recuperando acompanhamento…</p>}
      <section className={upload.card} aria-label="Importação de funcionários">
        <div className={upload.caixaUpload}>
          <div
            className={upload.inputArquivoArea}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              chooseFile(event.dataTransfer.files[0]);
            }}
          >
            <input
              ref={input}
              className={upload.fileInput}
              type="file"
              accept=".xlsx,.csv"
              aria-label="Selecionar planilha de funcionários"
              disabled={busy || tracking || resuming}
              onChange={(event) => chooseFile(event.target.files?.[0])}
            />
            <div className={upload.textoUpload}>
              <CloudArrowUpIcon size={100} color="#005C6D" aria-hidden="true" />
              <h2>{file?.name ?? "Selecione ou arraste a planilha"}</h2>
              <p>XLSX ou CSV · até 2 MB · até 1.000 linhas</p>
            </div>
          </div>
          <div className={upload.containerBotao}>
            <Link className={styles.back} to="/funcionarios">
              Voltar para Funcionários
            </Link>
            <button
              className={upload.btnEnviar}
              disabled={busy || tracking || resuming}
              onClick={() => input.current?.click()}
            >
              Selecionar planilha
            </button>
            <button
              className={upload.btnEnviar}
              disabled={!file || busy || tracking || resuming}
              onClick={() => void analyze()}
            >
              {busy ? "Analisando…" : "Analisar planilha"}
            </button>
          </div>
        </div>
      </section>
      {batch && (
        <section className={styles.preview} aria-label="Prévia da importação">
          <h2>Prévia da importação</h2>
          <p>
            {batch.counts.totalRows} linhas · {batch.counts.totalGroups}{" "}
            funcionários/grupos · {batch.counts.readyCreate} aptos ·{" "}
            {batch.counts.exists} já existentes · {batch.counts.invalid}{" "}
            inválidos · {batch.counts.ambiguous} com conflitos
          </p>
          <p>
            Somente novos cadastros serão importados. Validade pendente é
            preservada e não libera a carteirinha.
          </p>
          <div className={styles.tableScroll}>
            <table>
              <thead>
                <tr>
                  <th>Linha</th>
                  <th>Matrícula / Nome</th>
                  <th>E-mail</th>
                  <th>Contrato / Emprego</th>
                  <th>Admissão</th>
                  <th>Validade</th>
                  <th>Análise</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.rowNumber}</td>
                    <td>
                      {row.input.registrationNumber}
                      <br />
                      {row.input.name ?? "—"}
                    </td>
                    <td>{row.input.email}</td>
                    <td>
                      {row.input.contractType ?? "Modelo anterior"}
                      <br />
                      {row.input.assignmentTitle}
                    </td>
                    <td>{date(row.input.admissionDate)}</td>
                    <td>
                      {row.input.validityPending
                        ? "Pendente prorrogação"
                        : row.input.validUntil
                          ? date(row.input.validUntil)
                          : row.input.contractType === "INDETERMINADO"
                            ? "Indeterminada"
                            : "Sem data informada"}
                    </td>
                    <td>
                      {row.errorMessage ??
                        (row.decision === "READY_CREATE"
                          ? "Apto ao cadastro"
                          : row.decision)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.actions}>
            <button
              disabled={
                !eligible.length ||
                batch.state !== "ANALYZED" ||
                tracking ||
                busy
              }
              onClick={() => setConfirmVisible(true)}
            >
              Importar {eligible.length} novos funcionários
            </button>
            <button onClick={report}>Baixar relatório</button>
          </div>
        </section>
      )}
      <MessageModal
        visible={confirmVisible}
        tone="info"
        title="Confirmar importação"
        message={`${eligible.length} novos funcionários serão cadastrados. Registros inválidos e existentes não serão importados.`}
        confirmText="Confirmar importação"
        cancelText="Cancelar"
        onCancel={() => setConfirmVisible(false)}
        onDismiss={() => setConfirmVisible(false)}
        onConfirm={() => void confirm()}
      />
      {tracking && (
        <Modal label="Importando funcionários">
          <div className={styles.processing}>
            <h2>Importando funcionários</h2>
            <p>
              Estamos cadastrando os funcionários da planilha. Por favor,
              mantenha esta janela aberta até a conclusão do acompanhamento. O
              processamento continua de forma controlada no servidor.
            </p>
            <p role="status">
              {error ||
                (confirming
                  ? "Confirmando importação…"
                  : "Processando cadastros…")}
            </p>
            <strong>{progress?.percentage ?? 0}%</strong>
            <progress
              aria-label="Progresso da importação"
              value={progress?.percentage ?? 0}
              max={100}
            />
            <p>
              {progress?.processed ?? 0} de {progress?.total ?? eligible.length}{" "}
              funcionários processados
            </p>
            <p>
              {progress?.succeeded ?? 0} cadastrados · {progress?.failed ?? 0}{" "}
              com falha
            </p>
          </div>
        </Modal>
      )}
      <MessageModal
        visible={terminal(batch) && !resultDismissed}
        tone={
          fullSuccess
            ? "success"
            : (progress?.succeeded ?? 0) > 0
              ? "warning"
              : "error"
        }
        title={finishTitle}
        message={
          fullSuccess
            ? `Importação concluída. Todos os ${progress?.succeeded} novos funcionários foram cadastrados com sucesso.`
            : "Consulte o resultado e o relatório antes de iniciar outra análise."
        }
        details={
          batch
            ? [
                `${progress?.succeeded ?? 0} funcionários cadastrados`,
                `${progress?.failed ?? 0} com falha no processamento`,
                `${batch.counts.exists} já existentes; ${batch.counts.invalid + batch.counts.ambiguous} grupos inválidos ou com conflitos`,
                `Estado do lote: ${batch.state}`,
              ]
            : []
        }
        onConfirm={finish}
        cancelText="Baixar relatório"
        onCancel={report}
      />
    </EmployeesLayout>
  );
}
