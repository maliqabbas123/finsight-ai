import { afterEach, beforeEach, expect, it, vi } from "vitest";

const challenge = { siteKey: "mock-sitekey", action: "ask_finsight" };

function mockBrowser() {
  function script() {
    return { src: "", async: false, onload: undefined as (() => void) | undefined,
      onerror: null as (() => void) | null, remove: vi.fn() };
  }
  const scripts: ReturnType<typeof script>[] = [];
  const render = vi.fn<(container: HTMLElement, options: Record<string, unknown>) => string | undefined>(() => "widget-1");
  const remove = vi.fn<(widget: string) => void>();
  const ready = vi.fn(() => { throw new Error("ready() is unavailable for async scripts"); });
  const api = { render, remove, ready };
  const browser: Record<string, unknown> = {
    setTimeout, clearTimeout, matchMedia: () => ({ matches: false }), turnstile: api,
  };
  function callbackName(index = 0) {
    return new URL(scripts[index].src).searchParams.get("onload")!;
  }
  const appendChild = vi.fn((element: ReturnType<typeof script>) => {
    scripts.push(element);
    expect(typeof browser[callbackName(scripts.length - 1)]).toBe("function");
  });
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", { createElement: script, head: { appendChild } });
  const signalReady = (index = 0) => (browser[callbackName(index)] as () => void)();
  return { api, browser, scripts, appendChild, callbackName, signalReady };
}

const container = (isConnected = true) => ({ isConnected }) as HTMLElement;
async function flushCallbacks() {
  // Flush both the shared script promise and the subscription for each widget.
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("waits for Cloudflare's explicit readiness callback before rendering an async script", async () => {
  const { api, browser, scripts, signalReady, callbackName } = mockBrowser();
  const { mountTurnstileWidget } = await import("../src/web/turnstile");
  const slot = container();
  const state = vi.fn();
  const cleanup = mountTurnstileWidget(slot, challenge, state);

  expect(scripts).toHaveLength(1);
  expect(scripts[0].async).toBe(true);
  expect(new URL(scripts[0].src).searchParams.get("render")).toBe("explicit");
  expect(state).toHaveBeenCalledWith({ status: "checking" });
  scripts[0].onload?.();
  await vi.advanceTimersByTimeAsync(4_000);
  expect(api.render).not.toHaveBeenCalled();

  const name = callbackName();
  signalReady();
  await flushCallbacks();
  expect(browser[name]).toBeUndefined();
  expect(api.ready).not.toHaveBeenCalled();
  expect(api.render).toHaveBeenCalledExactlyOnceWith(slot, expect.objectContaining({ sitekey: challenge.siteKey, action: challenge.action }));
  (api.render.mock.calls[0][1].callback as (token: string) => void)("mock-challenge-token");
  expect(state).toHaveBeenLastCalledWith({ status: "ready", token: "mock-challenge-token" });
  cleanup();
  expect(api.remove).toHaveBeenCalledExactlyOnceWith("widget-1");
  expect(console.warn).not.toHaveBeenCalled();
});

it("shares the in-flight script across StrictMode-style cleanup and setup", async () => {
  const { api, scripts, signalReady } = mockBrowser();
  const { mountTurnstileWidget } = await import("../src/web/turnstile");
  const slot = container();
  const original = vi.fn();
  mountTurnstileWidget(slot, challenge, original)();
  const current = vi.fn();
  const cleanup = mountTurnstileWidget(slot, challenge, current);
  const detached = container(false);
  const detachedCleanup = mountTurnstileWidget(detached, challenge, vi.fn());

  expect(scripts).toHaveLength(1);
  signalReady();
  await flushCallbacks();
  expect(api.render).toHaveBeenCalledTimes(1);
  const { callback } = api.render.mock.calls[0][1] as { callback: (token: string) => void };
  cleanup();
  detachedCleanup();
  callback("stale-token");
  expect(original.mock.calls).toEqual([[{ status: "checking" }]]);
  expect(current.mock.calls).toEqual([[{ status: "checking" }]]);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith("widget-1");
});

it.each(["network error", "readiness timeout"] as const)("retries after a %s without letting the retired attempt settle the new one", async (failure) => {
  const { api, browser, scripts, signalReady, callbackName } = mockBrowser();
  const { mountTurnstileWidget } = await import("../src/web/turnstile");
  const state = vi.fn();
  const cleanup = mountTurnstileWidget(container(), challenge, state);
  const firstName = callbackName();
  const lateCallback = browser[firstName] as () => void;

  if (failure === "network error") scripts[0].onerror?.();
  else await vi.advanceTimersByTimeAsync(10_000);
  await flushCallbacks();
  expect(state).toHaveBeenLastCalledWith({ status: "failed" });
  expect(scripts[0].remove).toHaveBeenCalledOnce();
  expect(browser[firstName]).toBeUndefined();
  expect(console.warn).toHaveBeenCalledExactlyOnceWith("[FinSight Turnstile]", {
    event: failure === "network error" ? "script_load_failed" : "script_ready_timeout",
  });

  cleanup();
  const retryCleanup = mountTurnstileWidget(container(), challenge, vi.fn());
  expect(scripts).toHaveLength(2);
  expect(callbackName(1)).not.toBe(firstName);
  lateCallback();
  await flushCallbacks();
  expect(api.render).not.toHaveBeenCalled();
  signalReady(1);
  await flushCallbacks();
  expect(api.render).toHaveBeenCalledTimes(1);
  retryCleanup();
});

it("retries rendering with the loaded API after an initialization exception", async () => {
  const { api, scripts, signalReady } = mockBrowser();
  const { mountTurnstileWidget } = await import("../src/web/turnstile");
  api.render.mockImplementationOnce(() => { throw new Error("do not log this exception payload"); });
  const state = vi.fn();
  const cleanup = mountTurnstileWidget(container(), challenge, state);
  signalReady();
  await flushCallbacks();
  expect(state).toHaveBeenLastCalledWith({ status: "failed" });
  expect(console.warn).toHaveBeenCalledExactlyOnceWith("[FinSight Turnstile]", { event: "render_exception" });
  cleanup();

  const retryCleanup = mountTurnstileWidget(container(), challenge, vi.fn());
  await flushCallbacks();
  expect(scripts).toHaveLength(1);
  expect(api.render).toHaveBeenCalledTimes(2);
  retryCleanup();
});

it("accepts diagnostic error codes and drops callback payloads that could contain tokens", async () => {
  const { api, signalReady } = mockBrowser();
  const { mountTurnstileWidget } = await import("../src/web/turnstile");
  const state = vi.fn();
  const cleanup = mountTurnstileWidget(container(), challenge, state);
  signalReady();
  await flushCallbacks();
  const widgetError = api.render.mock.calls[0][1]["error-callback"] as (code: unknown) => boolean;
  expect(widgetError("110200")).toBe(true);
  expect(state).toHaveBeenLastCalledWith({ status: "failed" });
  expect(widgetError("opaque-challenge-token")).toBe(true);
  cleanup();
  widgetError(200500);
  expect(vi.mocked(console.warn).mock.calls).toEqual([
    ["[FinSight Turnstile]", { event: "widget_error", code: "110200" }],
    ["[FinSight Turnstile]", { event: "widget_error" }],
  ]);
});
