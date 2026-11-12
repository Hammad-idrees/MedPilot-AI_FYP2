const crypto = require("crypto");
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { sign } = require("../utils/jwt");
const { authConfig } = require("../utils/authConfig");
const { UnauthorizedError } = require("../utils/errors");

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");
const newRefreshToken = () => crypto.randomBytes(48).toString("base64url");
const expiryFromNow = () => new Date(Date.now() + authConfig.refreshTokenTtlSeconds() * 1000);

const signAccessToken = (user, sessionId) =>
  sign(
    { userId: user.id, role: user.role, email: user.email, sid: sessionId },
    { expiresIn: authConfig.accessTokenTtlSeconds() },
  );

/** Start a session for a user who has just proved their password. */
async function createSession(user, { ip, userAgent } = {}) {
  const refreshToken = newRefreshToken();
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      refreshHash: hashToken(refreshToken),
      expiresAt: expiryFromNow(),
      ip: ip ? String(ip).slice(0, 64) : null,
      userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
    },
  });
  return { token: signAccessToken(user, session.id), refreshToken };
}

/**
 * Exchange a refresh token for a new access token and a new refresh token.
 * A token that was already rotated away is treated as stolen: the whole session is revoked.
 */
async function refreshSession(refreshToken) {
  const invalid = () => new UnauthorizedError("Session expired. Please sign in again.");
  if (typeof refreshToken !== "string" || refreshToken.length < 20 || refreshToken.length > 200) {
    throw invalid();
  }

  const hash = hashToken(refreshToken);
  const session = await prisma.session.findFirst({
    where: { OR: [{ refreshHash: hash }, { previousHash: hash }] },
    include: { user: { select: { id: true, email: true, role: true } } },
  });
  if (!session || session.revokedAt) throw invalid();

  if (session.previousHash === hash) {
    // Within a few seconds of the rotation this is almost certainly a second tab or a lost response:
    // refuse, but leave the session alone (the other holder has the new token).
    if (Date.now() - session.lastUsedAt.getTime() < authConfig.refreshGraceSeconds() * 1000) throw invalid();
    await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    logger.warn("Refresh token reuse detected; session revoked", {
      sessionId: session.id,
      userId: session.userId,
    });
    throw invalid();
  }

  if (session.expiresAt <= new Date()) throw invalid();
  const absoluteEnd = session.createdAt.getTime() + authConfig.sessionAbsoluteTtlSeconds() * 1000;
  if (absoluteEnd <= Date.now()) throw invalid();

  const next = newRefreshToken();
  // compare-and-set on the old hash so two concurrent refreshes cannot both succeed
  const { count } = await prisma.session.updateMany({
    where: { id: session.id, refreshHash: hash, revokedAt: null },
    data: {
      refreshHash: hashToken(next),
      previousHash: hash,
      expiresAt: new Date(Math.min(Date.now() + authConfig.refreshTokenTtlSeconds() * 1000, absoluteEnd)),
      lastUsedAt: new Date(),
    },
  });
  if (count !== 1) throw invalid();

  return { token: signAccessToken(session.user, session.id), refreshToken: next, user: session.user };
}

async function revokeSession(sessionId) {
  await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Revoke the session a refresh token belongs to (current or just-rotated). Unknown tokens are ignored. */
async function revokeByRefreshToken(refreshToken) {
  if (typeof refreshToken !== "string" || refreshToken.length < 20 || refreshToken.length > 200) return;
  const hash = hashToken(refreshToken);
  await prisma.session.updateMany({
    where: { OR: [{ refreshHash: hash }, { previousHash: hash }], revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Sign out everywhere, optionally keeping the current session (used after a password change). */
async function revokeUserSessions(userId, { exceptSessionId } = {}) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() },
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Delete sessions and login-failure rows nobody can use any more. */
async function purgeStaleSessions() {
  const now = Date.now();
  await prisma.session.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date(now - DAY_MS) } }, { revokedAt: { lt: new Date(now - 7 * DAY_MS) } }] },
  });
  await prisma.loginFailure.deleteMany({ where: { updatedAt: { lt: new Date(now - DAY_MS) }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: new Date() } }] } });
}

module.exports = {
  purgeStaleSessions,
  createSession,
  refreshSession,
  revokeSession,
  revokeByRefreshToken,
  revokeUserSessions,
  hashToken,
};
