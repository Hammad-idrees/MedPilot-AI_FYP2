import "@testing-library/jest-dom/vitest";

import { configure } from "@testing-library/react";

// findBy*/waitFor give up after 1 second by default. With many jsdom files rendering heavy pages in parallel that
// is occasionally too short, which shows up as a different single failure on each run.
configure({ asyncUtilTimeout: 10000 });
