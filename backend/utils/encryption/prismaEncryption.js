const { withoutPrismaDotenv } = require("../prismaEnvGuard");

// loading Prisma reads backend/.env; under test that must not leak into the run (see utils/prismaEnvGuard.js)
const { Prisma } = withoutPrismaDotenv(() => require("@prisma/client"));
const { encryptString, decryptString, blindIndex } = require("./fieldCrypto");
const { ENCRYPTED_FIELDS, BLIND_INDEXES } = require("./encryptedFields");

// Prisma client extension: encrypts configured columns on the way in, decrypts on the way out, and
// turns lookups on CNIC / phone into lookups on their blind-index columns. Service code keeps
// reading and writing plain values. Anything that cannot work on ciphertext (searching or sorting by
// an encrypted column) throws instead of silently returning wrong rows.

const models = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const relationTarget = (modelName, key) => {
  const field = models.get(modelName)?.fields.find((f) => f.name === key);
  return field?.kind === "object" ? field.type : null;
};

const isEncryptedField = (model, key) => ENCRYPTED_FIELDS[model]?.includes(key) ?? false;
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);
const hashColumns = (model) => Object.values(BLIND_INDEXES[model] ?? {}).map((b) => b.column);
const ctx = (model, field) => `${model}.${field}`;

// ---- writes ---------------------------------------------------------------------------------

const NESTED_WRITE_KEYS = ["create", "createMany", "update", "updateMany", "upsert", "connectOrCreate"];

function encryptScalar(model, key, value) {
  // update can wrap the value: { set: "x" }
  if (isPlainObject(value) && "set" in value) return { ...value, set: encryptScalar(model, key, value.set) };
  return typeof value === "string" ? encryptString(value, ctx(model, key)) : value;
}

function transformNested(target, op, value) {
  const each = (v, fn) => (Array.isArray(v) ? v.map(fn) : fn(v));
  switch (op) {
    case "create":
      return each(value, (v) => encryptData(target, v));
    case "createMany":
      return { ...value, data: each(value.data, (v) => encryptData(target, v)) };
    case "update":
      return each(value, (v) => (isPlainObject(v) && "data" in v ? { ...v, data: encryptData(target, v.data) } : encryptData(target, v)));
    case "updateMany":
      return each(value, (v) => ({ ...v, data: encryptData(target, v.data) }));
    case "upsert":
      return each(value, (v) => ({ ...v, create: encryptData(target, v.create), update: encryptData(target, v.update) }));
    case "connectOrCreate":
      return each(value, (v) => ({ ...v, create: encryptData(target, v.create) }));
    default:
      return value;
  }
}

function encryptData(model, data) {
  if (!isPlainObject(data)) return data;
  const out = {};
  for (const [key, value] of Object.entries(data)) {
    const target = relationTarget(model, key);
    if (target && isPlainObject(value)) {
      out[key] = Object.fromEntries(
        Object.entries(value).map(([op, v]) => [op, NESTED_WRITE_KEYS.includes(op) ? transformNested(target, op, v) : v]),
      );
    } else if (isEncryptedField(model, key)) {
      out[key] = encryptScalar(model, key, value);
    } else {
      out[key] = value;
    }
  }
  for (const [field, { column, label, normalize }] of Object.entries(BLIND_INDEXES[model] ?? {})) {
    if (!(field in data)) continue;
    const raw = isPlainObject(data[field]) && "set" in data[field] ? data[field].set : data[field];
    if (raw === null) out[column] = null;
    else if (typeof raw === "string") out[column] = normalize(raw) ? blindIndex(label, normalize(raw)) : null;
  }
  return out;
}

// ---- where / orderBy ----------------------------------------------------------------------------

const refuse = (model, key, what) => {
  throw new Error(`Cannot ${what} ${model}.${key}: it is stored encrypted. Filter or sort in application code instead.`);
};

function rewriteBlindIndexFilter(model, key, value) {
  const { column, label, normalize } = BLIND_INDEXES[model][key];
  const hash = (v) => (typeof v === "string" && normalize(v) ? blindIndex(label, normalize(v)) : refuse(model, key, "search by value of"));
  if (typeof value === "string") return [column, hash(value)];
  if (isPlainObject(value) && Object.keys(value).length === 1) {
    if ("equals" in value) return [column, hash(value.equals)];
    if ("in" in value) return [column, { in: value.in.map(hash) }];
  }
  return refuse(model, key, "use this filter on");
}

