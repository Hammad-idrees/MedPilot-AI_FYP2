// Integration tests sign in by creating a real Session row, exactly like the login flow does.
async function tokenFor(prisma, userId) {
  const { sign } = require("../../utils/jwt");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, email: true } });
  const session = await prisma.session.create({
    data: {
      userId,
      refreshHash: `test-${userId}-${Math.random().toString(36).slice(2)}`,
      expiresAt: new Date(Date.now() + 3600 * 1000),
    },
  });
  return sign({ userId: user.id, role: user.role, email: user.email, sid: session.id });
}

module.exports = { tokenFor };
