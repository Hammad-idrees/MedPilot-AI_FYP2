import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";

vi.mock("../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ user: { role: "SYSTEM_ADMIN", fullName: "Admin" }, logout: () => {}, token: "t" }) }));
vi.mock("../../../features/predictive/components/ClinicOverview", () => ({ ClinicOverview: () => <p>Overview body</p> }));

import { AdminClinicOverviewPage } from "./AdminClinicOverviewPage";
import { AppShell } from "../../../layouts/AppShell";

describe("administrator clinic overview", () => {
  test("shows the page with the aggregate-only explanation", () => {
    render(
      <MemoryRouter>
        <AdminClinicOverviewPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Clinic overview" })).toBeInTheDocument();
    expect(screen.getByText(/small groups are hidden and no patient is identified/)).toBeInTheDocument();
    expect(screen.getByText("Overview body")).toBeInTheDocument();
  });

  test("is linked from the administrator's sidebar", () => {
    render(
      <MemoryRouter>
        <AppShell>
          <span />
        </AppShell>
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("link", { name: "Clinic overview" })[0]).toHaveAttribute("href", "/admin/predictive-overview");
  });
});
