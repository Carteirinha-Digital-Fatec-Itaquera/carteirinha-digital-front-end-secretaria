import EmployeeContractAttention from "./EmployeeContractAttention";
import { memo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FiSearch } from "react-icons/fi";
import { DotsThreeVerticalIcon } from "@phosphor-icons/react";
import type { EmployeeItem } from "../../api/employee/employeeService";
import { useEmployeesList } from "./useEmployeesList";
import { accountLabels } from "./employeePresentation";
import EmployeesLayout from "./EmployeesLayout";
import EmployeeApprovedPhoto from "./EmployeeApprovedPhoto";
import list from "../student/list/style.module.css";
import table from "../../components/tabelaStudents/style.module.css";
import styles from "./employeeList.module.css";

const EmployeeRow = memo(function EmployeeRow({
  employee,
}: {
  employee: EmployeeItem;
}) {
  return (
    <tr className={table.linhas}>
      <td>
        <EmployeeApprovedPhoto
          employeeId={employee.id}
          approvedPhotoId={employee.photo?.approvedPhotoId}
          name={employee.displayName}
        />
      </td>
      <td>{employee.registrationNumber || "Não informada"}</td>
      <td>
        <span
          className={
            table.badge +
            " " +
            (employee.accountStatus === "ACTIVE"
              ? table.badgeActive
              : table.badgeInactive)
          }
        >
          {accountLabels[employee.accountStatus]}
        </span>
        {employee.contractStatus && employee.contractStatus !== "CURRENT" && (
          <span className={styles.contractBadge}>
            {
              {
                REVIEW_REQUIRED: "Contrato em revisão — regularização pendente",
                DUE_SOON: "Próximo do vencimento",
                EXPIRED: "Contrato expirado — renovação pendente",
                ENDED: "Contrato encerrado",
                PENDING_EXTENSION: "Validade pendente de prorrogação",
              }[employee.contractStatus]
            }
          </span>
        )}
      </td>
      <td>
        {employee.assignmentTitles.join(" · ") || "Nenhuma função vigente"}
      </td>
      <td>
        <Link
          className={styles.name}
          to={"/funcionarios/" + encodeURIComponent(employee.id)}
        >
          {employee.displayName}
        </Link>
        {employee.name !== employee.displayName && (
          <span className={styles.fullName}>{employee.name}</span>
        )}
      </td>
      <td>{employee.email}</td>
      <td className={table.colunaBotao}>
        <Link
          className={table.botaoGerenciar}
          aria-label={"Consultar funcionário " + employee.displayName}
          to={"/funcionarios/" + encodeURIComponent(employee.id)}
        >
          <DotsThreeVerticalIcon
            size={35}
            color="#005C6D"
            weight="bold"
            aria-hidden="true"
          />
        </Link>
      </td>
    </tr>
  );
});

export default function EmployeesList() {
  const { state } = useLocation();
  const [input, setInput] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { items, loading, error, complete, current } = useEmployeesList(
    input.trim(),
    includeArchived,
    attempt,
  );
  return (
    <EmployeesLayout title="Listagem de Funcionários" list>
      {state?.archived && (
        <p className={styles.notice} role="status">
          Funcionário arquivado. O acesso foi revogado.
        </p>
      )}
      <EmployeeContractAttention
        onChanged={() => setAttempt((value) => value + 1)}
      />
      <section className={list.filterBar} aria-label="Cadastro de funcionários">
        <form
          onSubmit={(event) => event.preventDefault()}
          className={styles.filters}
        >
          <div className={list.searchArea}>
            <div className={list.searchBox}>
              <input
                className={list.searchInput}
                type="search"
                aria-label="Nome, e-mail ou matrícula funcional"
                placeholder="Nome, e-mail ou matrícula funcional"
                value={input}
                maxLength={254}
                onChange={(e) => setInput(e.target.value)}
              />
              <span
                className={styles.searchAdornment + " " + list.searchIcon}
                aria-hidden="true"
              >
                <FiSearch />
              </span>
            </div>
          </div>
          <div className={styles.actions}>
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
              />{" "}
              Mostrar arquivados
            </label>
            <Link className={styles.secondary} to="/funcionarios/importar">
              Importar Funcionários
            </Link>
            <Link className={styles.primary} to="/funcionarios/novo">
              Registrar funcionário
            </Link>
          </div>
        </form>
      </section>
      {loading && (
        <p role="status">
          {current && items.length
            ? `${items.length} funcionários carregados. Buscando os demais…`
            : items.length
              ? "Atualizando funcionários…"
              : "Carregando funcionários…"}
        </p>
      )}
      {error && (
        <div role="alert" className={styles.error}>
          <p>{error}</p>
          <button onClick={() => setAttempt((value) => value + 1)}>
            Tentar novamente
          </button>
        </div>
      )}
      {(loading || error) && !current && items.length > 0 && (
        <p className={styles.muted}>
          A última consulta permanece visível até a atualização ser concluída.
        </p>
      )}
      {error && current && items.length > 0 && (
        <p className={styles.muted}>
          {items.length} funcionários carregados; a consulta não foi concluída.
        </p>
      )}
      <section
        className={list.list}
        aria-label="Lista de funcionários"
        aria-busy={loading}
      >
        <div className={list.listHeader}>
          <div role="status" aria-label="Total de funcionários">
            Total:{" "}
            {complete
              ? `${items.length} funcionários`
              : loading
                ? "carregando…"
                : "indisponível"}
          </div>
        </div>
        <div
          className={table.tableWrapper}
          role="region"
          aria-label="Tabela de funcionários com rolagem horizontal"
          tabIndex={0}
        >
          <table className={"table mb-0 " + table.tabela}>
            <thead className={table.colunas}>
              <tr>
                {[
                  "Foto",
                  "Matrícula funcional",
                  "Situação",
                  "Funções",
                  "Nome",
                  "E-mail",
                  "Consultar",
                ].map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {complete && items.length === 0 && (
                <tr>
                  <td colSpan={7} className={table.semAlunos}>
                    {input.trim()
                      ? "Nenhum funcionário encontrado para esta pesquisa."
                      : "Nenhum funcionário cadastrado nesta consulta."}
                  </td>
                </tr>
              )}
              {items.map((employee) => (
                <EmployeeRow key={employee.id} employee={employee} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </EmployeesLayout>
  );
}
