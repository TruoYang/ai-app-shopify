// Tiny liveness endpoint for uptime pingers (cron-job.org): a few bytes, no auth, no DB query.
export const loader = () =>
    new Response("ok", { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
