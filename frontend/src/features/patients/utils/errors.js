export function mapFieldErrors(apiError) {
  const data = apiError?.data;
  if (!data || typeof data !== "object") return {};
  if (!Array.isArray(data.errors)) return {};

  const out = {};
  for (const e of data.errors) {
    if (e?.field && !out[e.field]) out[e.field] = e.message || "Invalid value";
  }
  return out;
}

