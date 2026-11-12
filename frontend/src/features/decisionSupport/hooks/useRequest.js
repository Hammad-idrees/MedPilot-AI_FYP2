import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";

/**
 * Loads `fetcher(token)` whenever `key` changes and the user is signed in, ignoring a response that arrives
 * after a newer request started. `key === null` means "nothing to load yet". The token is read through a
 * ref so a background token renewal does not refetch.
 *
 * @returns {{data:any, error:Error|null, isLoading:boolean}}
 */
export function useRequest(key, fetcher) {
  const { token } = useAuth();
  const tokenRef = useRef(token);
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    tokenRef.current = token;
    fetcherRef.current = fetcher;
  });
  const signedIn = Boolean(token);

  // the last settled request, tagged with its key so a stale answer is never shown for a new key
  const [settled, setSettled] = useState({ key: undefined, data: null, error: null });

  useEffect(() => {
    if (key === null || !signedIn) return undefined;
    let ignore = false;
    fetcherRef
      .current(tokenRef.current)
      .then((data) => {
        if (!ignore) setSettled({ key, data, error: null });
      })
      .catch((error) => {
        if (!ignore) setSettled({ key, data: null, error });
      });
    return () => {
      ignore = true;
    };
  }, [key, signedIn]);

  const current = settled.key === key;
  return {
    data: current ? settled.data : null,
    error: current ? settled.error : null,
    isLoading: key !== null && signedIn && !current,
  };
}
