const prisma = require("../utils/prisma");
const { verify } = require("../utils/jwt");
const { UnauthorizedError, ForbiddenError } = require("../utils/errors");

/**
 * Require a valid JWT. Sets req.user from the database (id, email, role, etc.).
 */
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      throw new UnauthorizedError("Authentication required");
    }
    const token = header.slice(7);
    const payload = verify(token);

    // A token without a session id predates sessions and cannot be revoked, so it is refused.
    if (typeof payload.sid !== "string") {
      throw new UnauthorizedError("Invalid or expired token");
    }

    const session = await prisma.session.findUnique({
      where: { id: payload.sid },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
            phoneNumber: true,
            hospital: true,
          },
        },
      },
    });

    if (!session || session.revokedAt || session.userId !== payload.userId) {
      throw new UnauthorizedError("Invalid or expired token");
    }

    req.user = session.user;
    req.sessionId = session.id;
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Require that the authenticated user is a system admin.
 * Must be used after requireAuth.
 */
function requireSystemAdmin(req, res, next) {
  if (req.user?.role !== "SYSTEM_ADMIN") {
    return next(new ForbiddenError("System admin access required"));
  }
  next();
}

function requireRoles(roles) {
  return (req, res, next) => {
    if (!req.user?.role) {
      return next(new UnauthorizedError("Authentication required"));
    }
    if (!roles.includes(req.user.role)) {
      return next(new ForbiddenError("Access denied"));
    }
    next();
  };
}

module.exports = { requireAuth, requireSystemAdmin, requireRoles };
