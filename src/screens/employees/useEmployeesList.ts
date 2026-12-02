import { useEffect, useRef, useState } from "react";
import {
  listEmployees,
  type EmployeeItem,
} from "../../api/employee/employeeService";
import { employeeError } from "./employeePresentation";

const SEARCH_DELAY_MS = 300;
class PaginationError extends Error {}
type Snapshot = {
  requestKey: string;
  dataKey: string;
  items: EmployeeItem[];
  phase: "loading" | "complete" | "error";
  error?: string;
};

/** A single visible list, backed by sequential cursor requests and isolated per query. */
export function useEmployeesList(
  query: string,
  includeArchived: boolean,
  attempt: number,
) {
  const key = JSON.stringify([query, includeArchived, attempt]);
  const previousQuery = useRef(query);
  const [snapshot, setSnapshot] = useState<Snapshot>({
    requestKey: "",
    dataKey: "",
    items: [],
    phase: "loading",
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const delay = previousQuery.current === query ? 0 : SEARCH_DELAY_MS;
    previousQuery.current = query;
    const timer = setTimeout(() => {
      void (async () => {
        setSnapshot((previous) => ({
          ...previous,
          requestKey: key,
          phase: "loading",
          error: undefined,
        }));
        const found = new Map<string, EmployeeItem>();
        const cursors = new Set<string>();
        let cursor: string | null = null;
        let idlePages = 0;
        try {
          do {
            const page = await listEmployees(
              query,
              cursor,
              signal,
              includeArchived,
            );
            if (signal.aborted) return;
            const before = found.size;
            for (const employee of page.items) found.set(employee.id, employee);
            idlePages = found.size === before ? idlePages + 1 : 0;
            const next = page.nextCursor;
            // Publish each page without mixing rows from the previous query.
            setSnapshot({
              requestKey: key,
              dataKey: key,
              items: [...found.values()],
              phase: next ? "loading" : "complete",
            });
            if (next && (cursors.has(next) || idlePages >= 3)) {
              throw new PaginationError(
                "A API não avançou na consulta. Tente carregar a lista novamente.",
              );
            }
            if (next) cursors.add(next);
            cursor = next;
          } while (cursor);
        } catch (cause) {
          if (!signal.aborted)
            setSnapshot((previous) => ({
              ...previous,
              requestKey: key,
              phase: "error",
              error:
                cause instanceof PaginationError
                  ? cause.message
                  : employeeError(cause),
            }));
        }
      })();
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, includeArchived, attempt, key]);
  const active = snapshot.requestKey === key;
  return {
    items: snapshot.items,
    loading: !active || snapshot.phase === "loading",
    complete: active && snapshot.phase === "complete",
    current: snapshot.dataKey === key,
    error: active ? snapshot.error : undefined,
  };
}
