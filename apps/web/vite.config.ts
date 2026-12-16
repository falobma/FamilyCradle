import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      manifest: {
        name: "FamilyCradle",
        short_name: "FamilyCradle",
        description: "A shared daily journal for your baby and family.",
        theme_color: "#FBF7F2",
        background_color: "#FBF7F2",
        display: "standalone",
        icons: [
          {
            src: "/icons/familycradle.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
        shortcuts: [
          {
            name: "Catat susu",
            short_name: "Susu",
            url: "/today?quick=bottle",
          },
          {
            name: "Catat popok",
            short_name: "Popok",
            url: "/today?quick=diaper",
          },
          {
            name: "Mulai tidur",
            short_name: "Tidur",
            url: "/today?quick=sleep",
          },
          {
            name: "Catat aktivitas",
            short_name: "Catat",
            url: "/today?quick=open",
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        globPatterns: ["**/*.{css,html,js,png,svg,woff2}"],
        importScripts: ["/push-sw.js"],
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/react") ||
            id.includes("node_modules/scheduler")
          ) {
            return "vendor-react";
          }
          if (
            id.includes("node_modules/recharts") ||
            id.includes("node_modules/d3-")
          ) {
            return "vendor-recharts";
          }
          if (id.includes("node_modules/motion")) {
            return "vendor-motion";
          }
          if (
            id.includes("node_modules/i18next") ||
            id.includes("node_modules/react-i18next")
          ) {
            return "vendor-i18n";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://localhost:8080",
      "/healthz": "http://localhost:8080",
      "/readyz": "http://localhost:8080",
    },
  },
});
