import type { CloudflareConfig } from "cf/config";

export default {
  worker: {
    "name": "veylo",
    "compatibilityDate": "2026-11-27",
    "observability": {
      "enabled": true
    },
    "assets": {
      "notFoundHandling": "single-page-application"
    }
  }
} satisfies CloudflareConfig;
