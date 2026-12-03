import { defineConfig } from "void/config";

// worker/void.config.ts と同じ形（理由のコメントはそちら）。違うのは Worker の名前だけ。
export default defineConfig({
  worker: {
    compatibility_date: "2026-11-01",
    compatibility_flags: ["nodejs_compat"],
  },
  cloudflare: {
    name: "marketing-mcp",
    workers_dev: true,
    routes: [],
    preview_urls: true,
    observability: {
      enabled: true,
      head_sampling_rate: 1,
      logs: { enabled: true, head_sampling_rate: 1, persist: true, invocation_logs: true },
    },
  },
});
