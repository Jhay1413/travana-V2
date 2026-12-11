import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { anyDirty, withDirtyFlag } from "../lib/dirty";
import { DiscardDialog } from "../components/discard-dialog";

interface DirtyGuardValue {
  /** Tells the guard whether an editor currently holds unsaved changes. */
  setDirty: (key: string, dirty: boolean) => void;
  /** Runs `proceed` now when nothing is unsaved, otherwise asks "Discard your changes?" first. */
  guard: (proceed: () => void) => void;
}

const DirtyGuardContext = createContext<DirtyGuardValue | null>(null);

/** Wraps the page. Renders the one DiscardDialog. */
export function DirtyGuardProvider({ children }: { children: ReactNode }) {
  const dirtyRef = useRef<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<(() => void) | null>(null);

  const setDirty = useCallback((key: string, dirty: boolean) => {
    dirtyRef.current = withDirtyFlag(dirtyRef.current, key, dirty);
  }, []);

  const guard = useCallback((proceed: () => void) => {
    if (!anyDirty(dirtyRef.current)) {
      proceed();
      return;
    }
    // Wrapped so React does not treat the callback as a state updater.
    setPending(() => proceed);
  }, []);

  const value = useMemo(() => ({ setDirty, guard }), [setDirty, guard]);

  return (
    <DirtyGuardContext.Provider value={value}>
      {children}
      <DiscardDialog
        open={pending !== null}
        onKeepEditing={() => setPending(null)}
        onDiscard={() => {
          const proceed = pending;
          setPending(null);
          proceed?.();
        }}
      />
    </DirtyGuardContext.Provider>
  );
}

function useDirtyGuardContext(): DirtyGuardValue {
  const value = useContext(DirtyGuardContext);
  if (!value) throw new Error("useDiscardGuard must be used inside DirtyGuardProvider");
  return value;
}

/** For tabs: `guard(() => select(otherItem))` before switching selection / New / tab. */
export function useDiscardGuard(): DirtyGuardValue["guard"] {
  return useDirtyGuardContext().guard;
}

/**
 * For tabs: register the editor's dirty state, for example
 * `useRegisterDirty("templates", isDirty(saved, draft))`. The flag clears itself when the tab unmounts.
 */
export function useRegisterDirty(key: string, dirty: boolean): void {
  const { setDirty } = useDirtyGuardContext();
  useEffect(() => {
    setDirty(key, dirty);
  }, [key, dirty, setDirty]);
  useEffect(() => () => setDirty(key, false), [key, setDirty]);
}
