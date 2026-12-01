import { useCallback, useEffect, useRef, useState } from "react";
import { TitleComp } from "../../../components/title/TitleComp";
import { LoadingComp } from "../../../components/loading/LoadingComp";
import { ButtonComp } from "../../../components/button/ButtonComp";
import MenuLateral from "../../../components/menuLateral/MenuLateral";
import { getPendingPhotos } from "../../../api/student/getPendingPhotos";
import { approvePhoto } from "../../../api/student/approvePhoto";
import { toast } from "react-toastify";
import MessageModal, {
  type MessageTone,
} from "../../../components/messageModal/MessageModal";
import { getEmployeePhotoSummary } from "../../../api/employee/employeePhotos";
import EmployeePhotoQueue from "./EmployeePhotoQueue";
import employeeStyles from "./employeePhotos.module.css";
import PendingPhotoPreview from "./PendingPhotoPreview";
import styles from "./style.module.css";
import layoutStyles from "../../../styles/layoutWithMenu.module.css";

type PendingPhoto = {
  ra: string;
  name: string;
  email: string;
  photo: string;
};

export default function PhotosScreen() {
  const [category, setCategory] = useState<"student" | "employee">("student");
  const [employeeCount, setEmployeeCount] = useState<number | null>(null);
  const summaryEpoch = useRef(0);
  const updateEmployeeCount = useCallback((count: number | null) => {
    summaryEpoch.current++;
    setEmployeeCount(count);
  }, []);
  const [employeeBusy, setEmployeeBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      const epoch = ++summaryEpoch.current;
      void getEmployeePhotoSummary(controller.signal)
        .then((value) => {
          if (!controller.signal.aborted && epoch === summaryEpoch.current)
            setEmployeeCount(value.pendingCount);
        })
        .catch(() => {
          if (!controller.signal.aborted && epoch === summaryEpoch.current)
            setEmployeeCount(null);
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const [studentBusy, setStudentBusy] = useState(false);
  const studentGate = useRef(false);
  const [reviewResult, setReviewResult] = useState<{
    tone: MessageTone;
    title: string;
    message: string;
    details: string[];
  } | null>(null);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [rejectionReason, setRejectionReason] = useState<
    Record<string, string>
  >({});
  const [selected, setSelected] = useState<Set<string>>(new Set()); // ✅ novo

  const loadPhotos = async () => {
    setLoading(true);
    try {
      const data = await getPendingPhotos();
      setPhotos(data);
      setSelected(new Set());
    } catch {
      toast.error("Não foi possível carregar as fotografias pendentes.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPhotos();
  }, []);

  const toggleSelect = (ra: string) => {
    if (studentGate.current) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(ra)) next.delete(ra);
      else next.add(ra);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(photos.map((p) => p.ra)));
  const deselectAll = () => setSelected(new Set());

  const review = async (ids: string[], approved: boolean, multiple = false) => {
    if (studentGate.current || ids.length === 0) return;
    studentGate.current = true;
    setStudentBusy(true);
    const succeeded = new Set<string>();
    const errors: string[] = [];
    try {
      // Bound concurrency and inspect each API result, including fulfilled error objects.
      for (let i = 0; i < ids.length; i += 4) {
        const chunk = ids.slice(i, i + 4);
        const results = await Promise.allSettled(
          chunk.map((ra) =>
            approvePhoto(
              ra,
              approved,
              approved ? undefined : (rejectionReason[ra] ?? ""),
            ),
          ),
        );
        results.forEach((result, index) => {
          const ra = chunk[index];
          if (result.status === "fulfilled" && "ok" in result.value)
            succeeded.add(ra);
          else {
            const detail =
              result.status === "fulfilled" && "message" in result.value
                ? result.value.message
                : "Falha de conexão. Consulte a fila antes de tentar novamente.";
            errors.push(
              `${photos.find((photo) => photo.ra === ra)?.name ?? ra}: ${detail}`,
            );
          }
        });
      }
      setPhotos((current) =>
        current.filter((photo) => !succeeded.has(photo.ra)),
      );
      setSelected(
        (current) => new Set([...current].filter((ra) => !succeeded.has(ra))),
      );
      setRejectionReason((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([ra]) => !succeeded.has(ra)),
        ),
      );
      const totalSuccess = succeeded.size === ids.length;
      if (totalSuccess) {
        try {
          const fresh = await getPendingPhotos();
          setPhotos(
            (fresh as PendingPhoto[]).filter(
              (photo) => !succeeded.has(photo.ra),
            ),
          );
        } catch {
          errors.push(
            "A avaliação foi confirmada, mas não foi possível atualizar novas solicitações da fila.",
          );
        }
      }
      setReviewResult({
        tone: totalSuccess ? "success" : succeeded.size ? "warning" : "error",
        title: totalSuccess
          ? multiple
            ? approved
              ? "Fotos aprovadas com sucesso!"
              : "Fotos reprovadas com sucesso!"
            : approved
              ? "Foto aprovada com sucesso!"
              : "Foto reprovada com sucesso!"
          : succeeded.size
            ? "Avaliação concluída parcialmente"
            : "Não foi possível concluir a avaliação",
        message: totalSuccess
          ? `${succeeded.size} foto(s) ${approved ? "aprovada(s)" : "reprovada(s)"}. A fila e os contadores foram atualizados.`
          : `${succeeded.size} concluída(s); ${ids.length - succeeded.size} não concluída(s). As fotografias restantes e os motivos foram preservados.`,
        details: errors,
      });
    } finally {
      studentGate.current = false;
      setStudentBusy(false);
    }
  };
  const handleApprove = (ra: string) => review([ra], true);
  const handleReject = (ra: string) => review([ra], false);
  const handleApproveSelected = () => review([...selected], true, true);
  const handleRejectSelected = () => review([...selected], false, true);

  return (
    <div className={layoutStyles.layoutContainer}>
      {reviewResult && (
        <MessageModal
          visible
          tone={reviewResult.tone}
          title={reviewResult.title}
          message={reviewResult.message}
          details={reviewResult.details}
          onConfirm={() => setReviewResult(null)}
        />
      )}
      <div className={layoutStyles.menuWrapper}>
        <MenuLateral
          pendingPhotoCount={
            loading || employeeCount === null
              ? null
              : photos.length + employeeCount
          }
        />
      </div>
      <div className={layoutStyles.contentWrapper}>
        <div className={styles.container}>
          <TitleComp text="Solicitações de foto" />

          <div
            className={employeeStyles.categories}
            role="group"
            aria-label="Tipo de solicitante"
          >
            <button
              aria-pressed={category === "student"}
              disabled={employeeBusy || studentBusy}
              onClick={() => setCategory("student")}
            >
              Alunos ({loading ? "…" : photos.length})
            </button>
            <button
              aria-pressed={category === "employee"}
              disabled={employeeBusy || studentBusy}
              onClick={() => setCategory("employee")}
            >
              Funcionários ({employeeCount ?? "…"})
            </button>
          </div>
          {category === "employee" ? (
            <EmployeePhotoQueue
              onCount={updateEmployeeCount}
              onBusy={setEmployeeBusy}
            />
          ) : loading ? (
            <LoadingComp />
          ) : photos.length === 0 ? (
            <p className={styles.empty}>Nenhuma solicitação pendente.</p>
          ) : (
            <>
              <div className={styles.bulkActions}>
                <div className={styles.bulkActionsLeft}>
                  <ButtonComp
                    text="Selecionar todos"
                    onClick={selectAll}
                    disabled={studentBusy}
                  />
                  <ButtonComp
                    text="Desselecionar todos"
                    onClick={deselectAll}
                    disabled={studentBusy}
                  />
                </div>
                <div className={styles.bulkActionsRight}>
                  <ButtonComp
                    text={`Aprovar selecionados (${selected.size})`}
                    onClick={handleApproveSelected}
                    disabled={studentBusy || selected.size === 0}
                    color="#0f5561"
                  />
                  <ButtonComp
                    text={`Reprovar selecionados (${selected.size})`}
                    onClick={handleRejectSelected}
                    disabled={studentBusy || selected.size === 0}
                    color="#640a0a"
                  />
                </div>
              </div>

              <div className={styles.grid}>
                {photos.map((p) => (
                  <div
                    key={p.ra}
                    className={`${styles.card} ${selected.has(p.ra) ? styles.cardSelected : ""}`}
                    onClick={() => toggleSelect(p.ra)}
                  >
                    <PendingPhotoPreview
                      key={p.photo}
                      src={p.photo}
                      name={p.name}
                    />
                    <div className={styles.info}>
                      <p>
                        <strong>Nome:</strong> {p.name}
                      </p>
                      <p>
                        <strong>RA:</strong> {p.ra}
                      </p>
                      <p>
                        <strong>E-mail:</strong>
                      </p>
                      <p>{p.email}</p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={studentBusy}
                      checked={selected.has(p.ra)}
                      onChange={() => toggleSelect(p.ra)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Selecionar foto de ${p.name}`}
                      className={styles.checkbox}
                    />
                    <input
                      aria-label={`Motivo da reprovação de ${p.name}`}
                      className={styles.reasonInput}
                      placeholder="Motivo da reprovação (opcional)"
                      disabled={studentBusy}
                      value={rejectionReason[p.ra] ?? ""}
                      onChange={(e) => {
                        e.stopPropagation();
                        setRejectionReason((prev) => ({
                          ...prev,
                          [p.ra]: e.target.value,
                        }));
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <div
                      className={styles.actions}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        style={{ backgroundColor: "#0b5b74" }}
                        onClick={() => void handleApprove(p.ra)}
                        disabled={studentBusy}
                      >
                        Aprovar
                      </button>
                      <button
                        style={{ backgroundColor: "#770d0d" }}
                        onClick={() => void handleReject(p.ra)}
                        disabled={studentBusy}
                      >
                        Reprovar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
