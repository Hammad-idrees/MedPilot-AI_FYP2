import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({
  useAuth: () => ({ token: "t", user: { fullName: "Dr A" }, logout: vi.fn() }),
}));
vi.mock("./services/literatureService", () => ({ searchLiterature: vi.fn(), askLiterature: vi.fn() }));
vi.mock("../alerts/hooks/useUnreadAlertCount", () => ({
  useUnreadAlertCount: () => 0,
  ALERT_POLL_INTERVAL_MS: 30000,
  ALERTS_CHANGED_EVENT: "x",
}));

import * as api from "./services/literatureService";
import { DoctorLiteraturePage } from "../../pages/doctor/literature/DoctorLiteraturePage";
import { DiagnosisCard } from "../../pages/doctor/clinicalSupport/components/DiagnosisCard";
import { diagnosisSearchQuery, literaturePath, isSearchable } from "./utils/queries";

const article = (over = {}) => ({
  pmid: "111",
  title: "Metformin and outcomes",
  journal: "Lancet",
  published: "2023 Jan",
  year: 2023,
  authors: "Smith J, Lee K",
  doi: "10.1000/xyz",
  types: ["Randomized Controlled Trial"],
  url: "https://pubmed.ncbi.nlm.nih.gov/111/",
  ...over,
});

const answer = (over = {}) => ({ query: "metformin", total: 120, results: [article()], source: "PubMed", cached: false, ...over });

const renderPage = (initial = "/doctor/literature") =>
  render(
    <MemoryRouter initialEntries={[initial]}>
      <DoctorLiteraturePage />
    </MemoryRouter>,
  );

beforeEach(() => vi.resetAllMocks());

describe("query helpers", () => {
  test("drops qualifiers in brackets from a diagnosis", () => {
    expect(diagnosisSearchQuery("Type 2 diabetes mellitus (suspected)")).toBe("Type 2 diabetes mellitus");
    expect(diagnosisSearchQuery("  Pneumonia  ")).toBe("Pneumonia");
  });

  test("returns nothing usable for blank or tiny input", () => {
    expect(diagnosisSearchQuery("")).toBe("");
    expect(diagnosisSearchQuery(undefined)).toBe("");
    expect(diagnosisSearchQuery("(unclear)")).toBe("");
    expect(diagnosisSearchQuery("MI")).toBe("");
  });

  test("builds an encoded path", () => {
    expect(literaturePath("Asthma & COPD overlap")).toBe("/doctor/literature?q=Asthma%20%26%20COPD%20overlap");
    expect(literaturePath("")).toBe("/doctor/literature");
  });

  test("isSearchable enforces the server's limits", () => {
    expect(isSearchable("ab")).toBe(false);
    expect(isSearchable("abc")).toBe(true);
    expect(isSearchable("a".repeat(201))).toBe(false);
  });
});

describe("DoctorLiteraturePage", () => {
  test("starts empty and does not search until there is something to search", () => {
    renderPage();
    expect(screen.getByText("Enter at least 3 characters to search.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
    expect(api.searchLiterature).not.toHaveBeenCalled();
  });

  test("searches from the URL, so a diagnosis link works on arrival", async () => {
    api.searchLiterature.mockResolvedValue(answer());
    renderPage("/doctor/literature?q=pneumonia&filter=trials");

    expect(await screen.findByRole("link", { name: "Metformin and outcomes" })).toHaveAttribute(
      "href",
      "https://pubmed.ncbi.nlm.nih.gov/111/",
    );
    expect(api.searchLiterature).toHaveBeenCalledWith("t", { q: "pneumonia", filter: "trials" });
    expect(screen.getByText(/Showing 1 of 120 articles/)).toBeInTheDocument();
  });

  test("external links open safely in a new tab", async () => {
    api.searchLiterature.mockResolvedValue(answer());
    renderPage("/doctor/literature?q=metformin");
    const link = await screen.findByRole("link", { name: "Metformin and outcomes" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByRole("link", { name: "DOI 10.1000/xyz" })).toHaveAttribute("href", "https://doi.org/10.1000/xyz");
  });

  test("submitting the form runs a search for the typed text", async () => {
    api.searchLiterature.mockResolvedValue(answer());
    renderPage();
    fireEvent.change(screen.getByLabelText("Search terms"), { target: { value: "  heart failure sglt2  " } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() => expect(api.searchLiterature).toHaveBeenCalledWith("t", { q: "heart failure sglt2", filter: "none" }));
  });

  test("changing the filter re-runs the same search", async () => {
    api.searchLiterature.mockResolvedValue(answer());
    renderPage("/doctor/literature?q=asthma");
    await screen.findByText(/Showing 1 of 120/);

    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "reviews" } });
    await waitFor(() => expect(api.searchLiterature).toHaveBeenLastCalledWith("t", { q: "asthma", filter: "reviews" }));
  });

  test("says so when nothing matches", async () => {
    api.searchLiterature.mockResolvedValue(answer({ total: 0, results: [] }));
    renderPage("/doctor/literature?q=zzzz");
    expect(await screen.findByText(/No articles found/)).toBeInTheDocument();
  });

  test("shows the server's message when the search fails", async () => {
    api.searchLiterature.mockRejectedValue(new Error("PubMed could not be reached from the server."));
    renderPage("/doctor/literature?q=asthma");
    expect(await screen.findByText("PubMed could not be reached from the server.")).toBeInTheDocument();
  });

  test("ignores an unknown filter in the URL", async () => {
    api.searchLiterature.mockResolvedValue(answer());
    renderPage("/doctor/literature?q=asthma&filter=evil");
    await screen.findByText(/Showing 1 of 120/);
    expect(api.searchLiterature).toHaveBeenCalledWith("t", { q: "asthma", filter: "none" });
  });
});

describe("DiagnosisCard literature link", () => {
  const differential = (diagnosis) => ({ rank: 1, diagnosis, confidence: 80, urgency: "routine", reasoning: "r" });

  test("offers a search for this diagnosis in a new tab, without patient data in the link", () => {
    render(<DiagnosisCard d={differential("Pneumonia (suspected)")} index={0} patientId={7} />);
    const link = screen.getByRole("link", { name: /Search the literature for Pneumonia \(suspected\)/ });
    expect(link).toHaveAttribute("href", "/doctor/literature?q=Pneumonia");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("href")).not.toContain("7");
  });

  test("shows no link when the diagnosis has no searchable text", () => {
    render(<DiagnosisCard d={differential("MI")} index={0} patientId={7} />);
    expect(screen.queryByRole("link", { name: /Search the literature/ })).not.toBeInTheDocument();
  });
});

