import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ApiRequestError } from "../../api/config/apiRequest";
import {
  getEmployee,
  getRestorationPreview,
  type RestorationPreview,
  getEmployeeAccess,
  changeArchive,
  type AccessStatus,
  type EmployeeDetails,
} from "../../api/employee/employeeService";
import Modal from "../../components/modal/Modal";
import EmployeeEditor from "./EmployeeEditor";
import EmployeesLayout from "./EmployeesLayout";
import EmployeeApprovedPhoto from "./EmployeeApprovedPhoto";
import {
  accountLabels,
  assignmentLabels,
  dateLabel,
  employeeError,
  timeLabel,
} from "./employeePresentation";
import styles from "./employees.module.css";

export default function EmployeeDetail() {
  const { id = "" } = useParams();
  return <EmployeeRecord key={id} id={id} />;
}

function EmployeeRecord({ id }: { id: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [restorePreview, setRestorePreview] =
    useState<RestorationPreview | null>(null);
  const [preparing, setPreparing] = useState(false);
  const previewRequest = useRef<AbortController | null>(null);
  const [reason, setReason] = useState("");
  const [success, setSuccess] = useState("");
  const [registered, setRegistered] = useState(
    location.state?.registered === true,
  );
  const [reload, setReload] = useState(0);
  const [record, setRecord] = useState<{
    reload: number;
    employee?: EmployeeDetails;
    access?: AccessStatus;
    error?: string;
  }>();
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<{ error?: string }>();
  const sendingRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getEmployee(id, controller.signal),
      getEmployeeAccess(id, controller.signal),
    ]).then(
      ([employee, access]) => {
        if (!controller.signal.aborted) setRecord({ reload, employee, access });
      },
      (error) => {
        if (!controller.signal.aborted)
          setRecord({ reload, error: employeeError(error) });
      },
    );
    return () => controller.abort();
  }, [id, reload]);

  useEffect(
    () => () => {
      sendingRequest.current?.abort();
      previewRequest.current?.abort();
    },
    [],
  );

  const current = record?.reload === reload ? record : undefined;
  const employee = current?.employee;
  const access = current?.access;
  const archive = employee?.accountStatus !== "ARCHIVED";
  const archiveTitle = archive
    ? "Arquivar funcionário"
    : restorePreview?.requiresContractReview
      ? restorePreview.assignment?.validUntil &&
        restorePreview.assignment.validUntil <
          new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/Sao_Paulo",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(new Date())
        ? "Restaurar funcionário com contrato vencido?"
        : "Restaurar funcionário com contrato encerrado?"
      : "Restaurar funcionário";
  async function prepareArchive() {
    if (!employee || preparing || previewRequest.current) return;
    setReason("");
    setOutcome(undefined);
    setRestorePreview(null);
    if (archive) {
      setArchiveOpen(true);
      return;
    }
    const request = new AbortController();
    previewRequest.current = request;
    setPreparing(true);
    try {
      const preview = await getRestorationPreview(id, request.signal);
      if (request.signal.aborted) return;
      if (preview.expectedVersion !== employee.version) {
        setReload((v) => v + 1);
        setOutcome({
          error:
            "O cadastro mudou. Confira os dados atualizados antes de restaurar.",
        });
        return;
      }
      setRestorePreview(preview);
      if (!preview.canRestore) {
        setOutcome({
          error: preview.blockReason ?? "Restauração indisponível.",
        });
        return;
      }
      setArchiveOpen(true);
    } catch (error) {
      if (!request.signal.aborted) setOutcome({ error: employeeError(error) });
    } finally {
      previewRequest.current = null;
      if (!request.signal.aborted) setPreparing(false);
    }
  }
  async function submitArchive() {
    if (!employee || sendingRequest.current || reason.trim().length < 3) return;
    const controller = new AbortController();
    sendingRequest.current = controller;
    setSending(true);
    setOutcome(undefined);
    try {
      await changeArchive(
        id,
        !archive,
        {
          expectedVersion: employee.version,
          reason: reason.trim(),
          ...(!archive &&
          restorePreview?.requiresContractReview &&
          restorePreview.assignment
            ? {
                reopenAssignmentId: restorePreview.assignment.id,
                reopenDecisionId: restorePreview.assignment.decisionId,
                expectedValidUntil: restorePreview.assignment.validUntil,
              }
            : {}),
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setArchiveOpen(false);
      setReason("");
      if (archive)
        navigate("/funcionarios", { replace: true, state: { archived: true } });
      else {
        setSuccess(
          "Funcionário restaurado. Confira a situação da conta e dos vínculos.",
        );
        setReload((previous) => previous + 1);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiRequestError && cause.status === 409) {
        setArchiveOpen(false);
        setOutcome({
          error:
            "O cadastro mudou. Confira a versão atual antes de confirmar novamente.",
        });
        setReload((previous) => previous + 1);
      } else {
        setArchiveOpen(false);
        setOutcome({ error: employeeError(cause) });
      }
    } finally {
      sendingRequest.current = null;
      if (!controller.signal.aborted) setSending(false);
    }
  }

  if (editing && employee)
    return (
      <EmployeesLayout title="Editar funcionário" back>
        <EmployeeEditor
          employee={employee}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setSuccess("Alteração salva.");
            setReload((previous) => previous + 1);
          }}
        />
      </EmployeesLayout>
    );

  return (
    <EmployeesLayout title="Cadastro de funcionário" back>
      {employee?.contractStatus && employee.contractStatus !== "CURRENT" && (
        <p role="status" className={styles.notice}>
          {
            {
              EXPIRED: "Contrato expirado — renovação pendente",
              REVIEW_REQUIRED: "Contrato em revisão — regularização pendente",
              DUE_SOON: "Próximo do vencimento",
              ENDED: "Contrato encerrado",
              PENDING_EXTENSION: "Validade pendente de prorrogação",
            }[employee.contractStatus]
          }
        </p>
      )}
      {success && (
        <p className={styles.notice} role="status">
          {success}
        </p>
      )}
      {registered && (
        <div className={styles.notice} role="status">
          Funcionário registrado. Oriente o titular pelo fluxo indicado em
          Primeiro acesso.
          <button type="button" onClick={() => setRegistered(false)}>
            Dispensar
          </button>
        </div>
      )}
      {!current && <p role="status">Consultando cadastro e acesso…</p>}
      {current?.error && (
        <div role="alert">
          <p>{current.error}</p>
          <button onClick={() => setReload((previous) => previous + 1)}>
            Tentar novamente
          </button>
        </div>
      )}
      {employee && access && (
        <>
          <section className={styles.panel} aria-label="Dados cadastrais">
            <div className={styles.identityHeader}>
              <EmployeeApprovedPhoto
                employeeId={employee.id}
                approvedPhotoId={employee.photo?.approvedPhotoId}
                name={employee.displayName}
                detail
              />
              <div>
                <h2>{employee.displayName}</h2>
                <p>{employee.email}</p>
                <span className={styles.status}>
                  {accountLabels[employee.accountStatus]}
                </span>
              </div>
            </div>
            <div className={styles.toolbar}>
              {archive && (
                <button
                  className={styles.primary}
                  disabled={sending}
                  onClick={() => setEditing(true)}
                >
                  Editar funcionário
                </button>
              )}
              <button
                className={archive ? styles.danger : undefined}
                disabled={sending || preparing}
                onClick={() => {
                  void prepareArchive();
                }}
              >
                {archive ? "Excluir funcionário" : "Restaurar funcionário"}
              </button>
            </div>
            <dl className={styles.grid}>
              <div>
                <dt>Nome completo</dt>
                <dd>{employee.name}</dd>
              </div>
              <div>
                <dt>Nome social</dt>
                <dd>{employee.socialName ?? "Não informado"}</dd>
              </div>
              <div>
                <dt>E-mail</dt>
                <dd>{employee.email}</dd>
              </div>
              <div>
                <dt>Matrícula funcional</dt>
                <dd>{employee.registrationNumber ?? "Não informada"}</dd>
              </div>
              <div>
                <dt>RG</dt>
                <dd>{employee.rg ?? "Não informado"}</dd>
              </div>
              <div>
                <dt>Admissão</dt>
                <dd>{dateLabel(employee.admissionDate)}</dd>
              </div>
              <div>
                <dt>Conta</dt>
                <dd>{accountLabels[employee.accountStatus]}</dd>
              </div>
            </dl>
            <h3>Funções</h3>
            <ul className={styles.results}>
              {employee.assignments.map((assignment) => (
                <li key={assignment.id}>
                  <div>
                    <strong>{assignment.title}</strong>
                    <p>
                      Início: {dateLabel(assignment.startsOn)} · Término:{" "}
                      {assignment.validityPending
                        ? "Pendente prorrogação"
                        : assignment.contractType === "INDETERMINADO"
                          ? "Indeterminada"
                          : dateLabel(assignment.validUntil)}
                    </p>
                    {assignment.contractType && (
                      <p>
                        Contrato:{" "}
                        {assignment.contractType === "DETERMINADO"
                          ? "Determinado"
                          : "Indeterminado"}
                      </p>
                    )}
                  </div>
                  <span className={styles.status}>
                    {assignmentLabels[assignment.effectiveStatus]}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className={styles.panel} aria-label="Primeiro acesso">
            <h2>Primeiro acesso</h2>
            <dl className={styles.grid}>
              <div>
                <dt>Senha</dt>
                <dd>
                  {access.passwordDefined
                    ? "Acesso ativado"
                    : "Aguardando ativação"}
                </dd>
              </div>
              <div>
                <dt>Último login</dt>
                <dd>{timeLabel(access.lastLoginAt)}</dd>
              </div>
              <div>
                <dt>Primeiro acesso</dt>
                <dd>
                  {access.passwordDefined
                    ? "Concluído"
                    : employee.registrationNumber
                      ? "Pendente · matrícula funcional"
                      : "Pendente · cadastre a matrícula funcional"}
                </dd>
              </div>
            </dl>
            {sending && <p role="status">Aguarde…</p>}
            <div className={styles.toolbar}>
              <button
                disabled={sending}
                onClick={() => {
                  setOutcome(undefined);
                  setReload((previous) => previous + 1);
                }}
              >
                Atualizar situação
              </button>
            </div>
          </section>
        </>
      )}
      {outcome?.error && <p role="alert">{outcome.error}</p>}
      {preparing && <p role="status">Conferindo o contexto da restauração…</p>}
      {employee && archiveOpen && (
        <Modal
          label={archiveTitle}
          onDismiss={sending ? undefined : () => setArchiveOpen(false)}
        >
          <form
            className={styles.archiveDialog}
            onSubmit={(event) => {
              event.preventDefault();
              void submitArchive();
            }}
          >
            <h2>{archiveTitle}</h2>
            <p>
              <strong>{employee.displayName}</strong>
            </p>
            <p>
              {archive
                ? "O cadastro será arquivado. O acesso e as sessões serão revogados."
                : restorePreview?.requiresContractReview
                  ? `O cadastro de ${employee.displayName} será restaurado, mas o contrato possui vencimento em ${dateLabel(restorePreview.assignment?.validUntil ?? null)}. Será necessário regularizar o vínculo antes que a carteirinha volte a ser válida. Somente o vínculo indicado será reaberto para revisão; o histórico da não renovação será preservado.`
                  : "O cadastro voltará à lista ativa. A Secretaria deverá conferir o estado das funções e do acesso."}
            </p>
            <label className={styles.reason}>
              Motivo
              <textarea
                required
                minLength={3}
                maxLength={500}
                value={reason}
                disabled={sending}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <div className={styles.toolbar}>
              <button
                type="button"
                disabled={sending}
                onClick={() => setArchiveOpen(false)}
              >
                Cancelar
              </button>
              <button
                className={archive ? styles.danger : styles.primary}
                disabled={sending || reason.trim().length < 3}
              >
                {archive ? "Confirmar arquivamento" : "Confirmar restauração"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </EmployeesLayout>
  );
}
