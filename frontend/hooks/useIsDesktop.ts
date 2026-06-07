import { useEffect, useState } from "react";

// Adapted from rl_ms_excel#203 (frontend/hooks/useIsDesktop.ts).
// Returns false on server / first client render to avoid hydration mismatch,
// then flips to true on mount if the Tauri runtime is present.
const useIsDesktop = (): boolean => {
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      setIsDesktop(true);
    }
  }, []);

  return isDesktop;
};

export default useIsDesktop;
