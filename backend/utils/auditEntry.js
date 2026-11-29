// Pure helpers that turn a finished request into an audit row. Holds ids and route patterns only:
// never query strings, bodies or patient values.

const LOGIN_ROUTE = "/api/auth/login";
const MAX_USER_AGENT_LENGTH = 255;

const MAX_DB_INT = 2147483647; // audit id columns are 32-bit; a larger id would make the insert fail

const toId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= MAX_DB_INT ? n : null;
};

// Express resets req.baseUrl and req.params when an error leaves a router (denied requests), so both
// are rebuilt from the original URL: the matched route pattern's segments line up with the tail of the
// real path, and the rest is the mount prefix.
function resolveRoute(originalUrl = "", routePath) {
  const pathSegments = String(originalUrl).split("?")[0].split("/").filter(Boolean);
  const patternSegments = String(routePath).split("/").filter(Boolean);
  if (patternSegments.length > pathSegments.length) {
    return { route: String(routePath), params: {} };
  }
  const split = pathSegments.length - patternSegments.length;
  const params = {};
  patternSegments.forEach((segment, i) => {
    if (segment.startsWith(":")) params[segment.slice(1)] = pathSegments[split + i];
  });
  const prefix = pathSegments.slice(0, split).map((x) => `/${x}`).join("");
  return { route: `${prefix}/${patternSegments.join("/")}`.replace(/\/$/, "") || "/", params };
}

// "/api/medication-safety/prescriptions/:id/pdf" -> "medication-safety"
const entityOf = (route) => route.split("/").filter(Boolean)[1] || null;

const patientIdOf = ({ params, body, route }) => {
  if (params.patientId !== undefined) return toId(params.patientId);
  if (params.id !== undefined && /^\/api\/patients(\/|$)/.test(route)) return toId(params.id);
  if (params.id !== undefined && /\/patients\/:id/.test(route)) return toId(params.id);
  if (body && typeof body === "object") return toId(body.patientId);
  return null;
};

const actionOf = ({ method, route, status, override }) => {
  if (override) return override;
  if (route === LOGIN_ROUTE) return status < 400 ? "LOGIN_SUCCESS" : "LOGIN_FAILED";
  if (status === 401 || status === 403) return "DENIED";
  return method === "GET" || method === "HEAD" ? "READ" : "WRITE";
};

/**
 * @returns the AuditLog data object, or null when the request is not worth recording.
 */
function buildAuditEntry({
  method,
  originalUrl,
  routePath,
  body,
  status,
  user,
  ip,
  userAgent,
  override,
}) {
  let route;
  let params;
  if (routePath !== undefined) {
    ({ route, params } = resolveRoute(originalUrl, routePath));
  } else if (status === 401 || status === 403) {
    // Turned away by a router-level guard before any route matched: still worth recording. Numeric
    // segments are masked so the row holds a pattern, not ids typed by the caller.
    route = `/${String(originalUrl).split("?")[0].split("/").filter(Boolean).map((s) => (/^\d+$/.test(s) ? ":id" : s.slice(0, 40))).join("/")}`;
    params = {};
  } else {
    return null; // nothing matched (404): the rate limiter handles scanners
  }
  if (route === "/api/health" || route.startsWith("/api/health/")) return null; // monitors poll these often

  const action = actionOf({ method, route, status, override });
  const patientId = patientIdOf({ params, body, route });
  const entityId = params.id !== undefined ? toId(params.id) : null;

  return {
    userId: user?.id ?? null,
    userRole: user?.role ?? null,
    action,
    method,
    route,
    statusCode: status,
    entity: entityOf(route),
    entityId,
    patientId,
    ip: ip ? String(ip).slice(0, 64) : null,
    userAgent: userAgent ? String(userAgent).slice(0, MAX_USER_AGENT_LENGTH) : null,
  };
}

module.exports = { buildAuditEntry, LOGIN_ROUTE };
