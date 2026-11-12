import { describe, expect, test } from "vitest";
import { roleMeta } from "./roleMeta";

describe("roleMeta", () => {
  test.each([
    ["DOCTOR", "Doctor"],
    ["RECEPTIONIST", "Receptionist"],
    ["LAB_ADMIN", "Lab admin"],
    ["RESEARCHER", "Researcher"],
    ["STUDENT", "Student"],
    ["SYSTEM_ADMIN", "System admin"],
  ])("%s is labelled %s", (role, label) => {
    expect(roleMeta(role).label).toBe(label);
  });

  test("an unknown role is shown as received, never as a doctor", () => {
    expect(roleMeta("AUDITOR").label).toBe("AUDITOR");
    expect(roleMeta(undefined).label).toBe("No role");
    expect(roleMeta("AUDITOR").grad).toBeTruthy();
  });
});
