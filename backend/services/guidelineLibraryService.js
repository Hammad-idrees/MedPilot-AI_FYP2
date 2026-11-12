// The guideline library: treatment guidelines that grow beyond the curated file. The AI drafts, MedPilot
// checks automatically, a doctor reviews and approves, and only then is a guideline used for patients.
//
//   DRAFT ──approve──> PUBLISHED ──retire──> RETIRED
//     └───reject───> REJECTED
//
// Every version is kept. A published version replaces any earlier published version of the same guideline,
// including a built-in one from data/treatmentGuidelines.js (so a doctor can review and correct those too).
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { ValidationError, NotFoundError, ConflictError, ForbiddenError } = require("../utils/errors");
const { GUIDELINES, REVIEW_STATUS } = require("../data/treatmentGuidelines");
const { describeCalculators } = require("../utils/calculators");
const { normaliseGuidelineContent, validateGuidelineContent, slugify } = require("../utils/guidelineValidation");
const treatmentAiService = require("./treatmentAiService");

const DEFAULT_REVIEW_MONTHS = 12;
const CACHE_MS = 60 * 1000;
const MIN_NOTE = 5;

const fmtDate = (d) => new Date(d).toISOString().slice(0, 10);

const reviewedStatus = (version) => ({
  reviewed: true,
  label: `Reviewed by Dr ${version.reviewedBy?.fullName ?? "unknown"} on ${fmtDate(version.reviewedAt)}`,
  message:
    `Approved by a clinician in MedPilot's guideline library (version ${version.version}).` +
    (version.reviewDueAt ? ` Due for re-review on ${fmtDate(version.reviewDueAt)}.` : "") +
    " Check doses, local resistance and your formulary before prescribing.",
  versionId: version.id,
  overdue: Boolean(version.reviewDueAt && new Date(version.reviewDueAt) < new Date()),
});

// ---- what treating doctors see ------------------------------------------------------------------------

let cache = null;
const invalidate = () => {
  cache = null;
};

async function publishedVersions() {
  if (cache && cache.expires > Date.now()) return cache.list;
  const rows = await prisma.guidelineVersion.findMany({
    where: { status: "PUBLISHED" },
    include: { reviewedBy: { select: { fullName: true } } },
    orderBy: { version: "desc" },
  });
  const list = rows.map((row) => ({ ...row.content, id: row.slug, reviewStatus: reviewedStatus(row) }));
  cache = { list, expires: Date.now() + CACHE_MS };
  return list;
}

/** Every guideline in use: published library versions, then the built-in ones they have not replaced. */
async function activeGuidelines() {
  const published = await publishedVersions();
  const replaced = new Set(published.map((g) => g.id));
  return [...published, ...GUIDELINES.filter((g) => !replaced.has(g.id)).map((g) => ({ ...g, reviewStatus: REVIEW_STATUS }))];
}

async function getActiveGuideline(id) {
  return (await activeGuidelines()).find((g) => g.id === id) ?? null;
}

// ---- the library itself (drafts and review) -----------------------------------------------------------

const userName = { select: { id: true, fullName: true } };
const versionInclude = { draftedBy: userName, reviewedBy: userName };

