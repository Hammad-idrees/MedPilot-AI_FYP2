const { withoutPrismaDotenv } = require("./prismaEnvGuard");

// Prisma reads backend/.env on load and on construction; under test that must not leak into the run (see prismaEnvGuard).
const { PrismaClient } = withoutPrismaDotenv(() => require("@prisma/client"));
const { encryptionExtension } = require("./encryption/prismaEncryption");

// The raw client sees ciphertext. Only the migration scripts use it; everything else gets `prisma`,
// which encrypts and decrypts the configured columns transparently.
const basePrisma = withoutPrismaDotenv(() => new PrismaClient());
const prisma = basePrisma.$extends(encryptionExtension);

module.exports = prisma;
module.exports.basePrisma = basePrisma;
