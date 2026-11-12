import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { adminDeleteUser, adminUpdateUser } from "../services/adminUsersService";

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

export function useAdminUserUpdate() {
  const { token } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const update = async (userId, payload) => {
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await adminUpdateUser(token, userId, payload);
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
    update,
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

export function useAdminUserDelete() {
  const { token } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const remove = async (userId) => {
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await adminDeleteUser(token, userId);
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
    remove,
    isLoading,
    error,
    success,
    clearStatus: () => {
      setError(null);
      setSuccess(null);
    },
  };
}

