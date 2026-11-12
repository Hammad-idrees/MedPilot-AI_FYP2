const library = require("../services/guidelineLibraryService");

const wrap = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json(await fn(req));
  } catch (error) {
    next(error);
  }
};

module.exports = {
  list: wrap(() => library.listLibrary()),
  get: wrap((req) => library.getVersion(req.params.id)),
  draftWithAi: wrap((req) => library.draftWithAi(req.user, req.body), 201),
  revise: wrap((req) => library.reviseExisting(req.user, req.params.slug), 201),
  update: wrap((req) => library.updateDraft(req.user, req.params.id, req.body)),
  approve: wrap((req) => library.approve(req.user, req.params.id, req.body)),
  reject: wrap((req) => library.reject(req.user, req.params.id, req.body)),
  retire: wrap((req) => library.retire(req.user, req.params.id, req.body)),
};
