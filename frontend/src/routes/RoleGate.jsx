import { Navigate } from "react-router-dom";
import { useAuth } from "../features/auth/context/AuthContext";
import { ROLE_TO_DASHBOARD } from "../utils/routing";

export function RoleGate({ allow, children }) {
  const { user } = useAuth();
  const role = user?.role;

  if (!role) return <Navigate to="/login" replace />;

  if (!allow?.includes(role)) {
    return <Navigate to={ROLE_TO_DASHBOARD[role] || "/login"} replace />;
  }

  return children;
}