function rewriteWhere(model, where) {
  if (Array.isArray(where)) return where.map((w) => rewriteWhere(model, w));
  if (!isPlainObject(where)) return where;
  const out = {};
  for (const [key, value] of Object.entries(where)) {
    if (key === "AND" || key === "OR" || key === "NOT") {
      out[key] = rewriteWhere(model, value);
      continue;
    }
    if (BLIND_INDEXES[model]?.[key]) {
      const [column, rewritten] = rewriteBlindIndexFilter(model, key, value);
      out[column] = rewritten;
      continue;
    }
    if (isEncryptedField(model, key)) {
      const nullCheck = value === null || (isPlainObject(value) && Object.keys(value).length === 1 && (value.equals === null || value.not === null));
      if (!nullCheck) refuse(model, key, "filter on");
      out[key] = value;
      continue;
    }
    const target = relationTarget(model, key);
    if (target && isPlainObject(value)) {
      const relationalKeys = ["some", "every", "none", "is", "isNot"];
      out[key] = Object.keys(value).some((k) => relationalKeys.includes(k))
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, relationalKeys.includes(k) ? rewriteWhere(target, v) : v]))
        : rewriteWhere(target, value);
      continue;
    }
    out[key] = value;
  }
  return out;
}

function assertSortable(model, orderBy) {
  if (Array.isArray(orderBy)) return orderBy.forEach((o) => assertSortable(model, o));
  if (!isPlainObject(orderBy)) return;
  for (const [key, value] of Object.entries(orderBy)) {
    if (isEncryptedField(model, key)) refuse(model, key, "sort by");
    const target = relationTarget(model, key);
    if (target) assertSortable(target, value);
  }
}

// where / orderBy also appear inside select and include, for filtered relations
function rewriteArgs(model, args) {
  if (!isPlainObject(args)) return args;
  const out = { ...args };
  if ("where" in out) out.where = rewriteWhere(model, out.where);
  if ("cursor" in out) out.cursor = rewriteWhere(model, out.cursor);
  if ("orderBy" in out) assertSortable(model, out.orderBy);
  for (const tree of ["select", "include"]) {
    if (!isPlainObject(out[tree])) continue;
    out[tree] = Object.fromEntries(
      Object.entries(out[tree]).map(([key, value]) => {
        const target = relationTarget(model, key);
        return [key, target && isPlainObject(value) ? rewriteArgs(target, value) : value];
      }),
    );
  }
  return out;
}

// ---- reads ----------------------------------------------------------------------------------

function decryptResult(model, result) {
  if (Array.isArray(result)) return result.map((r) => decryptResult(model, r));
  if (!isPlainObject(result)) return result;
  const hidden = hashColumns(model);
  const out = {};
  for (const [key, value] of Object.entries(result)) {
    if (hidden.includes(key)) continue; // blind-index hashes never leave the data layer
    const target = relationTarget(model, key);
    if (target) out[key] = decryptResult(target, value);
    else if (isEncryptedField(model, key) && typeof value === "string") out[key] = decryptString(value, ctx(model, key));
    else out[key] = value;
  }
  return out;
}

const WRITE_OPERATIONS = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert"]);

const encryptionExtension = Prisma.defineExtension({
  name: "field-encryption",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        let next = rewriteArgs(model, args);
        if (WRITE_OPERATIONS.has(operation) && next) {
          next = { ...next };
          if ("data" in next) {
            next.data =
              operation === "createMany" || operation === "createManyAndReturn"
                ? [].concat(next.data).map((d) => encryptData(model, d))
                : encryptData(model, next.data);
          }
          if (operation === "upsert") {
            next.create = encryptData(model, next.create);
            next.update = encryptData(model, next.update);
          }
        }
        return decryptResult(model, await query(next));
      },
    },
  },
});

module.exports = { encryptionExtension, encryptData, rewriteWhere, decryptResult };
