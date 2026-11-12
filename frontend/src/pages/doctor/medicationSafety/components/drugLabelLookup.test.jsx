import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t", user: { fullName: "Dr A" } }) }));
vi.mock("../../../../features/medicationSafety/services/medicationSafetyService", () => ({ getDrugLabel: vi.fn() }));

import { getDrugLabel } from "../../../../features/medicationSafety/services/medicationSafetyService";
import { DrugLabelLookup } from "./DrugLabelLookup";
import { labelLookupName } from "./drugLabelName";

const label = (over = {}) => ({
  drug: "ivermectin",
  found: true,
  genericNames: ["IVERMECTIN"],
  brandNames: ["STROMECTOL"],
  effectiveDate: "2024-03-15",
  url: "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=0a1b2c3d-1111-2222-3333-444455556666",
  sections: [
    { key: "boxed_warning", title: "Boxed warning", text: "WARNING: serious thing" },
    { key: "drug_interactions", title: "Drug interactions", text: "Warfarin: monitor INR." },
    { key: "contraindications", title: "Contraindications", text: "Hypersensitivity." },
  ],
  disclaimer: "Text from the US FDA-approved drug label. It is reference information, not a safety check.",
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("labelLookupName", () => {
  test.each([
    ["ivermectin", "ivermectin"],
    ["  Mefenamic   acid ", "Mefenamic acid"],
    ["Paracetamol (500 mg)", "Paracetamol"],
    ["Amoxicillin 500mg", "Amoxicillin"],
    ["co-amoxiclav 625 mg", "co-amoxiclav"],
    ["Paracetamol/Codeine", "Paracetamol/Codeine"],
    ["Metformin 500 mg (tablet)", "Metformin"],
  ])("%j is sent as %j", (input, expected) => expect(labelLookupName(input)).toBe(expected));

  test.each([[""], ["a"], ["x".repeat(61)], [null], [undefined], ["a&b"], ["Paracetamol, codeine"], ['x" OR 1=1'], ["(500 mg)"]])("%j is not sendable", (input) =>
    expect(labelLookupName(input)).toBeNull(),
  );
});

describe("FDA label lookup", () => {
  test("nothing is fetched until the doctor asks", () => {
    render(<DrugLabelLookup drug="ivermectin" />);
    expect(getDrugLabel).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Look up the FDA label for ivermectin" })).toBeInTheDocument();
  });

  test("a click asks for that drug only and shows the label sections, the date, the link and the disclaimer", async () => {
    getDrugLabel.mockResolvedValue(label());
    render(<DrugLabelLookup drug="ivermectin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up the FDA label/ }));
    expect(getDrugLabel).toHaveBeenCalledWith("t", "ivermectin");

    expect(await screen.findByText("Warfarin: monitor INR.")).toBeInTheDocument();
    expect(screen.getByText("WARNING: serious thing")).toBeInTheDocument();
    expect(screen.getByText(/FDA label for IVERMECTIN \/ STROMECTOL \(revised 2024-03-15\)/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open the full label on DailyMed/ })).toHaveAttribute("href", expect.stringMatching(/^https:\/\/dailymed\.nlm\.nih\.gov\//));
    expect(screen.getByRole("link", { name: /DailyMed/ })).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(/not a safety check/)).toBeInTheDocument();
  });

  test("label text is shown as text, never as markup", async () => {
    getDrugLabel.mockResolvedValue(label({ sections: [{ key: "drug_interactions", title: "Drug interactions", text: '<img src=x onerror="alert(1)"> <b>bold</b>' }] }));
    const { container } = render(<DrugLabelLookup drug="ivermectin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    await screen.findByText(/<img src=x/);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });

  test("no label found says so, and says that is not safety", async () => {
    getDrugLabel.mockResolvedValue({ drug: "zzz", found: false, sections: [] });
    render(<DrugLabelLookup drug="zzz" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    expect(await screen.findByText(/No FDA label was found for zzz\. That is not a finding of safety/)).toBeInTheDocument();
  });

  test("a failed lookup is an alert that keeps the drug marked as unchecked, and can be retried", async () => {
    getDrugLabel.mockRejectedValueOnce(new Error("The FDA label service could not be reached from the server.")).mockResolvedValueOnce(label());
    render(<DrugLabelLookup drug="ivermectin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be reached.*still unchecked/);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    expect(await screen.findByText("Warfarin: monitor INR.")).toBeInTheDocument();
  });

  test("the button is disabled while the lookup runs, so it cannot be fired twice", async () => {
    let finish;
    getDrugLabel.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<DrugLabelLookup drug="ivermectin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    expect(screen.getByRole("button", { name: "Looking up…" })).toBeDisabled();
    finish(label());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Looking up…" })).toBeNull());
    expect(getDrugLabel).toHaveBeenCalledTimes(1);
  });

  test("a shortened section says so inside its own panel, and a complete one does not", async () => {
    getDrugLabel.mockResolvedValue(
      label({
        sections: [
          { key: "drug_interactions", title: "Drug interactions", text: "Warfarin: monitor…", truncated: true, fullLength: 6477 },
          { key: "contraindications", title: "Contraindications", text: "Hypersensitivity.", truncated: false, fullLength: 17 },
        ],
      }),
    );
    render(<DrugLabelLookup drug="warfarin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    await screen.findByText("Warfarin: monitor…");
    const notices = screen.getAllByText(/Shortened: open the full label on DailyMed/);
    expect(notices).toHaveLength(1);
    expect(notices[0].closest("details")).toHaveTextContent("Drug interactions");
    expect(screen.getByText("Hypersensitivity.").closest("details")).not.toHaveTextContent(/Shortened/);
  });

  test("a section the label lacks is shown as 'Not present in this label', not left out", async () => {
    getDrugLabel.mockResolvedValue(
      label({
        sections: [{ key: "drug_interactions", title: "Drug interactions", text: "Warfarin: monitor INR." }],
        missingSections: [
          { key: "boxed_warning", title: "Boxed warning" },
          { key: "contraindications", title: "Contraindications" },
        ],
      }),
    );
    render(<DrugLabelLookup drug="ivermectin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    await screen.findByText("Warfarin: monitor INR.");
    const rows = screen.getAllByText(/Not present in this label/);
    expect(rows).toHaveLength(2);
    expect(rows[0].parentElement).toHaveTextContent("Boxed warning");
    expect(rows[1].parentElement).toHaveTextContent("Contraindications");
  });

  test("a label that is only the closest match says so, and is still reference text with the unchecked wording", async () => {
    getDrugLabel.mockResolvedValue(label({ exactMatch: false, genericNames: ["AMOXICILLIN AND CLAVULANATE POTASSIUM"], brandNames: [] }));
    render(<DrugLabelLookup drug="amoxicillin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    expect(await screen.findByText(/No label for exactly this name\. Closest match: AMOXICILLIN AND CLAVULANATE POTASSIUM/)).toBeInTheDocument();
    expect(screen.getByText(/still unchecked/i)).toBeInTheDocument();
    expect(screen.getByText(/not a safety check/)).toBeInTheDocument();
  });

  test("an exact match carries no 'closest match' warning", async () => {
    getDrugLabel.mockResolvedValue(label({ exactMatch: true }));
    render(<DrugLabelLookup drug="ivermectin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    await screen.findByText("Warfarin: monitor INR.");
    expect(screen.queryByText(/Closest match/)).toBeNull();
  });

  test("says exactly what leaves for the FDA", () => {
    render(<DrugLabelLookup drug="ivermectin" />);
    expect(screen.getByText('Sends only the text "ivermectin" to the FDA.')).toBeInTheDocument();
  });

  test("a trailing strength or bracket is stripped before it is sent, and the doctor sees what will be sent", async () => {
    getDrugLabel.mockResolvedValue(label());
    render(<DrugLabelLookup drug="Paracetamol (500 mg)" />);
    expect(screen.getByText('Sends only the text "Paracetamol" to the FDA.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Look up the FDA label for Paracetamol" }));
    expect(getDrugLabel).toHaveBeenCalledWith("t", "Paracetamol");
    await screen.findByText("Warfarin: monitor INR.");
  });

  test.each([["a&b"], ["x".repeat(61)], ["Paracetamol, codeine"], ["<b>"], [""]])("no button for %j, which the server would refuse", (drug) => {
    const { container } = render(<DrugLabelLookup drug={drug} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(container).toBeEmptyDOMElement();
    expect(getDrugLabel).not.toHaveBeenCalled();
  });

  test("a label with no usual sections tells the doctor to open the full label", async () => {
    getDrugLabel.mockResolvedValue(label({ sections: [] }));
    render(<DrugLabelLookup drug="ivermectin" />);
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    expect(await screen.findByText(/no interaction, contraindication or warning section in the usual place/)).toBeInTheDocument();
  });
});
