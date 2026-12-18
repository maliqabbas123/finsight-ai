import { ChartNoAxesCombined, Columns3, Database, MessageSquare } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { demo } from "../shared/demo";
import type { AskAccess, AskChallenge } from "../shared/assistant";
import { Ask } from "./ask";
import { Overview } from "./overview";
import "./styles.css";

function App() {
  const ask = window.location.pathname === "/ask";
  const [status, setStatus] = useState<"checking" | "ready" | "unavailable">("checking");
  const [preview, setPreview] = useState(false);
  const [assistant, setAssistant] = useState<AskAccess | "checking" | "unavailable">("checking");
  const [challenge, setChallenge] = useState<AskChallenge>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/status", { signal: controller.signal }).then(async (response) => {
      setPreview(response.headers.get("X-Finsight-Preview") === "scripted");
      setStatus(response.ok ? "ready" : "unavailable");
      const payload = response.ok ? await response.json() as { askAccess?: unknown; turnstile?: AskChallenge } : undefined;
      const access = payload?.askAccess;
      if (!controller.signal.aborted) {
        setChallenge(payload?.turnstile);
        setAssistant(access === "available" || access === "ai_disabled" || access === "forbidden" ? access : "unavailable");
      }
    }).catch(() => {
      if (!controller.signal.aborted) {
        setStatus("unavailable");
        setAssistant("unavailable");
      }
    });
    return () => controller.abort();
  }, []);

  const shell = (activity: ReactNode, content: ReactNode) => <div className="app-shell">
    <a href="#main-content" className="skip-link">Skip to content</a>
    <aside className="sidebar">
      <a href="/overview" className="brand">
        <span className="brand-mark"><ChartNoAxesCombined size={21} strokeWidth={1.8} aria-hidden /></span>
        <span>FinSight <b>AI</b></span>
      </a>
      <nav className="main-nav" aria-label="Workspace navigation">
        <a href="/overview" aria-current={!ask ? "page" : undefined}><Columns3 size={17} strokeWidth={1.65} aria-hidden /> <span>Financial Overview</span></a>
        <a href="/ask" aria-current={ask ? "page" : undefined}><MessageSquare size={17} strokeWidth={1.65} aria-hidden /> <span>Ask FinSight</span></a>
      </nav>
      <div className="sidebar-activity">{activity}</div>
      <div className="sidebar-footer">
        <Database size={16} strokeWidth={1.65} aria-hidden />
        <div><strong>Synthetic ledger</strong><small>2025–2026 · GBP</small></div>
      </div>
    </aside>
    <div className="app-body">
      <header className="top-bar">
        <span className="workspace-company">{demo.company}</span>
        <span className={"dataset-state " + status} aria-live="polite">
          <i aria-hidden />{status === "ready" ? "Synthetic data" : status === "checking" ? "Checking ledger" : "Ledger unavailable"}
        </span>
      </header>
      <main id="main-content" tabIndex={-1}>
        {preview && <div className="preview-bar">Development preview · Local D1 · Scripted assistant</div>}
        {content}
      </main>
    </div>
  </div>;

  return ask ? <Ask shell={shell} availability={assistant} challenge={challenge} /> : shell(null, <Overview />);
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing application mount point.");
createRoot(root).render(<App />);
