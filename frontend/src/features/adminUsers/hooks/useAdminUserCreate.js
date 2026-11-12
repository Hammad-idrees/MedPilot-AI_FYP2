import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import {
  createDoctor,
  createReceptionist,
  createStaff,
} from "../services/adminUsersService";

function mapFieldErrors(apiError) {
  const data = apiError?.data;
  if (!data || typeof data !== "object") return {};
  if (!Array.isArray(data.errors)) return {};

  const out = {};
  for (const e of data.errors) {
    if (e?.field && !out[e.field]) out[e.field] = e.message || "Invalid value";
  }
  return out;
}

export function useAdminUserCreate() {
  const { token } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const create = async (role, payload) => {
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res =
        role === "DOCTOR"
          ? await createDoctor(token, payload)
          : role === "RECEPTIONIST"
            ? await createReceptionist(token, payload)
            : await createStaff(token, { ...payload, role });
      setSuccess(res);
      return res;
    } catch (e) {
      setError(e);
      throw e;
    } finally {
      setIsLoading(false);
    }
  };

  return {
    create,
    isLoading,
    error,
    fieldErrors: mapFieldErrors(error),
    success,
    clearStatus: () => {
      setError(null);
      setSuccess(null);
    },
  };
}

