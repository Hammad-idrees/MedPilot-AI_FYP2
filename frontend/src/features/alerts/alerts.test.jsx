import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t", user: { fullName: "Dr A" }, logout: vi.fn() }) }));
vi.mock("./services/alertsService", () => ({
  getUnreadCount: vi.fn(),
  listAlerts: vi.fn(),
  listFollowUps: vi.fn(),
  acknowledgeAlert: vi.fn(),
  resolveAlert: vi.fn(),
  createFollowUp: vi.fn(),
  completeFollowUp: vi.fn(),
  cancelFollowUp: vi.fn(),
}));
vi.mock("../patients/hooks/useMyAssignedPatients", () => ({
  useMyAssignedPatients: () => ({ patients: [{ id: 5, fullName: "Alert Patient" }] }),
}));

import * as api from "./services/alertsService";
import { AlertBell } from "./components/AlertBell";
import { AlertCard } from "./components/AlertCard";
import { FollowUpForm } from "./components/FollowUpForm";
import { ALERT_POLL_INTERVAL_MS } from "./hooks/useUnreadAlertCount";
import { DoctorAlertsPage } from "../../pages/doctor/alerts/DoctorAlertsPage";

const alert = (over = {}) => ({
  id: 1,
  type: "CRITICAL_LAB",
  severity: "CRITICAL",
  patientId: 5,
  patient: { id: 5, fullName: "Alert Patient" },
  message: "Critically high Potassium: 6.8 mmol/L",
  occurrences: 1,
  acknowledgedAt: null,
  lastRaisedAt: "2026-10-01T08:00:00Z",
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("AlertBell", () => {
  afterEach(() => vi.useRealTimers());

  const bell = () =>
    render(
      <MemoryRouter>
        <AlertBell />
      </MemoryRouter>,
    );

  test("shows the unread count and links to the alerts page", async () => {
    api.getUnreadCount.mockResolvedValue({ unreadCount: 3 });
    bell();
    const link = await screen.findByRole("link", { name: "Alerts, 3 unread" });
    expect(link).toHaveAttribute("href", "/doctor/alerts");
    expect(link).toHaveTextContent("3");
  });

  test("shows no badge when nothing is unread, and caps large numbers", async () => {
    api.getUnreadCount.mockResolvedValue({ unreadCount: 0 });
    const { unmount } = bell();
    expect(await screen.findByRole("link", { name: "Alerts" })).not.toHaveTextContent(/\d/);
    unmount();
    api.getUnreadCount.mockResolvedValue({ unreadCount: 250 });
    bell();
    expect(await screen.findByText("99+")).toBeInTheDocument();
  });

  test("polls every 30 seconds and keeps the last count when a poll fails", async () => {
    vi.useFakeTimers();
    api.getUnreadCount.mockResolvedValueOnce({ unreadCount: 2 }).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ unreadCount: 5 });
    bell();
    await act(async () => {});
    expect(screen.getByRole("link")).toHaveTextContent("2");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALERT_POLL_INTERVAL_MS);
    });
    expect(api.getUnreadCount).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("link")).toHaveTextContent("2");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALERT_POLL_INTERVAL_MS);
    });
    expect(screen.getByRole("link")).toHaveTextContent("5");
  });

  test("stops polling when it unmounts", async () => {
    vi.useFakeTimers();
    api.getUnreadCount.mockResolvedValue({ unreadCount: 1 });
    const { unmount } = bell();
    await act(async () => {});
    unmount();
    await vi.advanceTimersByTimeAsync(ALERT_POLL_INTERVAL_MS * 3);
    expect(api.getUnreadCount).toHaveBeenCalledTimes(1);
  });
});

describe("AlertCard", () => {
  const card = (props = {}) => {
    const handlers = { onAcknowledge: vi.fn(), onResolve: vi.fn(), onCreateFollowUp: vi.fn().mockResolvedValue({ id: 1 }) };
    render(<AlertCard alert={alert(props.alert)} busy={false} {...handlers} />);
    return handlers;
  };

  test("shows severity, message, patient and the actions for an unread alert", () => {
    card();
    expect(screen.getByText("Critical")).toBeInTheDocument();
    expect(screen.getByText("Critically high Potassium: 6.8 mmol/L")).toBeInTheDocument();
    expect(screen.getByText(/Alert Patient/)).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Acknowledge alert for Alert Patient" })).toBeInTheDocument();
  });

  test("an acknowledged alert has no Acknowledge button and is not marked new", () => {
    card({ alert: { acknowledgedAt: "2026-10-01T09:00:00Z" } });
    expect(screen.queryByRole("button", { name: /^Acknowledge/ })).toBeNull();
    expect(screen.queryByText("New")).toBeNull();
  });

  test("shows how often it was seen", () => {
    card({ alert: { occurrences: 4 } });
    expect(screen.getByText("Seen 4 times")).toBeInTheDocument();
  });

  test("acknowledge and resolve call back with the alert id", () => {
    const h = card();
    fireEvent.click(screen.getByRole("button", { name: /^Acknowledge/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Resolve/ }));
    expect(h.onAcknowledge).toHaveBeenCalledWith(1);
    expect(h.onResolve).toHaveBeenCalledWith(1);
  });

  test("creates a follow-up from the alert with the alert as its source", async () => {
    const h = card();
    fireEvent.click(screen.getByRole("button", { name: /^Create follow-up/ }));
    fireEvent.change(screen.getByLabelText("What needs to happen"), { target: { value: "Repeat potassium in 48h" } });
    fireEvent.click(screen.getByRole("button", { name: "Save follow-up" }));
    await waitFor(() => expect(h.onCreateFollowUp).toHaveBeenCalled());
    expect(h.onCreateFollowUp.mock.calls[0][0]).toMatchObject({
      patientId: 5,
      task: "Repeat potassium in 48h",
      sourceType: "alert",
      sourceId: 1,
    });
  });
});

