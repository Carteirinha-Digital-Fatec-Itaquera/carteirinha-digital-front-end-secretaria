import { useEffect, useSyncExternalStore } from "react";
import {
  getContractAttention,
  type ContractAttention,
} from "../../api/employee/employeeContracts";
import { checkSession, onSessionClear } from "../../api/auth/session";
interface State {
  data: ContractAttention | null;
  error: string;
  loading: boolean;
}
let state: State = { data: null, error: "", loading: false };
let expires = 0,
  owner: string | null = null,
  controller: AbortController | null = null;
const listeners = new Set<() => void>();
const handledEvents = new WeakSet<Event>();
const emit = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};
export async function refreshEmployeeContracts(force = false) {
  const token = checkSession().token;
  if (owner !== token) {
    controller?.abort();
    owner = token;
    expires = 0;
    state = { data: null, error: "", loading: false };
  }
  if (!token) {
    emit({ data: null, error: "", loading: false });
    return;
  }
  if (!force && (state.loading || Date.now() < expires)) return;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  emit({ ...state, loading: true });
  try {
    const data = await getContractAttention(current.signal);
    if (!current.signal.aborted) {
      expires = Date.now() + 30000;
      emit({ data, error: "", loading: false });
    }
  } catch (e) {
    if (!current.signal.aborted) {
      expires = 0;
      emit({
        data: null,
        error:
          e instanceof Error
            ? e.message
            : "Não foi possível consultar vencimentos.",
        loading: false,
      });
    }
  }
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      controller?.abort();
      state = { ...state, loading: false };
    }
  };
};
export function useEmployeeContracts() {
  const value = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "hidden")
        void refreshEmployeeContracts();
    };
    const changed = (event: Event) => {
      if (handledEvents.has(event)) return;
      handledEvents.add(event);
      expires = 0;
      void refreshEmployeeContracts(true);
    };
    const clear = onSessionClear(() => {
      controller?.abort();
      owner = null;
      expires = 0;
      emit({ data: null, error: "", loading: false });
    });
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    window.addEventListener("employees:updated", changed);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clear();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("employees:updated", changed);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return { ...value, refresh: () => refreshEmployeeContracts(true) };
}
