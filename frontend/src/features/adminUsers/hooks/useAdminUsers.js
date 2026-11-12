import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { adminListUsers } from "../services/adminUsersService";

export function useAdminUsers({ role } = {}) {
  const { token } = useAuth();
  const [users, setUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const refresh = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await adminListUsers(token, { role });
      setUsers(res?.users || []);
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (token) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, role]);

  const byId = useMemo(() => {
    const map = new Map();
    for (const u of users) map.set(String(u.id), u);
    return map;
  }, [users]);

  return { users, byId, isLoading, error, refresh };
}

