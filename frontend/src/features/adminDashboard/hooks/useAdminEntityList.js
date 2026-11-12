import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { httpRequest } from "../../../services/httpClient";

export function useAdminEntityList() {
  const { token } = useAuth();
  const [users, setUsers] = useState([]);
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [usersRes, patientsRes] = await Promise.all([
        httpRequest("/admin/users", { method: "GET", token }),
        httpRequest("/admin/patients", { method: "GET", token }),
      ]);
      setUsers(usersRes?.users ?? []);
      setPatients(patientsRes?.patients ?? []);
    } catch (err) {
      setError(err?.message || "Failed to load entity list");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  return { users, patients, loading, error, reload: load };
}
