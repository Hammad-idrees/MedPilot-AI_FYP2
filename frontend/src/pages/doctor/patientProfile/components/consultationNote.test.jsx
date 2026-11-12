import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("../../../../features/clinicalData/services/clinicalDataService", () => ({ downloadConsultationNote: vi.fn() }));
vi.mock("../../../../utils/downloadBlob", () => ({ saveBlob: vi.fn() }));

import { downloadConsultationNote } from "../../../../features/clinicalData/services/clinicalDataService";
import { saveBlob } from "../../../../utils/downloadBlob";
import { ConsultationNoteButton } from "./ConsultationNoteButton";

beforeEach(() => vi.resetAllMocks());

describe("ConsultationNoteButton", () => {
  test("downloads the note for this patient and saves it under a patient-specific name", async () => {
    const blob = new Blob(["%PDF"]);
    downloadConsultationNote.mockResolvedValue(blob);
    render(<ConsultationNoteButton patientId="12" />);

    fireEvent.click(screen.getByRole("button", { name: /download consultation note/i }));

    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, "consultation-note-12.pdf"));
    expect(downloadConsultationNote).toHaveBeenCalledWith("t", "12");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("is disabled while the note is being prepared", async () => {
    let finish;
    downloadConsultationNote.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<ConsultationNoteButton patientId="12" />);

    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByRole("button", { name: "Preparing…" })).toBeDisabled();

    finish(new Blob(["x"]));
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
  });

  test("shows the server's message when there is nothing to put in a note", async () => {
    downloadConsultationNote.mockRejectedValue(new Error("There is no diagnosis, visit or prescription to put in a note yet"));
    render(<ConsultationNoteButton patientId="12" />);

    fireEvent.click(screen.getByRole("button"));

    expect(await screen.findByRole("alert")).toHaveTextContent("no diagnosis, visit or prescription");
    expect(saveBlob).not.toHaveBeenCalled();
  });
});
