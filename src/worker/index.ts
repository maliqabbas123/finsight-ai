import { demo } from "../shared/demo";

type Env = { DB: D1Database; AI_ENABLED?: string };

const headers = { "Cache-Control": "no-store" };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/status") {
      return Response.json({ error: "not_found" }, { status: 404, headers });
    }
    if (request.method !== "GET") {
      return Response.json({ error: "method_not_allowed" }, { status: 405, headers: { ...headers, Allow: "GET" } });
    }
    try {
      const snapshot = await env.DB.prepare(
        "SELECT version, digest FROM demo_dataset WHERE id = 1 AND status = 'ready'",
      ).first<{ version: string; digest: string }>();
      if (!snapshot) return Response.json({ status: "dataset_unavailable" }, { status: 503, headers });
      return Response.json({ status: "ready", ...demo, snapshot }, { headers });
    } catch {
      return Response.json({ status: "dataset_unavailable" }, { status: 503, headers });
    }
  },
} satisfies ExportedHandler<Env>;