function summarise(v) {
  return {
    id: v.id,
    slug: v.slug,
    version: v.version,
    status: v.status,
    origin: v.origin,
    name: v.name,
    aiModel: v.aiModel,
    validation: { ok: v.validation?.ok ?? false, errors: v.validation?.errors?.length ?? 0, warnings: v.validation?.warnings?.length ?? 0 },
    draftedBy: v.draftedBy?.fullName ?? null,
    reviewedBy: v.reviewedBy?.fullName ?? null,
    reviewedAt: v.reviewedAt,
    reviewDueAt: v.reviewDueAt,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}

const detail = (v) => ({ ...summarise(v), content: v.content, validation: v.validation, requestNote: v.requestNote, reviewNote: v.reviewNote });

async function listLibrary() {
  const rows = await prisma.guidelineVersion.findMany({ include: versionInclude, orderBy: [{ updatedAt: "desc" }] });
  const builtIn = GUIDELINES.map(({ id, name, category }) => ({ id, name, category }));
  return { versions: rows.map(summarise), builtIn };
}

async function loadVersion(id) {
  const v = await prisma.guidelineVersion.findUnique({ where: { id: Number(id) }, include: versionInclude });
  if (!v) throw new NotFoundError("Guideline version not found");
  return v;
}

async function getVersion(id) {
  return { version: detail(await loadVersion(id)) };
}

async function validate(content) {
  const others = (await activeGuidelines()).filter((g) => g.id !== content.id);
  return validateGuidelineContent(content, { otherGuidelines: others, knownCalculators: describeCalculators().map((c) => c.id) });
}

async function nextVersionNumber(slug) {
  const last = await prisma.guidelineVersion.findFirst({ where: { slug }, orderBy: { version: "desc" }, select: { version: true } });
  return (last?.version ?? 0) + 1;
}

async function createVersion({ slug, origin, content, user, aiModel = null, requestNote = null }) {
  const normalised = normaliseGuidelineContent(content, { slug });
  const validation = await validate(normalised);
  const created = await prisma.guidelineVersion.create({
    data: {
      slug,
      version: await nextVersionNumber(slug),
      origin,
      name: normalised.name || slug,
      content: normalised,
      validation,
      aiModel,
      requestNote,
      draftedById: user.id,
    },
    include: versionInclude,
  });
  logger.info("Guideline draft created", { versionId: created.id, slug, origin, userId: user.id });
  return { version: detail(created) };
}

/** Way 3: the AI drafts a new guideline (or a new version of an existing one) for review. */
async function draftWithAi(user, { condition, sourceNotes }) {
  const { content, model } = await treatmentAiService.draftGuideline({ condition, sourceNotes });
  const slug = slugify(content.name || condition) || slugify(condition);
  if (!slug) throw new ValidationError("Could not derive an id for this guideline; give the condition a clearer name.");
  const requestNote = [`Condition: ${String(condition).trim()}`, sourceNotes ? `Source notes: ${String(sourceNotes).trim()}` : null].filter(Boolean).join("\n").slice(0, 5000);
  return createVersion({ slug, origin: "AI", content: { ...content, appliesTo: { ...content.appliesTo, sex: content.appliesTo?.sex === "ANY" ? undefined : content.appliesTo?.sex } }, user, aiModel: model, requestNote });
}

/** A new draft copied from the guideline in use (built-in or published), to correct or update it. */
async function reviseExisting(user, slug) {
  const current = await getActiveGuideline(slug);
  if (!current) throw new NotFoundError("Guideline not found");
  const openDraft = await prisma.guidelineVersion.findFirst({ where: { slug, status: "DRAFT" }, select: { id: true } });
  if (openDraft) throw new ConflictError("This guideline already has a draft under review. Edit that draft instead.", { versionId: openDraft.id });
  const { reviewStatus, ...content } = current;
  return createVersion({ slug, origin: "REVISION", content, user, requestNote: "Revision of the guideline in use." });
}

function assertDraft(v) {
  if (v.status !== "DRAFT") throw new ConflictError(`Only a draft can be changed; this version is ${v.status.toLowerCase()}.`);
}

async function updateDraft(user, id, { content }) {
  const v = await loadVersion(id);
  assertDraft(v);
  const normalised = normaliseGuidelineContent(content, { slug: v.slug });
  const validation = await validate(normalised);
  const updated = await prisma.guidelineVersion.update({
    where: { id: v.id },
    data: { content: normalised, name: normalised.name || v.name, validation },
    include: versionInclude,
  });
  logger.info("Guideline draft edited", { versionId: v.id, userId: user.id });
  return { version: detail(updated) };
}

/**
 * A doctor approves a draft. The checks are re-run on the final content: errors block it, and warnings
 * (drugs that cannot be safety-checked, for example) must be acknowledged explicitly.
 */
async function approve(user, id, { reviewNote, acknowledgeWarnings, reviewDueMonths }) {
  const v = await loadVersion(id);
  assertDraft(v);
  if (process.env.GUIDELINE_SEPARATE_REVIEWER === "true" && v.draftedById === user.id) {
    throw new ForbiddenError("A different doctor must review this guideline (the one who drafted it cannot approve it).");
  }
  const validation = await validate(v.content);
  if (!validation.ok) {
    await prisma.guidelineVersion.update({ where: { id: v.id }, data: { validation } });
    throw new ConflictError("The guideline fails the automatic checks. Fix the listed problems first.", { code: "CHECKS_FAILED", errors: validation.errors });
  }
  if (validation.warnings.length && acknowledgeWarnings !== true) {
    throw new ConflictError("Acknowledge the warnings before approving.", { code: "WARNINGS_NOT_ACKNOWLEDGED", warnings: validation.warnings });
  }
  const months = Number.isInteger(reviewDueMonths) && reviewDueMonths >= 1 && reviewDueMonths <= 36 ? reviewDueMonths : DEFAULT_REVIEW_MONTHS;
  const now = new Date();
  const due = new Date(now);
  due.setMonth(due.getMonth() + months);

  const [, published] = await prisma.$transaction([
    prisma.guidelineVersion.updateMany({ where: { slug: v.slug, status: "PUBLISHED" }, data: { status: "RETIRED" } }),
    prisma.guidelineVersion.update({
      where: { id: v.id },
      data: { status: "PUBLISHED", validation, reviewedById: user.id, reviewedAt: now, reviewNote: String(reviewNote ?? "").trim().slice(0, 2000) || null, reviewDueAt: due },
      include: versionInclude,
    }),
  ]);
  invalidate();
  logger.info("Guideline published", { versionId: v.id, slug: v.slug, reviewerId: user.id });
  return { version: detail(published) };
}

async function reject(user, id, { reviewNote }) {
  const v = await loadVersion(id);
  assertDraft(v);
  const note = String(reviewNote ?? "").trim();
  if (note.length < MIN_NOTE) throw new ValidationError("Say why the draft is rejected.");
  const updated = await prisma.guidelineVersion.update({
    where: { id: v.id },
    data: { status: "REJECTED", reviewedById: user.id, reviewedAt: new Date(), reviewNote: note.slice(0, 2000) },
    include: versionInclude,
  });
  logger.info("Guideline draft rejected", { versionId: v.id, reviewerId: user.id });
  return { version: detail(updated) };
}

/** Takes a published version out of use. A built-in guideline it replaced becomes active again. */
async function retire(user, id, { reviewNote }) {
  const v = await loadVersion(id);
  if (v.status !== "PUBLISHED") throw new ConflictError("Only a published guideline can be retired.");
  const note = String(reviewNote ?? "").trim();
  if (note.length < MIN_NOTE) throw new ValidationError("Say why the guideline is retired.");
  const updated = await prisma.guidelineVersion.update({
    where: { id: v.id },
    data: { status: "RETIRED", reviewNote: [v.reviewNote, `Retired: ${note}`].filter(Boolean).join("\n").slice(0, 2000) },
    include: versionInclude,
  });
  invalidate();
  logger.info("Guideline retired", { versionId: v.id, userId: user.id });
  return { version: detail(updated) };
}

module.exports = {
  activeGuidelines,
  getActiveGuideline,
  listLibrary,
  getVersion,
  draftWithAi,
  reviseExisting,
  updateDraft,
  approve,
  reject,
  retire,
  invalidate,
};
