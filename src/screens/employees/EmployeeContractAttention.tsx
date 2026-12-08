import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CalendarClock } from "lucide-react";
import Modal from "../../components/modal/Modal";
import { onSessionClear } from "../../api/auth/session";
import { ApiRequestError } from "../../api/config/apiRequest";
import {
  decideContract,
  type ContractAttentionItem,
  type ContractDecisionResult,
} from "../../api/employee/employeeContracts";
import { useEmployeeContracts } from "./useEmployeeContracts";
import styles from "./employeeContracts.module.css";
const date = (v: string) => v.split("-").reverse().join("/");
export default function EmployeeContractAttention({
  onChanged,
}: {
  onChanged: () => void;
}) {
  const { data, error, loading, refresh } = useEmployeeContracts();
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState<{
      item: ContractAttentionItem;
      action: "RENEW" | "END";
    } | null>(null),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState(""),
    [result, setResult] = useState<ContractDecisionResult | null>(null);
  const gate = useRef(false),
    requestId = useRef(""),
    controller = useRef(new AbortController());
  useEffect(() => {
    controller.current = new AbortController();
    const off = onSessionClear(() => {
      controller.current.abort();
      setOpen(false);
      setSelected(null);
      setResult(null);
      setFailure("");
    });
    return () => {
      off();
      controller.current.abort();
    };
  }, []);
  const choose = (item: ContractAttentionItem, action: "RENEW" | "END") => {
    setOpen(false);
    setFailure("");
    setReason("");
    requestId.current = crypto.randomUUID();
    setSelected({ item, action });
  };
  const confirm = async () => {
    if (!selected || gate.current || reason.trim().length < 3) return;
    gate.current = true;
    setBusy(true);
    setFailure("");
    try {
      const value = await decideContract(
        selected.item,
        selected.action,
        reason.trim(),
        requestId.current,
        controller.current.signal,
      );
      if (controller.current.signal.aborted) return;
      setResult(value);
      setSelected(null);
      onChanged();
      await refresh();
    } catch (e) {
      if (controller.current.signal.aborted) return;
      setFailure(
        e instanceof Error
          ? e.message
          : "Não foi possível registrar a decisão.",
      );
      if (e instanceof ApiRequestError && e.status === 409) {
        setSelected(null);
        setOpen(true);
        await refresh();
        onChanged();
      }
    } finally {
      gate.current = false;
      if (!controller.current.signal.aborted) setBusy(false);
    }
  };
  return (
    <>
      {error && (
        <div role="alert" className={styles.notice}>
          <p>Não foi possível consultar os vencimentos. {error}</p>
          <button onClick={() => void refresh()} disabled={loading}>
            Tentar consultar novamente
          </button>
        </div>
      )}
      {!!data?.totalEmployees && (
        <section aria-label="Atenção aos contratos" className={styles.notice}>
          <AlertTriangle aria-hidden="true" />
          <div>
            <strong>
              {data.totalEmployees}{" "}
              {data.totalEmployees === 1
                ? "funcionário precisa"
                : "funcionários precisam"}{" "}
              de atenção nos contratos.
            </strong>
            <p>
              {data.expiredEmployees > 0
                ? data.expiredEmployees +
                  " com contrato expirado aguardando decisão. "
                : ""}
              {data.dueSoonEmployees > 0
                ? data.dueSoonEmployees +
                  " com vencimento hoje ou nos próximos três dias."
                : ""}
            </p>
          </div>
          <button
            onClick={() => {
              setFailure("");
              setOpen(true);
            }}
          >
            Ver detalhes
          </button>
        </section>
      )}
      {open && (
        <Modal
          label="Contratos que precisam de atenção"
          onDismiss={() => setOpen(false)}
          className={styles.dialog}
        >
          <h2>Contratos que precisam de atenção</h2>
          <p>
            Datas confirmadas do vínculo. Uma decisão altera somente o contrato
            selecionado.
          </p>
          {failure && (
            <p role="alert" className={styles.error}>
              {failure}
            </p>
          )}
          {data?.items.map((item) => (
            <article key={item.assignmentId} className={styles.contract}>
              <h3>
                <CalendarClock aria-hidden="true" />
                {item.name}
              </h3>
              <dl>
                <div>
                  <dt>Matrícula funcional</dt>
                  <dd>{item.registrationNumber ?? "Não informada"}</dd>
                </div>
                <div>
                  <dt>Cargo / função</dt>
                  <dd>{item.title}</dd>
                </div>
                <div>
                  <dt>Contrato</dt>
                  <dd>
                    {item.contractType === "DETERMINADO"
                      ? "Determinado"
                      : item.contractType}
                  </dd>
                </div>
                <div>
                  <dt>Admissão</dt>
                  <dd>{date(item.admissionDate)}</dd>
                </div>
                <div>
                  <dt>Vencimento atual</dt>
                  <dd>{date(item.validUntil)}</dd>
                </div>
                <div>
                  <dt>Situação</dt>
                  <dd className={item.days < 0 ? styles.error : styles.warning}>
                    {item.days < 0
                      ? "Contrato expirado — renovação pendente (" +
                        Math.abs(item.days) +
                        " dia(s) de atraso)"
                      : item.days === 0
                        ? "Vence hoje"
                        : "Faltam " + item.days + " dia(s)"}
                  </dd>
                </div>
              </dl>
              {item.otherOpenAssignments > 0 && (
                <p>
                  Há {item.otherOpenAssignments} outro(s) vínculo(s) aberto(s).
                  Encerrar este contrato preservará a conta e os demais
                  vínculos.
                </p>
              )}
              {item.renewalBlockReason && (
                <p role="note">
                  {item.renewalBlockReason}{" "}
                  <Link
                    to={"/funcionarios/" + encodeURIComponent(item.employeeId)}
                    onClick={() => setOpen(false)}
                  >
                    Consultar e regularizar vínculo
                  </Link>
                </p>
              )}
              <div className={styles.actions}>
                <button
                  disabled={!item.canRenew}
                  onClick={() => choose(item, "RENEW")}
                >
                  Renovar contrato
                </button>
                <button
                  className={styles.danger}
                  onClick={() => choose(item, "END")}
                >
                  Não renovar
                </button>
              </div>
            </article>
          ))}
          {!data?.items.length && (
            <p>Nenhum contrato exige atenção nesta consulta.</p>
          )}
          <button onClick={() => setOpen(false)}>Fechar</button>
        </Modal>
      )}
      {selected && (
        <Modal
          label={
            selected.action === "RENEW"
              ? "Renovar contrato?"
              : "Não renovar contrato?"
          }
          onDismiss={
            busy
              ? undefined
              : () => {
                  setSelected(null);
                  setOpen(true);
                }
          }
          className={styles.dialog}
        >
          <h2>
            {selected.action === "RENEW"
              ? "Renovar contrato?"
              : "Não renovar contrato?"}
          </h2>
          <p>
            Tem certeza de que deseja{" "}
            {selected.action === "RENEW" ? "renovar" : "não renovar"} o contrato
            de <strong>{selected.item.name}</strong>?
          </p>
          {selected.action === "RENEW" ? (
            <p>
              O vencimento atual é{" "}
              <strong>{date(selected.item.validUntil)}</strong>. Com a
              renovação, a nova validade será{" "}
              <strong>{date(selected.item.nextValidUntil)}</strong>,
              correspondente a mais um ano a partir do vencimento anterior.
            </p>
          ) : (
            <p>
              Esta ação encerrará o vínculo selecionado e, quando aplicável,
              arquivará o cadastro do funcionário, impedindo o acesso à
              carteirinha funcional.{" "}
              {selected.item.otherOpenAssignments > 0
                ? "Os demais vínculos serão preservados e a conta permanecerá no estado atual."
                : "Este é o último vínculo aberto; a conta será arquivada e seu acesso revogado."}
            </p>
          )}
          <label className={styles.reason}>
            Motivo da decisão
            <textarea
              value={reason}
              minLength={3}
              maxLength={500}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {failure && (
            <p role="alert" className={styles.error}>
              {failure} Você pode tentar a mesma confirmação novamente.
            </p>
          )}
          <div className={styles.actions}>
            <button
              disabled={busy}
              onClick={() => {
                setSelected(null);
                setOpen(true);
              }}
            >
              Cancelar
            </button>
            <button
              className={selected.action === "END" ? styles.danger : ""}
              disabled={busy || reason.trim().length < 3}
              onClick={() => void confirm()}
            >
              {busy
                ? "Registrando decisão…"
                : selected.action === "RENEW"
                  ? "Confirmar renovação"
                  : "Confirmar não renovação"}
            </button>
          </div>
        </Modal>
      )}
      {result && (
        <Modal
          label={
            result.action === "RENEW"
              ? "Contrato renovado com sucesso!"
              : "Contrato não renovado"
          }
          onDismiss={() => setResult(null)}
        >
          <h2>
            {result.action === "RENEW"
              ? "Contrato renovado com sucesso!"
              : "Contrato não renovado"}
          </h2>
          <p>
            {result.action === "RENEW"
              ? "O contrato de " +
                result.name +
                " foi renovado até " +
                date(result.validUntil!) +
                "."
              : result.archived
                ? "A decisão foi registrada e o cadastro de " +
                  result.name +
                  " foi arquivado."
                : "A decisão foi registrada e o contrato selecionado de " +
                  result.name +
                  " foi encerrado. A conta e os demais vínculos foram preservados."}
          </p>
          <button onClick={() => setResult(null)}>OK</button>
        </Modal>
      )}
    </>
  );
}
