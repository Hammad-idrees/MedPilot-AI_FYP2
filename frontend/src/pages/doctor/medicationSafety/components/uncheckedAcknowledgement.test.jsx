import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("../../../../features/patientRecords/services/patientRecordService", () => ({ savePrescription: vi.fn() }));
vi.mock("../../../../features/medicationSafety/services/medicationSafetyService", () => ({ downloadPrescriptionPdf: vi.fn() }));

import { savePrescription } from "../../../../features/patientRecords/services/patientRecordService";
import { Step4_GeneratePrescription } from "./Step4_GeneratePrescription";

const unchecked = {
  unrecognised: ["zzzfakedrugol"],
  unrecognisedExisting: [],
  doseUnchecked: [{ drug: "Methotrexate", reason: "no reference dose range for this drug" }],
  interactionUnchecked: [],
};

const renderStep = (props = {}) =>
  render(
    <Step4_GeneratePrescription
      prescription={[{ id: "1", drugName: "Zzzfakedrugol", dose: "10 mg", route: "Oral", frequency: "Once daily", duration: "5 days" }]}
      patient={{ id: 7, fullName: "Muhammad Ali Khan", dateOfBirth: "1975-01-01", gender: "MALE" }}
      adjustments={{}}
      overrides={{}}
      renalInputs={{ gfr: "", hepaticStatus: "Normal", isPregnant: false }}
      doctorName="Dr A"
      unchecked={unchecked}
      onBack={vi.fn()}
      {...props}
    />,
  );

const tickApproval = () => {
  fireEvent.click(screen.getByLabelText(/I, .* confirm that I have reviewed this prescription/));
  fireEvent.click(screen.getByLabelText(/complies with local drug formulary/));
};
const saveButton = () => screen.getByRole("button", { name: /Save to Patient Record/ });

beforeEach(() => vi.resetAllMocks());

describe("Step 4: drugs the rules could not fully check", () => {
  test("lists what was not checked and will not save until the prescriber ticks that they checked it elsewhere", () => {
    renderStep();
    const box = screen.getByLabelText(/I have checked these in another reference/);
    expect(box).not.toBeChecked();
    const note = screen.getByTestId("unchecked-acknowledgement");
    expect(note).toHaveTextContent("zzzfakedrugol");
    expect(note).toHaveTextContent("Methotrexate");

    tickApproval();
    expect(saveButton()).toBeDisabled();
    fireEvent.click(box);
    expect(saveButton()).toBeEnabled();
  });

  test("the tick is sent with the save", async () => {
    savePrescription.mockResolvedValue({ record: { id: 3 } });
    renderStep();
    tickApproval();
    fireEvent.click(screen.getByLabelText(/I have checked these in another reference/));
    fireEvent.click(saveButton());
    await waitFor(() => expect(savePrescription).toHaveBeenCalled());
    expect(savePrescription.mock.calls[0][1]).toMatchObject({ patientId: 7, uncheckedAcknowledged: true });
  });

  test("a fully checked prescription shows no box and sends no acknowledgement", async () => {
    savePrescription.mockResolvedValue({ record: { id: 4 } });
    renderStep({ unchecked: null });
    expect(screen.queryByLabelText(/I have checked these in another reference/)).toBeNull();
    tickApproval();
    expect(saveButton()).toBeEnabled();
    fireEvent.click(saveButton());
    await waitFor(() => expect(savePrescription).toHaveBeenCalled());
    expect(savePrescription.mock.calls[0][1].uncheckedAcknowledged).toBeUndefined();
  });

  test("if the server finds drugs the earlier check did not show (doses changed), it asks for the tick and lists them", async () => {
    const refusal = Object.assign(new Error("Some drugs could not be fully checked"), {
      data: { code: "UNACKNOWLEDGED_UNCHECKED", unchecked: { ...unchecked, unrecognised: [], doseUnchecked: [{ drug: "Metformin", reason: "the dose could not be read" }] } },
    });
    savePrescription.mockRejectedValueOnce(refusal).mockResolvedValueOnce({ record: { id: 5 } });
    renderStep({ unchecked: null });
    tickApproval();
    fireEvent.click(saveButton());

    const note = await screen.findByTestId("unchecked-acknowledgement");
    expect(note).toHaveTextContent("Metformin");
    expect(saveButton()).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/I have checked these in another reference/));
    fireEvent.click(saveButton());
    await waitFor(() => expect(savePrescription).toHaveBeenCalledTimes(2));
    expect(savePrescription.mock.calls[1][1].uncheckedAcknowledged).toBe(true);
  });
});
