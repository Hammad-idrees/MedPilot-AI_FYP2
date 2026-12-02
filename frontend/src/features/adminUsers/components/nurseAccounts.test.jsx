import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const createSpy = vi.fn();
const adminState = { users: [], isLoading: false, error: null };
const setDoctors = vi.fn();

vi.mock("../hooks/useAdminUserCreate", () => ({
  useAdminUserCreate: () => ({ create: createSpy, isLoading: false, error: null, fieldErrors: {}, success: null, clearStatus: vi.fn() }),
}));
vi.mock("../hooks/useAdminUsers", () => ({ useAdminUsers: () => adminState }));
vi.mock("../../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("../services/adminUsersService", () => ({ adminSetNurseDoctors: (...args) => setDoctors(...args) }));

import { CreateUserCard } from "./CreateUserCard";
import { NurseDoctorsEditor } from "./NurseDoctorsEditor";
import { roleLabel } from "../roles";
import { roleMeta } from "../roleMeta";
import { getDashboardPathForRole } from "../../../utils/routing";

const doctors = [
  { id: 11, fullName: "Dr Ayesha", doctorProfile: { specialization: "Cardiology" } },
  { id: 12, fullName: "Dr Bilal", doctorProfile: { specialization: "Endocrinology" } },
];

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  createSpy.mockReset();
  setDoctors.mockReset();
  Object.assign(adminState, { users: doctors, isLoading: false, error: null });
});

describe("nurse accounts", () => {
  test("a nurse is a managed role with its own label, colours and landing page", () => {
    expect(roleLabel("NURSE")).toBe("Nurse");
    expect(roleMeta("NURSE").label).toBe("Nurse");
    expect(getDashboardPathForRole("NURSE")).toBe("/dashboard/nurse");
  });

  describe("create card", () => {
    const fillAccount = () => {
      fill(/Full name/, "Nida Nurse");
      fill(/Email/, "nida@clinic.test");
      fill(/Password/, "Password123!");
      fill(/Phone/, "0300");
      fill(/Hospital/, "City General");
    };

    test("lists the doctors to choose from, and keeps Create disabled until one is chosen", () => {
      render(<CreateUserCard role="NURSE" />);
      fillAccount();
      expect(screen.getByLabelText(/Dr Ayesha/)).toBeInTheDocument();
      expect(screen.getByLabelText(/Dr Bilal/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Create/ })).toBeDisabled();

      fireEvent.click(screen.getByLabelText(/Dr Bilal/));
      expect(screen.getByRole("button", { name: /Create/ })).toBeEnabled();
    });

    test("sends the chosen doctors with the account", async () => {
      createSpy.mockResolvedValue({ user: { email: "nida@clinic.test", role: "NURSE" } });
      render(<CreateUserCard role="NURSE" />);
      fillAccount();
      fireEvent.click(screen.getByLabelText(/Dr Ayesha/));
      fireEvent.click(screen.getByLabelText(/Dr Bilal/));
      fireEvent.click(screen.getByLabelText(/Dr Ayesha/));
      fireEvent.click(screen.getByRole("button", { name: /Create/ }));

      await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
      expect(createSpy).toHaveBeenCalledWith("NURSE", expect.objectContaining({ email: "nida@clinic.test", doctorIds: [12] }));
    });

    test("says so when there is no doctor to link yet", () => {
      adminState.users = [];
      render(<CreateUserCard role="NURSE" />);
      expect(screen.getByText(/no doctor accounts yet/i)).toBeInTheDocument();
    });

    test("the other roles have no doctor picker", () => {
      render(<CreateUserCard role="RECEPTIONIST" />);
      expect(screen.queryByText(/Doctors this nurse works for/)).not.toBeInTheDocument();
    });
  });

  describe("changing a nurse's doctors", () => {
    const nurse = { id: 5, fullName: "Nida", nurseLinks: [{ doctor: { id: 11, fullName: "Dr Ayesha" } }] };

    test("starts from the stored doctors and saves the new set", async () => {
      setDoctors.mockResolvedValue({});
      const onSaved = vi.fn();
      render(<NurseDoctorsEditor nurse={nurse} onSaved={onSaved} />);
      expect(screen.getByLabelText(/Dr Ayesha/)).toBeChecked();
      expect(screen.getByLabelText(/Dr Bilal/)).not.toBeChecked();

      fireEvent.click(screen.getByLabelText(/Dr Bilal/));
      fireEvent.click(screen.getByRole("button", { name: "Save doctors" }));

      await waitFor(() => expect(setDoctors).toHaveBeenCalledWith("t", 5, [11, 12]));
      expect(await screen.findByText("Saved")).toBeInTheDocument();
      expect(onSaved).toHaveBeenCalled();
    });

    test("cannot be saved with no doctor chosen", () => {
      render(<NurseDoctorsEditor nurse={nurse} />);
      fireEvent.click(screen.getByLabelText(/Dr Ayesha/));
      expect(screen.getByRole("button", { name: "Save doctors" })).toBeDisabled();
    });

    test("shows the server's reason when the save is refused", async () => {
      setDoctors.mockRejectedValue({ message: "Bad Request", data: { errors: [{ message: "Every doctor chosen for a nurse must be an existing doctor account" }] } });
      render(<NurseDoctorsEditor nurse={nurse} />);
      fireEvent.click(screen.getByRole("button", { name: "Save doctors" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(/existing doctor account/);
    });
  });
});
