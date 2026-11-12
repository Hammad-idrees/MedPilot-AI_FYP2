import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { httpRequest, HttpError } from "./httpClient";
import { authStorage, SESSION_EXPIRED_EVENT, TOKENS_UPDATED_EVENT } from "../features/auth/utils/authStorage";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const callsTo = (fetchMock, suffix) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(suffix));
const bearerOf = (call) => call[1].headers.Authorization;

describe("httpRequest token refresh", () => {
  let fetchMock;
  let expired;
  let renewed;

  beforeEach(() => {
    localStorage.clear();
    authStorage.setToken("old-access");
    authStorage.setRefreshToken("old-refresh-token-0123456789");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expired = vi.fn();
    renewed = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    window.addEventListener(TOKENS_UPDATED_EVENT, renewed);
  });

  afterEach(() => {
    window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    window.removeEventListener(TOKENS_UPDATED_EVENT, renewed);
    vi.unstubAllGlobals();
  });

  test("sends the bearer token and returns the data", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }));
    await expect(httpRequest("/patients/my", { token: "old-access" })).resolves.toEqual({ ok: true });
    expect(bearerOf(fetchMock.mock.calls[0])).toBe("Bearer old-access");
  });

  test("on 401 it refreshes once, stores the new pair and retries with the new token", async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { message: "Invalid or expired token" }))
      .mockResolvedValueOnce(json(200, { token: "new-access", refreshToken: "new-refresh-token-0123456789" }))
      .mockResolvedValueOnce(json(200, { patients: [] }));

    await expect(httpRequest("/patients/my", { token: "old-access" })).resolves.toEqual({ patients: [] });

    expect(JSON.parse(callsTo(fetchMock, "/auth/refresh")[0][1].body)).toEqual({ refreshToken: "old-refresh-token-0123456789" });
    expect(bearerOf(fetchMock.mock.calls[2])).toBe("Bearer new-access");
    expect(authStorage.getToken()).toBe("new-access");
    expect(authStorage.getRefreshToken()).toBe("new-refresh-token-0123456789");
    expect(renewed).toHaveBeenCalledTimes(1);
    expect(expired).not.toHaveBeenCalled();
  });

  test("concurrent 401s share a single refresh", async () => {
    let refreshCalls = 0;
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith("/auth/refresh")) {
        refreshCalls += 1;
        return json(200, { token: "new-access", refreshToken: "new-refresh-token-0123456789" });
      }
      return init.headers.Authorization === "Bearer new-access" ? json(200, { ok: true }) : json(401, { message: "expired" });
    });

    const results = await Promise.all([
      httpRequest("/a", { token: "old-access" }),
      httpRequest("/b", { token: "old-access" }),
      httpRequest("/c", { token: "old-access" }),
    ]);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(refreshCalls).toBe(1);
  });

  test("a rejected refresh ends the session and surfaces the 401", async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { message: "Invalid or expired token" }))
      .mockResolvedValueOnce(json(401, { message: "Session expired. Please sign in again." }));

    const error = await httpRequest("/patients/my", { token: "old-access" }).catch((e) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error.status).toBe(401);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  test("no stored refresh token means the session is over", async () => {
    authStorage.setRefreshToken(null);
    fetchMock.mockResolvedValueOnce(json(401, { message: "expired" }));
    await expect(httpRequest("/patients/my", { token: "old-access" })).rejects.toMatchObject({ status: 401 });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("an unreachable server during refresh does not sign the user out", async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { message: "expired" }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(httpRequest("/patients/my", { token: "old-access" })).rejects.toMatchObject({ status: 401 });
    expect(expired).not.toHaveBeenCalled();
    expect(authStorage.getRefreshToken()).toBe("old-refresh-token-0123456789");
  });

  test("a rate-limited or failing refresh does not sign the user out either", async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(429, { message: "slow down" }));
    await expect(httpRequest("/x", { token: "old-access" })).rejects.toMatchObject({ status: 401 });
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(503, {}));
    await expect(httpRequest("/x", { token: "old-access" })).rejects.toMatchObject({ status: 401 });
    expect(expired).not.toHaveBeenCalled();
  });

  test("requests without a token never trigger a refresh (wrong password at login)", async () => {
    fetchMock.mockResolvedValueOnce(json(401, { message: "Invalid email or password" }));
    await expect(httpRequest("/auth/login", { method: "POST", body: { email: "a@b.c", password: "x" } })).rejects.toMatchObject({
      status: 401,
      message: "Invalid email or password",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(expired).not.toHaveBeenCalled();
  });

  test("other errors pass through untouched", async () => {
    fetchMock.mockResolvedValueOnce(json(403, { message: "Access denied" }));
    await expect(httpRequest("/x", { token: "old-access" })).rejects.toMatchObject({ status: 403, message: "Access denied" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a newer token in storage wins over the stale one the caller holds", async () => {
    authStorage.setToken("fresh-access");
    fetchMock.mockResolvedValueOnce(json(200, {}));
    await httpRequest("/x", { token: "stale-access" });
    expect(bearerOf(fetchMock.mock.calls[0])).toBe("Bearer fresh-access");
  });
});

describe("httpRequest with several tabs", () => {
  test("a refresh rejected because another tab already rotated the token retries instead of logging out", async () => {
    localStorage.clear();
    authStorage.setToken("old-access");
    authStorage.setRefreshToken("old-refresh-token-0123456789");
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    const fetchMock = vi.fn(async (url, init) => {
      if (String(url).endsWith("/auth/refresh")) {
        // the other tab wins the race and stores its new pair before our rejection arrives
        authStorage.setToken("tab2-access");
        authStorage.setRefreshToken("tab2-refresh-token-0123456789");
        return json(401, { message: "Session expired. Please sign in again." });
      }
      return init.headers.Authorization === "Bearer tab2-access" ? json(200, { ok: true }) : json(401, {});
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(httpRequest("/x", { token: "old-access" })).resolves.toEqual({ ok: true });
    expect(expired).not.toHaveBeenCalled();
    window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    vi.unstubAllGlobals();
  });
});
