import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";

vi.mock("../alerts/hooks/useUnreadAlertCount", () => ({ useUnreadAlertCount: () => 0, ALERT_POLL_INTERVAL_MS: 30000, ALERTS_CHANGED_EVENT: "x" }));

import { DoctorNavLinks } from "../../pages/doctor/dashboard/components/DoctorNavLinks";
import { ExplainabilityPanel } from "./components/ExplainabilityPanel";
import { CalculatorResult } from "./components/CalculatorResult";

describe("navigation icons", () => {
  test("are hidden from assistive technology so each link is announced by its label alone", () => {
    const { container } = render(
      <MemoryRouter>
        <DoctorNavLinks />
      </MemoryRouter>,
    );
    const svgs = [...container.querySelectorAll("svg")];
    expect(svgs.length).toBeGreaterThan(8);
    for (const svg of svgs) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole("link", { name: "Calculators" })).toBeInTheDocument();
  });
});

describe("explainability disclosure", () => {
  const explainability = {
    method: "m",
    inputsSent: [{ label: "Age", value: "50" }],
    inputsEmpty: [],
    notSent: [],
    recordedButNotSent: [],
    limitations: [],
  };

  test("shows a marker that it can be opened, which is not read out", () => {
    const { container } = render(<ExplainabilityPanel explainability={explainability} />);
    const summary = container.querySelector("summary");
    const marker = summary.querySelector('[aria-hidden="true"]');
    expect(marker).not.toBeNull();
    expect(marker.textContent).toBe("▸");
    expect(screen.getByText("How this result was produced")).toBeInTheDocument();
  });
});

describe("calculator result", () => {
  test("is no longer a live region itself (the page's always-present region announces it)", () => {
    render(<CalculatorResult result={{ value: 22.9, unit: "kg/m2", category: "Normal", interpretation: "ok", notes: [], basis: "WHO" }} />);
    expect(screen.getByRole("region", { name: "Result" })).not.toHaveAttribute("aria-live");
  });
});
