const AxeBuilder = require("@axe-core/playwright").default;
const { test, expect } = require("./fixtures");
const { PAGES } = require("./pages");

// WCAG 2.1 A and AA rules. Serious and critical findings fail the test; the rest are listed in the report.
for (const { role, path, name } of PAGES) {
  test(`${name} (${path}) has no serious or critical accessibility violations`, async ({ as }) => {
    const page = await as(role);
    await page.goto(path);
    await page.waitForLoadState("networkidle").catch(() => {});
    await expect(page.locator("main").first()).toBeVisible();

    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const summary = (list) => list.map((v) => `${v.id} (${v.impact}): ${v.help} [${v.nodes.length}] e.g. ${v.nodes[0]?.target?.join(" ")}`);
    const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    const others = violations.filter((v) => !blocking.includes(v));
    if (others.length) test.info().annotations.push({ type: "minor/moderate", description: summary(others).join(" | ") });
    expect(summary(blocking), `${name}: serious or critical violations`).toEqual([]);
  });
}
