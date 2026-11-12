const { test, expect } = require("./fixtures");
const { PAGES } = require("./pages");

// Runs under the `tablet` project (768 px, the report's NFR usability 2); the narrower and wider widths are checked from the same file.
const WIDTHS = [375, 768, 1024];

for (const { role, path, name } of PAGES) {
  test(`${name} (${path}) does not scroll sideways at any common width`, async ({ as }) => {
    const page = await as(role);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await page.waitForLoadState("networkidle").catch(() => {});
      await expect(page.locator("main").first()).toBeVisible();
      const { scrollWidth, innerWidth, widest } = await page.evaluate(() => {
        const offenders = [...document.querySelectorAll("body *")]
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(el).position !== "fixed")
          .map((el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : ""}`);
        return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, widest: offenders.slice(0, 3).join(", ") };
      });
      expect(scrollWidth, `${name} at ${width}px overflows (wide elements: ${widest})`).toBeLessThanOrEqual(innerWidth);
      // the app shell clips sideways overflow inside <main>, so the document never widens: check main itself
      const clipped = await page.evaluate(() => {
        const main = document.querySelector("main");
        return main ? main.scrollWidth - main.clientWidth : 0;
      });
      expect(clipped, `${name} at ${width}px has content cut off inside the page area (${clipped}px)`).toBeLessThanOrEqual(1);
    }
  });
}
