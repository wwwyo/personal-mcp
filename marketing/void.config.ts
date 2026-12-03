import { defineConfig } from "void/config";

// worker/void.config.ts と同じ形（observability などの理由はそちら）。違うのは名前と入口。
export default defineConfig({
  worker: {
    compatibility_date: "2026-11-01",
    compatibility_flags: ["nodejs_compat"],
  },
  cloudflare: {
    name: "marketing-mcp",
    // 入口は Access で守る独自ドメインだけにする。workers.dev と preview URL は Access の外なので閉じる
    // （Worker も JWT を確かめるので開いていても 403 だが、入口は 1 つにしておく）。wwwyo/apps と同じ形。
    // Void は workers_dev が false だとこの domain で readiness を確かめる。/__void/ready だけ Access を
    // Bypass にしてあるので、CI に Access の credential は要らない（docs/marketing.md）。
    routes: [{ pattern: "marketing-mcp.wwwyo.dev", custom_domain: true }],
    workers_dev: false,
    preview_urls: false,
    observability: {
      enabled: true,
      head_sampling_rate: 1,
      logs: { enabled: true, head_sampling_rate: 1, persist: true, invocation_logs: true },
    },
  },
});