describe("FollowUpForm", () => {
  test("cannot be saved without a patient, a real task and a date that is not in the past", () => {
    render(<FollowUpForm patients={[{ id: 5, fullName: "Alert Patient" }]} onSubmit={vi.fn()} />);
    const save = screen.getByRole("button", { name: "Save follow-up" });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Patient"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("What needs to happen"), { target: { value: "ab" } });
    expect(save).toBeDisabled(); // task too short

    fireEvent.change(screen.getByLabelText("What needs to happen"), { target: { value: "Recheck blood pressure" } });
    expect(save).toBeEnabled();

    fireEvent.change(screen.getByLabelText("Due"), { target: { value: "2020-01-01" } });
    expect(save).toBeDisabled();
  });

  test("submits trimmed text with the chosen patient and date", () => {
    const onSubmit = vi.fn();
    render(<FollowUpForm patients={[{ id: 5, fullName: "Alert Patient" }]} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Patient"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("What needs to happen"), { target: { value: "  Recheck blood pressure  " } });
    fireEvent.change(screen.getByLabelText("Due"), { target: { value: "2099-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save follow-up" }));
    expect(onSubmit).toHaveBeenCalledWith({ patientId: 5, task: "Recheck blood pressure", dueDate: "2099-01-01" });
  });
});

describe("DoctorAlertsPage", () => {
  const renderPage = () =>
    render(
      <MemoryRouter>
        <DoctorAlertsPage />
      </MemoryRouter>,
    );

  beforeEach(() => {
    api.getUnreadCount.mockResolvedValue({ unreadCount: 1 });
    api.listAlerts.mockResolvedValue({ alerts: [alert(), alert({ id: 2, severity: "WARNING", type: "HIGH_RISK", message: "High risk: Diabetes (72%)", acknowledgedAt: "2026-10-01T09:00:00Z" })], unreadCount: 1 });
    api.listFollowUps.mockResolvedValue({
      followUps: [{ id: 9, patientId: 5, patient: { id: 5, fullName: "Alert Patient" }, task: "Old task", dueDate: "2026-09-25T00:00:00Z", overdue: true }],
    });
  });

  test("lists alerts and counts the unread ones on the tab", async () => {
    renderPage();
    expect(await screen.findByText("Critically high Potassium: 6.8 mmol/L")).toBeInTheDocument();
    expect(screen.getByText("High risk: Diabetes (72%)")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Alerts/ })).toHaveTextContent("1");
  });

  test("acknowledging reloads both lists", async () => {
    api.acknowledgeAlert.mockResolvedValue({ alert: {} });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Acknowledge/ }));
    await waitFor(() => expect(api.acknowledgeAlert).toHaveBeenCalledWith("t", 1));
    await waitFor(() => expect(api.listAlerts).toHaveBeenCalledTimes(2));
    expect(api.listFollowUps).toHaveBeenCalledTimes(2);
  });

  test("shows a failed action instead of hiding it", async () => {
    api.resolveAlert.mockRejectedValue(new Error("Alert not found"));
    renderPage();
    fireEvent.click((await screen.findAllByRole("button", { name: /^Resolve/ }))[0]);
    expect(await screen.findByText("Alert not found")).toBeInTheDocument();
  });

  test("the follow-ups tab flags overdue tasks and completes them", async () => {
    api.completeFollowUp.mockResolvedValue({ followUp: {} });
    renderPage();
    await screen.findByText("Critically high Potassium: 6.8 mmol/L");
    fireEvent.click(screen.getByRole("tab", { name: /Follow-ups/ }));
    expect(await screen.findByText("Old task")).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(api.completeFollowUp).toHaveBeenCalledWith("t", 9));
  });

  test("shows an empty state when there is nothing to do", async () => {
    api.listAlerts.mockResolvedValue({ alerts: [], unreadCount: 0 });
    renderPage();
    expect(await screen.findByText("Nothing needs your attention.")).toBeInTheDocument();
  });

  test("a load failure is reported", async () => {
    api.listAlerts.mockRejectedValue(new Error("Server unavailable"));
    renderPage();
    expect(await screen.findByText("Server unavailable")).toBeInTheDocument();
  });
});
