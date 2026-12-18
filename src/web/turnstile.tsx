import { useEffect, useRef } from "react";
import type { AskChallenge } from "../shared/assistant";

export type ChallengeState =
  | { status: "checking" | "failed" }
  | { status: "ready"; token: string };

type Turnstile = {
  ready: (callback: () => void) => void;
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  remove: (widget: string) => void;
};

let loading: Promise<Turnstile> | undefined;
function loadWidget() {
  const browser = window as Window & { turnstile?: Turnstile };
  if (browser.turnstile) return Promise.resolve(browser.turnstile);
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const timeout = window.setTimeout(failed, 10_000);
    function failed() {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("Verification script unavailable"));
    }
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => {
      if (!browser.turnstile) return failed();
      window.clearTimeout(timeout);
      resolve(browser.turnstile);
    };
    script.onerror = failed;
    document.head.appendChild(script);
  }).catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export function TurnstileWidget({ challenge, onState }: { challenge: AskChallenge; onState: (state: ChallengeState) => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const { siteKey, action } = challenge;
  useEffect(() => {
    let mounted = true;
    let widget: string | undefined;
    let api: Turnstile | undefined;
    const update = (state: ChallengeState) => { if (mounted) onState(state); };
    void loadWidget().then((turnstile) => {
      api = turnstile;
      turnstile.ready(() => {
        if (!mounted || !slot.current) return;
        try {
          widget = turnstile.render(slot.current, {
            sitekey: siteKey, action, appearance: "interaction-only",
            size: window.matchMedia("(max-width: 355px)").matches ? "compact" : "flexible",
            retry: "never", "refresh-expired": "auto", "refresh-timeout": "manual", "response-field": false,
            callback: (token: string) => update({ status: "ready", token }),
            "expired-callback": () => update({ status: "checking" }),
            "error-callback": () => { update({ status: "failed" }); return true; },
            "timeout-callback": () => update({ status: "failed" }),
            "unsupported-callback": () => update({ status: "failed" }),
          });
        } catch {
          update({ status: "failed" });
        }
      });
    }).catch(() => update({ status: "failed" }));
    return () => {
      mounted = false;
      if (widget !== undefined) api?.remove(widget);
    };
  }, [siteKey, action, onState]);
  return <div className="verification-widget" ref={slot} />;
}
