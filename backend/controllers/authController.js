const authService = require("../services/authService");
const sessionService = require("../services/sessionService");
const { verify } = require("../utils/jwt");

const login = async (req, res, next) => {
  try {
    const user = await authService.login(req.body.email, req.body.password, {
      ip: req.ip,
      onLocked: () => {
        res.locals.auditAction = "LOGIN_LOCKED";
      },
    });
    const { token, refreshToken } = await sessionService.createSession(user, {
      ip: req.ip,
      userAgent: req.get("user-agent"),
    });
    res.locals.auditUser = { id: user.id, role: user.role };
    res.json({ message: "Login successful", token, refreshToken, user });
  } catch (error) {
    next(error);
  }
};

const refresh = async (req, res, next) => {
  try {
    const { token, refreshToken, user } = await sessionService.refreshSession(req.body.refreshToken);
    res.locals.auditUser = { id: user.id, role: user.role };
    res.json({ token, refreshToken });
  } catch (error) {
    next(error);
  }
};

// Public and idempotent so a client with an expired access token can still end its session.
// Identifies the session by refresh token, or by a still-valid access token; always answers 200.
const logout = async (req, res, next) => {
  try {
    await sessionService.revokeByRefreshToken(req.body?.refreshToken);
    const header = req.headers.authorization;
    if (header?.startsWith("Bearer ")) {
      try {
        const { sid } = verify(header.slice(7));
        if (typeof sid === "string") await sessionService.revokeSession(sid);
      } catch {
        // expired or invalid access token: nothing more to revoke
      }
    }
    res.json({ message: "Signed out" });
  } catch (error) {
    next(error);
  }
};

// System admin creates a doctor user
const createDoctor = async (req, res, next) => {
  try {
    const user = await authService.createDoctorUser(req.body);
    res.status(201).json({
      message: "Doctor account created successfully",
      user,
    });
  } catch (error) {
    next(error);
  }
};

// System admin creates a receptionist user
const createReceptionist = async (req, res, next) => {
  try {
    const user = await authService.createReceptionistUser(req.body);
    res.status(201).json({
      message: "Receptionist account created successfully",
      user,
    });
  } catch (error) {
    next(error);
  }
};

// System admin creates a lab administrator, researcher or student
const createStaff = async (req, res, next) => {
  try {
    const user = await authService.createStaffUser(req.body);
    res.status(201).json({ message: "Account created successfully", user });
  } catch (error) {
    next(error);
  }
};

const patchMyDoctorAccount = async (req, res, next) => {
  try {
    const user = await authService.updateDoctorAccount(req.user.id, {
      fullName: req.body.fullName,
      phoneNumber: req.body.phoneNumber,
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
    });
    if (req.body.newPassword) {
      // a changed password signs every other device out
      await sessionService.revokeUserSessions(req.user.id, { exceptSessionId: req.sessionId });
    }
    res.json({ message: "Account updated successfully", user });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  login,
  refresh,
  logout,
  createDoctor,
  createReceptionist,
  createStaff,
  patchMyDoctorAccount,
};

