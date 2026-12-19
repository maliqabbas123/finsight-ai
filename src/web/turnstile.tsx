import { useEffect, useRef } from "react";
import type { AskChallenge } from "../shared/assistant";

export type ChallengeState =
  | { status: "checking" | "failed" }
  | { status: "ready"; token: string };

type Turnstile = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string | undefined;
  remove: (widget: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
    [callback: `finsightTurnstileReady${number}`]: (() => void) | undefined;
  }
}
const scriptUrl = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<Turnstile> | undefined;
let attempt = 0;

function diagnostic(event: string, code?: unknown) {
  const value = typeof code === "string" || typeof code === "number" ? String(code) : "";
  // Only the documented six-digit callback code may come from Turnstile.
  console.warn("[FinSight Turnstile]", /^\d{6}$/.test(value) ? { event, code: value } : { event });
}

function loadWidget() {
  const browser = window;
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const callbackName = `finsightTurnstileReady${++attempt}` as const;
    let settled = false;
    const timeout = browser.setTimeout(() => failed("script_ready_timeout"), 10_000);

    function finish() {
      settled = true;
      browser.clearTimeout(timeout);
      script.onerror = null;
      delete browser[callbackName];
    }
    function failed(event: string) {
      if (settled) return;
      finish();
      script.remove();
      diagnostic(event);
      reject(new Error("Verification script unavailable"));
    }
    // The async script signals API readiness through Cloudflare's explicit onload callback.
    // turnstile.ready() can throw for an async script even after the browser's load event.
    browser[callbackName] = () => {
      if (settled) return;
      const api = browser.turnstile;
      if (typeof api?.render !== "function" || typeof api.remove !== "function") {
        failed("script_api_unavailable");
        return;
      }
      finish();
      resolve(api);
    };
    script.src = `${scriptUrl}&onload=${callbackName}`;
    script.async = true;
    script.onerror = () => failed("script_load_failed");
    try {
      document.head.appendChild(script);
    } catch {
      failed("script_setup_failed");
    }
  }).catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export function mountTurnstileWidget(container: HTMLElement, { siteKey, action }: AskChallenge, onState: (state: ChallengeState) => void) {
  let mounted = true;
  let removeWidget: (() => void) | undefined;
  const active = () => mounted && container.isConnected;
  const update = (state: ChallengeState) => { if (active()) onState(state); };
  const fail = (event: string, code?: unknown) => {
    if (!active()) return;
    diagnostic(event, code);
    update({ status: "failed" });
  };
  update({ status: "checking" });
  void loadWidget().then((api) => {
    if (!active()) return;
    try {
      const id = api.render(container, {
        sitekey: siteKey, action, appearance: "interaction-only",
        size: window.matchMedia("(max-width: 355px)").matches ? "compact" : "flexible",
        retry: "never", "refresh-expired": "auto", "refresh-timeout": "manual", "response-field": false,
        callback: (token: string) => update({ status: "ready", token }),
        "expired-callback": () => update({ status: "checking" }),
        "error-callback": (code: unknown) => { fail("widget_error", code); return true; },
        "timeout-callback": () => fail("widget_timeout"),
        "unsupported-callback": () => fail("widget_unsupported"),
      });
      if (!id) {
        fail("render_missing_widget");
        return;
      }
      removeWidget = () => {
        try {
          api.remove(id);
        } catch {
          diagnostic("cleanup_exception");
        }
      };
      if (!mounted) removeWidget();
    } catch {
      fail("render_exception");
    }
  }, () => update({ status: "failed" }));

  return () => {
    mounted = false;
    removeWidget?.();
    removeWidget = undefined;
  };
}

export function TurnstileWidget({ challenge, onState }: { challenge: AskChallenge; onState: (state: ChallengeState) => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const { siteKey, action } = challenge;
  useEffect(() => {
    if (slot.current) return mountTurnstileWidget(slot.current, { siteKey, action }, onState);
  }, [siteKey, action, onState]);
  return <div className="verification-widget" ref={slot} />;
}
