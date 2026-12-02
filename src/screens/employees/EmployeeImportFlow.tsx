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
import {
  ArrowLeft,
  FolderOpen,
  FileSearch,
  Download,
  FileText,
  Users,
  UserCheck,
  CheckCircle,
  AlertTriangle,
  XCircle,
  Info,
} from "lucide-react";
import { LoadingComp } from "../../components/loading/LoadingComp";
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
const ANALYSIS_TIMEOUT_MS = 120_000;
const reviewLabels: Record<string, { label: string; tone: string }> = {
  READY_CREATE: { label: "Apto ao cadastro", tone: "success" },
  EXISTS: { label: "Já cadastrado", tone: "neutral" },
  INVALID: { label: "Dados inválidos", tone: "danger" },
  AMBIGUOUS: { label: "Requer conferência", tone: "warning" },
  READY_UPDATE: { label: "Revisar atualização", tone: "warning" },
};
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
  const analyzeButton = useRef<HTMLButtonElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const wasAnalyzing = useRef(false);
  useEffect(() => {
    if (wasAnalyzing.current && !busy) {
      (error ? analyzeButton.current : previewHeading.current)?.focus();
    }
    wasAnalyzing.current = busy;
  }, [busy, batch, error]);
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
    const operation = new AbortController();
    const owner = controller.current.signal;
    const cancel = () => operation.abort();
    owner.addEventListener("abort", cancel, { once: true });
    if (owner.aborted) cancel();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      operation.abort();
    }, ANALYSIS_TIMEOUT_MS);
    try {
      const value = await analyzeEmployees(file, operation.signal);
      if (operation.signal.aborted) return;
      remember(value.batchId);
      const preview = await getImportRows(value.batchId, operation.signal);
      if (mounted.current && !operation.signal.aborted) {
        setBatch(value);
        setRows(preview);
      }
    } catch (cause) {
      if (mounted.current && !owner.aborted)
        setError(
          timedOut
            ? "A análise demorou mais que o esperado. Verifique sua conexão e tente novamente."
            : message(cause),
        );
    } finally {
      clearTimeout(timeout);
      owner.removeEventListener("abort", cancel);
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
    <EmployeesLayout
      title="Importar Funcionários"
      list
      beforeTitle={
        <nav
          aria-label="Navegação da importação"
          className={styles.backNavigation}
        >
          <Link className={styles.back} to="/funcionarios">
            <ArrowLeft size={18} aria-hidden="true" />
            Voltar para Funcionários
          </Link>
        </nav>
      }
    >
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
      <section
        className={styles.uploadCard}
        aria-label="Importação de funcionários"
      >
        <div
          className={styles.dropZone}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            chooseFile(event.dataTransfer.files[0]);
          }}
        >
          <input
            ref={input}
            className={styles.fileInput}
            type="file"
            accept=".xlsx,.csv"
            aria-label="Selecionar planilha de funcionários"
            disabled={busy || tracking || resuming}
            onChange={(event) => chooseFile(event.target.files?.[0])}
          />
          <span className={styles.uploadIcon}>
            <CloudArrowUpIcon size={48} aria-hidden="true" />
          </span>
          <h2>Selecione ou arraste a planilha</h2>
          <p id="import-file-help">XLSX ou CSV · até 2 MB · até 1.000 linhas</p>
          <div
            className={styles.selectedFile}
            role="status"
            id="import-file-name"
          >
            <FileText size={20} aria-hidden="true" />
            <div>
              <span>
                {file ? "Arquivo selecionado" : "Seleção da planilha"}
              </span>
              <strong>{file?.name ?? "Nenhum arquivo selecionado"}</strong>
            </div>
          </div>
        </div>
        <div className={styles.uploadActions}>
          <button
            className={styles.secondaryButton}
            aria-describedby="import-file-name import-file-help"
            disabled={busy || tracking || resuming}
            onClick={() => input.current?.click()}
          >
            <FolderOpen size={19} aria-hidden="true" />
            Selecionar planilha
          </button>
          <button
            ref={analyzeButton}
            className={styles.primaryButton}
            disabled={!file || busy || tracking || resuming}
            onClick={() => void analyze()}
          >
            <FileSearch size={19} aria-hidden="true" />
            {busy ? "Analisando…" : "Analisar planilha"}
          </button>
        </div>
      </section>
      {batch && (
        <section className={styles.preview} aria-label="Prévia da importação">
          <header className={styles.previewHeader}>
            <span className={styles.sectionIcon}>
              <FileSearch size={23} aria-hidden="true" />
            </span>
            <div>
              <h2 ref={previewHeading} tabIndex={-1}>
                Prévia da importação
              </h2>
              <p>
                Confira os dados encontrados na planilha antes de confirmar o
                cadastro dos funcionários.
              </p>
              {file && (
                <p className={styles.analyzedFile}>
                  Arquivo analisado: <strong>{file.name}</strong>
                </p>
              )}
            </div>
          </header>
          <dl className={styles.summary} aria-label="Resumo da análise">
            {[
              {
                label: "Registros analisados",
                value: batch.counts.totalRows,
                Icon: FileText,
                tone: "neutral",
              },
              {
                label: "Aptos para cadastro",
                value: batch.counts.readyCreate,
                Icon: UserCheck,
                tone: "success",
              },
              {
                label: "Já cadastrados",
                value: batch.counts.exists,
                Icon: Users,
                tone: "neutral",
              },
              {
                label: "Cadastros inválidos",
                value: batch.counts.invalid,
                Icon: XCircle,
                tone: "danger",
              },
              {
                label: "Conflitos a revisar",
                value: batch.counts.ambiguous,
                Icon: AlertTriangle,
                tone: "warning",
              },
            ].map(({ label, value, Icon, tone }) => (
              <div
                key={label}
                className={[styles.metric, styles[tone]].join(" ")}
              >
                <dt>
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.previewNote}>
            <Info size={18} aria-hidden="true" />
            <span>
              Somente novos cadastros serão importados. Validade pendente é
              preservada e não libera a carteirinha.
            </span>
          </p>
          <p className={styles.tableHint} id="import-table-help">
            Confira cada linha. Em telas menores, deslize a tabela para
            consultar todas as colunas.
          </p>
          <div
            className={styles.tableScroll}
            role="region"
            aria-label="Dados analisados da planilha com rolagem horizontal"
            aria-describedby="import-table-help"
            tabIndex={0}
          >
            <table>
              <caption className={styles.srOnly}>
                Funcionários analisados, situação da validação e dados
                informados na planilha
              </caption>
              <thead>
                <tr>
                  {[
                    "Linha",
                    "Validação",
                    "Matrícula funcional",
                    "Nome",
                    "E-mail",
                    "Contrato",
                    "Cargo / função",
                    "Admissão",
                    "Validade",
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const review = reviewLabels[row.decision] ?? {
                    label: "Requer revisão",
                    tone: "warning",
                  };
                  const attention =
                    row.decision === "INVALID" || row.decision === "AMBIGUOUS";
                  return (
                    <tr
                      key={row.id}
                      className={attention ? styles.rowAttention : undefined}
                    >
                      <td className={styles.lineCell}>{row.rowNumber}</td>
                      <td className={styles.validationCell}>
                        <span
                          className={[styles.badge, styles[review.tone]].join(
                            " ",
                          )}
                        >
                          {row.decision === "READY_CREATE" ? (
                            <CheckCircle size={14} aria-hidden="true" />
                          ) : attention ? (
                            <AlertTriangle size={14} aria-hidden="true" />
                          ) : (
                            <Info size={14} aria-hidden="true" />
                          )}
                          {review.label}
                        </span>
                        {row.errorMessage && (
                          <p className={styles.validationMessage}>
                            {row.errorMessage}
                          </p>
                        )}
                      </td>
                      <td className={styles.registrationCell}>
                        {row.input.registrationNumber ?? "—"}
                      </td>
                      <td className={styles.nameCell}>
                        {row.input.name ?? "—"}
                      </td>
                      <td className={styles.emailCell}>
                        {row.input.email ?? "—"}
                      </td>
                      <td className={styles.contractCell}>
                        {row.input.contractType ?? "Não informado"}
                      </td>
                      <td className={styles.roleCell}>
                        {row.input.assignmentTitle ?? "—"}
                      </td>
                      <td className={styles.dateCell}>
                        {date(row.input.admissionDate)}
                      </td>
                      <td className={styles.validityCell}>
                        {row.input.validityPending ? (
                          <span className={styles.pendingValidity}>
                            Pendente prorrogação
                          </span>
                        ) : row.input.validUntil ? (
                          date(row.input.validUntil)
                        ) : row.input.contractType === "INDETERMINADO" ? (
                          "Indeterminada"
                        ) : (
                          "Sem data informada"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer className={styles.previewFooter}>
            <p>
              <strong>{eligible.length}</strong> novos funcionários aptos ao
              cadastro.
              <span>
                Registros inválidos e existentes não serão importados.
              </span>
            </p>
            <div className={styles.actions}>
              <button className={styles.secondaryButton} onClick={report}>
                <Download size={18} aria-hidden="true" />
                Baixar relatório
              </button>
              <button
                className={styles.primaryButton}
                disabled={
                  !eligible.length ||
                  batch.state !== "ANALYZED" ||
                  tracking ||
                  busy
                }
                onClick={() => setConfirmVisible(true)}
              >
                <UserCheck size={18} aria-hidden="true" />
                Importar {eligible.length} novos funcionários
              </button>
            </div>
          </footer>
        </section>
      )}
      {busy && (
        <Modal label="Analisando planilha">
          <div className={styles.analysis} aria-busy="true">
            <div className={styles.analysisSpinner}>
              <LoadingComp />
            </div>
            <h2>Analisando planilha</h2>
            <p>
              Estamos verificando os dados dos funcionários e validando as
              informações da planilha. Aguarde enquanto concluímos a análise.
            </p>
            <span className={styles.analysisFile}>{file?.name}</span>
          </div>
        </Modal>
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
