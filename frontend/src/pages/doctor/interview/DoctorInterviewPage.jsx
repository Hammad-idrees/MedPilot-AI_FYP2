import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useRequest } from "../../../features/decisionSupport/hooks/useRequest";
import { InterviewSummary } from "../../../features/interview/components/InterviewSummary";
import { QuestionInput } from "../../../features/interview/components/QuestionInput";
import { getInterview, listInterviews, summarizeInterview } from "../../../features/interview/services/interviewService";
import { answersToSend, visibleQuestions, withAnswer } from "../../../features/interview/utils/flow";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";

export const DIAGNOSIS_PATH = "/doctor/clinical-support";

function ComplaintPicker({ interviews, onPick }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {interviews.map((i) => (
        <button
          key={i.id}
          type="button"
          onClick={() => onPick(i.id)}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
        >
          <span className="block text-sm font-bold text-slate-900">{i.complaint}</span>
          <span className="mt-1 block text-xs text-slate-500">{i.summary}</span>
        </button>
      ))}
    </div>
  );
}

export function DoctorInterviewPage() {
  const { user, logout, token } = useAuth();
  const navigate = useNavigate();
  const catalogue = useRequest("interviews", listInterviews);

  const [interviewId, setInterviewId] = useState(null);
  const [answers, setAnswers] = useState({});
  const [step, setStep] = useState(0);
  const [summary, setSummary] = useState(null);
  const [isSummarising, setIsSummarising] = useState(false);
  const [summaryError, setSummaryError] = useState(null);

  const tree = useRequest(interviewId ? `tree|${interviewId}` : null, (t) => getInterview(t, interviewId));
  const interview = tree.data?.interview ?? null;
  const questions = interview ? visibleQuestions(interview.questions, answers) : [];
  const current = questions[Math.min(step, questions.length - 1)] ?? null;
  const isLast = step >= questions.length - 1;

  const restart = () => {
    setInterviewId(null);
    setAnswers({});
    setStep(0);
    setSummary(null);
    setSummaryError(null);
  };

  const pick = (id) => {
    restart();
    setInterviewId(id);
  };

  const finish = async (finalAnswers) => {
    setIsSummarising(true);
    setSummaryError(null);
    try {
      const { summary: result } = await summarizeInterview(token, interviewId, answersToSend(interview.questions, finalAnswers));
      setSummary(result);
    } catch (e) {
      setSummaryError(e?.message || "Could not summarise the interview");
    } finally {
      setIsSummarising(false);
    }
  };

  // `finalAnswers` is passed on rather than read from state, so a question skipped on the last step is not sent.
  const advance = (finalAnswers) => (isLast ? finish(finalAnswers) : setStep((s) => s + 1));
  const skip = () => {
    const remaining = current ? withAnswer(answers, current.id, undefined) : answers;
    setAnswers(remaining);
    advance(remaining);
  };

  const useInDiagnosis = () =>
    navigate(DIAGNOSIS_PATH, {
      state: { interview: { chiefComplaint: summary.chiefComplaint, symptomsText: summary.symptomsText, additionalNotes: summary.notes } },
    });

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-7 md:px-8">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Guided clinical interview</h1>
          <p className="mt-1 text-sm text-slate-500">
            Ask the questions with the patient. The answers become a structured history for the diagnosis form, and warning signs are flagged. Every question can be skipped.
          </p>
        </div>

        {catalogue.error ? (
          <Alert tone="error" title="Could not load the interviews">
            {catalogue.error.message || "Request failed"}
          </Alert>
        ) : null}

        {!interviewId ? <ComplaintPicker interviews={catalogue.data?.interviews ?? []} onPick={pick} /> : null}

        {interviewId && tree.error ? (
          <Alert tone="error" title="Could not load this interview">
            {tree.error.message || "Request failed"}
          </Alert>
        ) : null}

        {interviewId && tree.isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}

        {interview && !summary ? (
          <section aria-label={interview.complaint} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold text-slate-700">{interview.complaint}</span>
              <span>
                Question {Math.min(step, questions.length - 1) + 1} of {questions.length}
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={1}
              aria-valuemax={questions.length}
              aria-valuenow={Math.min(step, questions.length - 1) + 1}
              className="h-1.5 overflow-hidden rounded-full bg-slate-100"
            >
              <div className="h-full rounded-full bg-blue-500 transition-[width]" style={{ width: `${((Math.min(step, questions.length - 1) + 1) / questions.length) * 100}%` }} />
            </div>

            {current ? <QuestionInput key={current.id} question={current} value={answers[current.id]} onChange={(v) => setAnswers((a) => withAnswer(a, current.id, v))} /> : null}

            {summaryError ? (
              <Alert tone="error" title="Could not summarise">
                {summaryError}
              </Alert>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <button type="button" onClick={restart} className="text-xs font-semibold text-slate-500 hover:text-slate-700">
                Choose a different complaint
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={step === 0}
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={isSummarising}
                  onClick={skip}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-500 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  Skip
                </button>
                <button
                  type="button"
                  disabled={isSummarising || !current || answers[current.id] === undefined}
                  onClick={() => advance(answers)}
                  className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isLast ? (isSummarising ? "Summarising…" : "Finish") : "Next"}
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {summary ? <InterviewSummary summary={summary} onUse={useInDiagnosis} onRestart={restart} /> : null}
      </main>
    </div>
  );
}
