import { describe, expect, test } from "vitest";
import { MANAGED_ROLES, roleLabel } from "./roles";

describe("managed roles", () => {
  test("covers every role the administrator can create, but not the administrator itself", () => {
    expect(MANAGED_ROLES.map((r) => r.value)).toEqual(["DOCTOR", "RECEPTIONIST", "LAB_ADMIN", "RESEARCHER", "STUDENT", "NURSE"]);
    expect(MANAGED_ROLES.map((r) => r.value)).not.toContain("SYSTEM_ADMIN");
  });

  test("readable labels, with an unexpected role shown as received", () => {
    expect(roleLabel("LAB_ADMIN")).toBe("Lab admin");
    expect(roleLabel("STUDENT")).toBe("Student");
    expect(roleLabel("NURSE")).toBe("Nurse");
    expect(roleLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
    expect(roleLabel(undefined)).toBe("");
  });
});
