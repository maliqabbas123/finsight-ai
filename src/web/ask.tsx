import { ArrowDownUp, ArrowRight, ArrowUp, ChartNoAxesCombined, FileClock, History, MessageSquare, Plus, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { AskAccess, AskAllowance, AskAnswer, AskChallenge, AskErrorCode, AskResponse } from "../shared/assistant";
import { askLimits } from "../shared/assistant";
import { demo } from "../shared/demo";
import { periodDisplay, periodPhrase, questionDate, validatedScope } from "./finance";
import { AnswerReport } from "./answer-report";
import { TurnstileWidget } from "./turnstile";
import type { ChallengeState } from "./turnstile";
import { Notice } from "./ui";

type Turn = { question: string; answer: AskAnswer; mock: boolean };
type Thread = { id: string; overviewPeriod?: string; contextToken?: string; turns: Turn[] };
const storageKey = "finsight.threads.v1";

function freshThread(overviewPeriod?: string): Thread {
  return { id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, "0")).join(""),
    overviewPeriod, turns: [] };
}

function savedThreads(): Thread[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(data)) return [];
    return data.filter((item) => item && typeof item.id === "string" && Array.isArray(item.turns) &&
      item.turns.every((turn: Turn) => typeof turn?.question === "string" && typeof turn.answer?.summary === "string"));
  } catch {
    return [];
  }
}

function boundedHistory(turns: Turn[]) {
  const messages: string[] = [];
  let bytes = 0;
  const encoder = new TextEncoder();
  for (const { question } of turns.slice(-askLimits.historyMessages).reverse()) {
    bytes += encoder.encode(question).length;
    if (bytes > askLimits.historyBytes) break;
    messages.unshift(question);
  }
  return messages;
}

const prompts = [
  { make: (period: string) => "What changed in operating profit " + periodPhrase(period) + " year over year? Show the drivers.", icon: ChartNoAxesCombined },
  { make: (period: string) => "What share of revenue came from our top 5 customers " + periodPhrase(period) + "?", icon: ArrowDownUp },
  { make: (period: string) => "How did operating expenses compare with budget " + periodPhrase(period) + "?", icon: Wallet },
  { make: () => "Which invoices were overdue on " + questionDate(demo.reportingDate) + ", and what were the receivables aging balances?", icon: FileClock },
];

const accessMessage = {
  checking: "Checking assistant availability…",
  unavailable: "Ask FinSight is currently unavailable.",
  ai_disabled: "AI analysis is disabled in this environment.",
  forbidden: "Ask FinSight is restricted to an authorized local session.",
};

const knownErrors: Partial<Record<AskErrorCode, { title: string; retry: boolean }>> = {
  ai_disabled: { title: "Ask FinSight is disabled in this environment", retry: false },
  forbidden: { title: "This session lacks access to Ask FinSight", retry: false },
  timeout: { title: "The analysis timed out", retry: true },
  provider_failure: { title: "The inference provider is unavailable", retry: true },
  usage_limit: { title: "Usage limit reached", retry: true },
  visitor_daily_limit: { title: "Browser daily limit reached", retry: false },
  global_daily_limit: { title: "FinSight daily limit reached", retry: false },
  visitor_rate_limit: { title: "Wait before sending another question", retry: true },
  provider_quota: { title: "Provider usage limit reached", retry: true },
  invalid_request: { title: "Check your question", retry: false },
  input_limit: { title: "The question or conversation is too long", retry: false },
  turn_limit: { title: "Try a narrower question", retry: false },
  challenge_required: { title: "Verification was unsuccessful", retry: true },
  visitor_required: { title: "Browser verification needs a cookie", retry: true },
  admission_unavailable: { title: "Request verification is unavailable", retry: true },
  verification_only: { title: "Release verification completed", retry: false },
  duplicate_request: { title: "Question already submitted", retry: false },
};
type Failed = { title: string; detail: string; retry: boolean };

function threadName(thread: Thread) {
  return thread.turns[0]?.question ?? "New conversation";
}

