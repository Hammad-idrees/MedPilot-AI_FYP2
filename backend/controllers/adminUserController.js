const adminUserService = require("../services/adminUserService");

const listUsers = async (req, res, next) => {
  try {
    const role = req.query.role;
    const users = await adminUserService.listUsers({ role });
    res.json({ users });
  } catch (error) {
    next(error);
  }
};

const getUserById = async (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    const user = await adminUserService.getUserById(userId);
    res.json({ user });
  } catch (error) {
    next(error);
  }
};

const setNurseDoctors = async (req, res, next) => {
  try {
    const user = await adminUserService.setNurseDoctors(Number(req.params.id), req.body.doctorIds);
    res.json({ message: "Nurse's doctors updated", user });
  } catch (error) {
    next(error);
  }
};

const updateUser = async (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    const user = await adminUserService.updateUser(userId, req.body);
    res.json({ message: "User updated successfully", user });
  } catch (error) {
    next(error);
  }
};

const deleteUser = async (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    await adminUserService.deleteUser(userId);
    res.json({ message: "User deleted successfully" });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listUsers,
  getUserById,
  updateUser,
  setNurseDoctors,
  deleteUser,
};

