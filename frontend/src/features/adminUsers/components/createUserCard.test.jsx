import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

vi.mock("../hooks/useAdminUserCreate", () => ({
  useAdminUserCreate: () => ({ create: vi.fn(), isLoading: false, error: null, fieldErrors: {}, success: null, clearStatus: vi.fn() }),
}));

import { CreateUserCard } from "./CreateUserCard";

describe("CreateUserCard", () => {
  test("two cards on one page do not share input ids, so each label belongs to its own card's field", () => {
    const { container } = render(
      <>
        <CreateUserCard role="DOCTOR" />
        <CreateUserCard role="RECEPTIONIST" />
      </>,
    );
    const ids = [...container.querySelectorAll("input[id]")].map((input) => input.id);
    expect(new Set(ids).size).toBe(ids.length);

    const [firstDoctorName, firstReceptionistName] = screen.getAllByLabelText(/Full name/);
    expect(firstDoctorName).not.toBe(firstReceptionistName);
    expect(firstDoctorName.closest("form")).not.toBe(firstReceptionistName.closest("form"));
  });
});
