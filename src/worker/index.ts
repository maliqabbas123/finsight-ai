import { demo } from "../shared/demo";
import { DatasetUnavailableError, getReadyDataset, openAnalytics } from "./analytics";
import { AnalyticsInputError } from "./analytics/periods";
import { parseOverviewRequest } from "./overview-request";
import { askStatus, handleAsk } from "./agent/endpoint";
import type { AskEnvironment } from "./agent/endpoint";

type Env = AskEnvironment;

const headers = { "Cache-Control": "no-store" };

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ask") return handleAsk(request, env);
    if (url.pathname !== "/api/status" && url.pathname !== "/api/overview") {
      return Response.json({ error: "not_found" }, { status: 404, headers });
    }
    if (request.method !== "GET") {
      return Response.json({ error: "method_not_allowed" }, { status: 405, headers: { ...headers, Allow: "GET" } });
    }
    if (url.pathname === "/api/status") {
      try {
        const { version, digest } = await getReadyDataset(env.DB);
        const statusHeaders = new Headers(headers);
        const assistant = await askStatus(request, env, statusHeaders);
        return Response.json({ status: "ready", ...demo, snapshot: { version, digest }, ...assistant }, { headers: statusHeaders });
      } catch {
        return Response.json({ status: "dataset_unavailable" }, { status: 503, headers });
      }
    }
    try {
      const input = parseOverviewRequest(url.searchParams);
      const analytics = await openAnalytics(env.DB);
      return Response.json(await analytics.overview(input), { headers });
    } catch (error) {
      if (error instanceof AnalyticsInputError) {
        return Response.json({ error: "invalid_input", message: error.message }, { status: 400, headers });
      }
      if (error instanceof DatasetUnavailableError) {
        return Response.json({ error: "dataset_unavailable" }, { status: 503, headers });
      }
      return Response.json({ error: "analytics_unavailable" }, { status: 500, headers });
    }
  },
} satisfies ExportedHandler<Env>;
