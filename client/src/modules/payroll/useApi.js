import { useCallback, useEffect, useState } from "react";

// Loads `fetcher` (memoise it with useCallback) and again when it changes
// or reload() is called. State is set only in the promise callbacks.
export function useApi(fetcher) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    fetcher()
      .then((data) => live && setState({ data, error: null, loading: false }))
      .catch((error) => live && setState((previous) => ({ ...previous, error, loading: false })));
    return () => {
      live = false;
    };
  }, [fetcher, version]);

  const reload = useCallback(() => {
    setState((previous) => ({ ...previous, loading: true }));
    setVersion((value) => value + 1);
  }, []);

  return { ...state, reload };
}
