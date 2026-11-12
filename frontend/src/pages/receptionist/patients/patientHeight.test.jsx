import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

const submitCreate = vi.fn();
const submitUpdate = vi.fn();
const loadPatient = vi.fn();

vi.mock("../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ user: { fullName: "Rec" }, logout: vi.fn() }) }));
vi.mock("../dashboard/components/ReceptionistTopNavbar", () => ({ ReceptionistTopNavbar: () => null }));
vi.mock("../../../features/patients/hooks/useCreatePatient", () => ({
  useCreatePatient: () => ({ submit: submitCreate, isLoading: false, error: null, fieldErrors: {}, success: null, clearStatus: vi.fn() }),
}));
vi.mock("../../../features/patients/hooks/useUpdatePatient", () => ({
  useUpdatePatient: () => ({
    load: loadPatient,
    submit: submitUpdate,
    isFetching: false,
    isLoading: false,
    error: null,
    fieldErrors: {},
    success: null,
    clearStatus: vi.fn(),
  }),
}));

import { ReceptionistCreatePatientPage } from "./ReceptionistCreatePatientPage";
import { ReceptionistEditPatientPage } from "./ReceptionistEditPatientPage";

beforeEach(() => vi.clearAllMocks());

const fill = (label, value) => fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });

describe("registering a patient with a height", () => {
  const renderCreate = () =>
    render(
      <MemoryRouter>
        <ReceptionistCreatePatientPage />
      </MemoryRouter>,
    );

  const fillRequired = () => {
    fill("Full name", "Ali Khan");
    fill("Date of birth", "1985-05-01");
    fill("Gender", "MALE");
    fill("Phone number", "0300-1234567");
    fill("CNIC", "35202-1111111-1");
    fill("Blood group", "O+");
  };

  test("sends the height with the patient", async () => {
    renderCreate();
    fillRequired();
    fill("Height", "172");
    fireEvent.click(screen.getByRole("button", { name: /register|create|save/i }));

    await waitFor(() => expect(submitCreate).toHaveBeenCalled());
    expect(submitCreate.mock.calls[0][0]).toMatchObject({ heightCm: 172 });
  });

  test("leaving the height blank sends none", async () => {
    renderCreate();
    fillRequired();
    fireEvent.click(screen.getByRole("button", { name: /register|create|save/i }));

    await waitFor(() => expect(submitCreate).toHaveBeenCalled());
    expect(submitCreate.mock.calls[0][0].heightCm).toBeUndefined();
  });

  test("the field limits match the server's", () => {
    renderCreate();
    const input = screen.getByLabelText(/^Height/);
    expect(input).toHaveAttribute("min", "50");
    expect(input).toHaveAttribute("max", "260");
  });
});

describe("editing a patient's height", () => {
  const patient = {
    fullName: "Ali Khan",
    dateOfBirth: "1985-05-01T00:00:00.000Z",
    gender: "MALE",
    phoneNumber: "0300",
    cnic: "35202-1111111-1",
    bloodGroup: "O+",
    weight: 80,
    heightCm: 172,
  };

  const renderEdit = () =>
    render(
      <MemoryRouter initialEntries={["/receptionist/patients/edit?id=5"]}>
        <ReceptionistEditPatientPage />
      </MemoryRouter>,
    );

  test("shows the recorded height and can change it", async () => {
    loadPatient.mockResolvedValue(patient);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText(/^Height/)).toHaveValue(172));

    fill("Height", "175.5");
    fireEvent.click(screen.getByRole("button", { name: /update|save/i }));

    await waitFor(() => expect(submitUpdate).toHaveBeenCalled());
    expect(submitUpdate.mock.calls[0][0]).toBe("5");
    expect(submitUpdate.mock.calls[0][1]).toMatchObject({ heightCm: 175.5 });
  });

  test("clearing the height sends none, which clears it on the server", async () => {
    loadPatient.mockResolvedValue(patient);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText(/^Height/)).toHaveValue(172));

    fill("Height", "");
    fireEvent.click(screen.getByRole("button", { name: /update|save/i }));

    await waitFor(() => expect(submitUpdate).toHaveBeenCalled());
    expect(submitUpdate.mock.calls[0][1].heightCm).toBeUndefined();
  });

  test("a patient with no recorded height starts with an empty field", async () => {
    loadPatient.mockResolvedValue({ ...patient, heightCm: null });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText(/^Full name/)).toHaveValue("Ali Khan"));
    expect(screen.getByLabelText(/^Height/)).toHaveValue(null);
  });
});