const source = (n, over = {}) => ({
  n,
  title: `Otitis Media ${n}`,
  url: `https://www.ncbi.nlm.nih.gov/books/n/statpearls/article-${n}/`,
  year: 2024,
  origin: "library",
  source: "statpearls",
  authors: "A Khan, B Lee",
  licence: "CC BY-NC-ND 4.0",
  grade: "relevant",
  passages: [{ id: `p${n}`, section: "Treatment", text: "High-dose amoxicillin for 10 days.", grade: "relevant" }],
  ...over,
});

const ragAnswer = (over = {}) => ({
  query: "otitis",
  status: "answered",
  mode: "generated",
  summary: [
    {
      text: "High-dose amoxicillin is the first-line antibiotic.",
      citations: [1],
      verification: { status: "supported", detail: "Supported by source 1." },
    },
  ],
  removedSentences: [
    { text: "Treat for 5 days.", citations: [1], verification: { status: "unsupported", detail: "Not in the supporting source: 5" } },
  ],
  notCovered: "Dosing in neonates.",
  sources: [source(1), source(2, { origin: "pubmed", source: "pubmed", licence: null, grade: "partial" })],
  retrieval: { reason: "The library answers the question.", pubmed: { used: true, articles: 3, error: null } },
  aiSummary: { used: true, note: "Every sentence was checked against its cited source." },
  disclaimer: "Literature summary for a clinician, not a recommendation for a particular patient.",
  ...over,
});

describe("Ask a question tab", () => {
  const typeQuestion = (text) =>
    fireEvent.change(screen.getByPlaceholderText(/first-line antibiotic/), { target: { value: text } });

  test("opens from the URL, warns about patient details and asks only on submit", async () => {
    api.askLiterature.mockResolvedValue(ragAnswer());
    renderPage("/doctor/literature?tab=ask&q=pneumonia");
    expect(screen.getByRole("tab", { name: "Ask a question" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Do not include patient details")).toBeInTheDocument();
    expect(api.searchLiterature).not.toHaveBeenCalled();
    expect(api.askLiterature).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Ask" })).toBeDisabled();

    typeQuestion("  First-line treatment for otitis media?  ");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(screen.getByRole("status")).toHaveTextContent(/up to a minute/);
    expect(await screen.findByText("High-dose amoxicillin is the first-line antibiotic.")).toBeInTheDocument();
    expect(api.askLiterature).toHaveBeenCalledWith("t", { question: "First-line treatment for otitis media?", allowPubmed: false });
  });

  test("shows the checked summary, removed sentences, numbered sources and the disclaimer", async () => {
    api.askLiterature.mockResolvedValue(ragAnswer());
    renderPage("/doctor/literature?tab=ask");
    typeQuestion("otitis media treatment");
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByText("Summary of the sources")).toBeInTheDocument();
    expect(screen.getByText("Checked")).toBeInTheDocument();
    expect(screen.getByText(/Dosing in neonates/)).toBeInTheDocument();
    expect(screen.getByText(/1 sentence removed/)).toBeInTheDocument();
    expect(screen.getByText("Treat for 5 days.")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Otitis Media 1" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(/StatPearls · A Khan, B Lee · 2024/)).toBeInTheDocument();
    expect(screen.getByText("Licence: CC BY-NC-ND 4.0")).toBeInTheDocument();
    expect(screen.getByText(/PubMed was searched \(3 articles\)/)).toBeInTheDocument();
    expect(screen.getByText(/not a recommendation for a particular patient/)).toBeInTheDocument();
  });

  test("a declined answer says so and lists the sources as related reading", async () => {
    api.askLiterature.mockResolvedValue(
      ragAnswer({ status: "declined", summary: [], removedSentences: [], message: "The literature found does not answer this question." }),
    );
    renderPage("/doctor/literature?tab=ask");
    typeQuestion("capital of France");
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("No answer from the literature")).toBeInTheDocument();
    expect(screen.getByText("Related reading")).toBeInTheDocument();
    expect(screen.queryByText("Summary of the sources")).not.toBeInTheDocument();
  });

  test("shows the server's message when asking fails", async () => {
    api.askLiterature.mockRejectedValue(new Error("The literature service is unreachable."));
    renderPage("/doctor/literature?tab=ask");
    typeQuestion("otitis media treatment");
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("The literature service is unreachable.")).toBeInTheDocument();
  });

  test("switching tabs keeps the search in the URL working", async () => {
    api.searchLiterature.mockResolvedValue(answer());
    renderPage("/doctor/literature?tab=ask&q=pneumonia");
    fireEvent.click(screen.getByRole("tab", { name: "Search PubMed" }));
    await waitFor(() => expect(api.searchLiterature).toHaveBeenCalledWith("t", { q: "pneumonia", filter: "none" }));
  });
});