export function Ask({ shell, availability, challenge }: {
  shell: (activity: ReactNode, children: ReactNode) => ReactNode;
  availability: AskAccess | "checking" | "unavailable";
  challenge?: AskChallenge;
}) {
  const params = new URLSearchParams(window.location.search);
  const initialQuestion = params.get("question")?.slice(0, askLimits.questionChars) ?? "";
  const [threads, setThreads] = useState(savedThreads);
  const [thread, setThread] = useState(() => {
    const period = validatedScope(params.get("period"));
    const previous = params.get("thread");
    return (!initialQuestion && !period && previous && threads.find((item) => item.id === previous)) || freshThread(period);
  });
  const [draft, setDraft] = useState(initialQuestion);
  const [pending, setPending] = useState<{ threadId: string; question: string } | null>(null);
  const [failure, setFailure] = useState<Failed | null>(null);
  const [blocked, setBlocked] = useState<"ai_disabled" | "forbidden" | "unavailable" | null>(null);
  const [mobileHistory, setMobileHistory] = useState(false);
  const [verification, setVerification] = useState<ChallengeState>({ status: "checking" });
  const [widgetVersion, setWidgetVersion] = useState(0);
  const [allowance, setAllowance] = useState<AskAllowance>();
  const prompt = useRef<HTMLTextAreaElement>(null);
  const composerDock = useRef<HTMLDivElement>(null);
  const lastTurn = useRef<HTMLDivElement>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const uncertainRequest = useRef<{ id: string; threadId: string; question: string } | null>(null);
  const access = blocked ?? availability;
  const canSend = access === "available";
  const submissionReady = canSend && (!challenge || verification.status === "ready") && allowance?.remaining !== 0;
  const active = thread.turns.length > 0 || !!pending;

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    if (!allowance) return;
    const timeout = window.setTimeout(() => {
      setAllowance(undefined);
      setFailure(null);
    }, Math.max(0, Date.parse(allowance.resetAt) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [allowance]);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(threads)); } catch { /* history remains available for this visit */ }
  }, [threads]);
  useEffect(() => {
    if (thread.turns.length) lastTurn.current?.scrollIntoView({ block: "start" });
  }, [thread.id, thread.turns.length]);
  useEffect(() => {
    const dock = composerDock.current;
    if (!active || !dock) return;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    function updateDockSpace() {
      if (!dock) return;
      const keyboardInset = viewport?.scale === 1 && document.activeElement === prompt.current
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      root.style.setProperty("--ask-dock-inset", keyboardInset + "px");
      root.style.setProperty("--ask-dock-space", dock.offsetHeight + keyboardInset + "px");
    }
    const observer = new ResizeObserver(updateDockSpace);
    observer.observe(dock);
    viewport?.addEventListener("resize", updateDockSpace);
    viewport?.addEventListener("scroll", updateDockSpace);
    dock.addEventListener("focusin", updateDockSpace);
    dock.addEventListener("focusout", updateDockSpace);
    updateDockSpace();
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("resize", updateDockSpace);
      viewport?.removeEventListener("scroll", updateDockSpace);
      dock.removeEventListener("focusin", updateDockSpace);
      dock.removeEventListener("focusout", updateDockSpace);
      root.style.removeProperty("--ask-dock-inset");
      root.style.removeProperty("--ask-dock-space");
    };
  }, [active]);

  function prefill(question: string) {
    setDraft(question.slice(0, askLimits.questionChars));
    setFailure(null);
    prompt.current?.focus();
  }

  function openThread(next: Thread) {
    setThread(next);
    setDraft("");
    setFailure(null);
    setMobileHistory(false);
    history.replaceState(null, "", next.turns.length ? "/ask?" + new URLSearchParams({ thread: next.id }) : "/ask");
    window.scrollTo({ top: 0 });
    prompt.current?.focus();
  }

  function refreshVerification() {
    setVerification({ status: "checking" });
    setWidgetVersion((version) => version + 1);
  }

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const question = draft.trim();
    if (!submissionReady || !question || activeRequest.current) return;
    const target = thread;
    const controller = new AbortController();
    activeRequest.current = controller;
    setPending({ threadId: target.id, question });
    setFailure(null);
    let requestId: string | undefined;
    if (challenge) {
      const previous = uncertainRequest.current;
      requestId = previous?.threadId === target.id && previous.question === question ? previous.id
        : `${Date.now()}.${crypto.randomUUID()}`;
      uncertainRequest.current = { id: requestId, threadId: target.id, question };
    }
    try {
      const response = await fetch("/api/ask", {
        method: "POST", credentials: "same-origin", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: target.id, question, history: boundedHistory(target.turns),
          overviewPeriod: target.overviewPeriod, contextToken: target.contextToken,
          requestId, turnstileToken: challenge && verification.status === "ready" ? verification.token : undefined,
        }),
      });
      const answer = await response.json() as AskResponse;
      if (controller.signal.aborted) return;
      // Keep the ID if admission is unknown, including a D1 timeout with an ambiguous commit.
      if (answer.status !== "error" || answer.code !== "admission_unavailable") uncertainRequest.current = null;
      if (answer.allowance) setAllowance(answer.allowance);
      if (answer.status === "error") {
        if (answer.code === "ai_disabled" || answer.code === "forbidden" || answer.code === "dataset_unavailable") {
          setBlocked(answer.code === "dataset_unavailable" ? "unavailable" : answer.code);
          return;
        }
        const treatment = knownErrors[answer.code] ?? { title: "The analysis could not be completed", retry: true };
        const wait = Number(response.headers.get("Retry-After"));
        setFailure({ ...treatment, detail: wait > 0
          && answer.code !== "visitor_daily_limit" && answer.code !== "global_daily_limit"
          ? answer.message + " Try again in " + Math.ceil(wait) + " seconds."
          : answer.message });
        return;
      }
      if (!response.ok) throw new Error("Unexpected response.");
      const mock = response.headers.get("X-Finsight-Preview") === "scripted";
      const next = { ...target, contextToken: answer.contextToken, turns: [...target.turns, { question, answer, mock }] };
      setThread(next);
      setThreads((current) => [next, ...current.filter(({ id }) => id !== next.id)].slice(0, 15));
      history.replaceState(null, "", "/ask?" + new URLSearchParams({ thread: next.id }));
      setDraft("");
    } catch {
      if (!controller.signal.aborted) setFailure({ title: "Could not reach Ask FinSight", detail: "Your question is still in the composer.", retry: true });
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setPending(null);
        if (challenge && !controller.signal.aborted) refreshVerification();
      }
    }
  }

  const activity = <div className="thread-nav">
    <button type="button" className="new-thread" disabled={!!pending} onClick={() => openThread(freshThread())}><Plus size={16} aria-hidden /> New conversation</button>
    {!!threads.length && <><h2>Conversations</h2><ul>{threads.map((item) => <li key={item.id}>
      <button type="button" title={threadName(item)} className={item.id === thread.id ? "thread-active" : undefined}
        aria-current={item.id === thread.id ? "true" : undefined} disabled={!!pending} onClick={() => openThread(item)}>
        <MessageSquare size={14} aria-hidden /><span>{threadName(item)}</span>
      </button>
    </li>)}</ul></>}
  </div>;

  return shell(activity, <div className="workspace ask-workspace">
    <div className="ask-page-header">
      <h1>Ask FinSight</h1>
      <button type="button" className="button mobile-history" aria-expanded={mobileHistory} aria-controls="mobile-conversations"
        onClick={() => setMobileHistory(!mobileHistory)}><History size={15} aria-hidden /> Conversations</button>
    </div>
    {mobileHistory && <div id="mobile-conversations" className="mobile-history-panel">{activity}</div>}
    <div className={"thread-column" + (active ? " has-turns" : " empty-thread")}>
      {!active && <section className="ask-empty">
        <h2>Clarity behind every number.</h2>
        <p>Explore revenue, expenses and receivables with answers grounded in verified ledger records.</p>
      </section>}
      {thread.turns.map((turn, index) => <section className="conversation-turn" key={index}
        ref={index === thread.turns.length - 1 ? lastTurn : undefined}>
        <div className="user-question"><MessageSquare size={15} aria-hidden /><p>{turn.question}</p></div>
        <AnswerReport answer={turn.answer} mock={turn.mock} />
        {!pending && index === thread.turns.length - 1 && !!turn.answer.followUps.length && <div className="follow-ups" aria-label="Suggested follow-ups">
          {turn.answer.followUps.map((question) => <button className="button button-subtle" key={question} type="button" onClick={() => prefill(question)}>
            <ArrowRight size={14} aria-hidden />{question}
          </button>)}
        </div>}
      </section>)}
      {pending && <div className="conversation-turn">
        <div className="user-question"><MessageSquare size={15} aria-hidden /><p>{pending.question}</p></div>
        <p className="request-state" role="status" aria-live="polite">
          {challenge ? "Waiting for verification and a response…" : "Analysing the ledger…"}
        </p>
      </div>}
      {failure && <Notice title={failure.title} action={failure.retry && <button className="button" type="button" disabled={!submissionReady || !draft.trim()} onClick={() => void send()}>Retry</button>}>{failure.detail}</Notice>}
      <div className="composer-dock" ref={composerDock}>
        {!canSend && <div className="ask-availability" id="ask-availability" role="status">
          <span>{accessMessage[access]}</span>{access !== "checking" && <a href="/overview">Financial Overview <ArrowRight size={14} aria-hidden /></a>}
        </div>}
        <form className="composer" onSubmit={(event) => void send(event)}>
          <label className="sr-only" htmlFor="question">Financial question</label>
          <textarea id="question" ref={prompt} value={draft} maxLength={askLimits.questionChars} rows={2}
            placeholder={canSend ? "Ask a financial question…" : "Draft a financial question…"}
            aria-describedby={canSend ? undefined : "ask-availability"}
            readOnly={!!pending} onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }} />
          {canSend && challenge && allowance?.remaining !== 0 && <div className="composer-verification">
            <TurnstileWidget key={widgetVersion} challenge={challenge} onState={setVerification} />
            {verification.status !== "ready" && !pending && <p role="status">
              {verification.status === "checking" ? "Checking browser verification…" : "Browser verification is unavailable."}
            </p>}
            {verification.status === "failed" && !pending && <button type="button" className="button button-subtle"
              onClick={refreshVerification}>Retry verification</button>}
          </div>}
          {canSend && challenge?.verificationOnly && <p className="composer-verification">Release checks only. Financial inference is disabled.</p>}
          <div className="composer-actions">
            <span className="composer-context">
              {thread.overviewPeriod ? "Overview context · " + periodDisplay(thread.overviewPeriod) : "Synthetic GBP ledger · 2025–2026"}
              {allowance && <span role="status">{allowance.remaining} {allowance.remaining === 1 ? "question" : "questions"} left today · Resets at 00:00 UTC</span>}
            </span>
            <button className="send-button" type="submit" aria-label="Send question" disabled={!submissionReady || !!pending || !draft.trim()}>
              Send <ArrowUp size={16} aria-hidden />
            </button>
          </div>
        </form>
      </div>
      {!active && <section className="suggested-questions" aria-label="Suggested questions">
        <h3>Suggested questions</h3>
        <div className="suggested">
          {prompts.map(({ make, icon: Icon }) => {
            const question = make(thread.overviewPeriod ?? "2026");
            return <button key={question} type="button" onClick={() => prefill(question)}>
              <Icon size={18} aria-hidden /><span>{question}</span><ArrowRight size={15} aria-hidden />
            </button>;
          })}
        </div>
      </section>}
    </div>
  </div>);
}
