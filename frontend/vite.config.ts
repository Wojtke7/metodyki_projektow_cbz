import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg"],
      workbox: {
        globIgnores: ["**/reverb.worker-*.js"],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/reverb\.worker-[\w-]+\.js$/,
            handler: "CacheFirst",
            options: {
              cacheName: "reverb-worker",
              expiration: { maxEntries: 2 },
            },
          },
        ],
      },
      manifest: {
        name: "Proste Fakty",
        short_name: "Proste Fakty",
        lang: "pl",
        display: "standalone",
        theme_color: "#142D63",
        background_color: "#F1F5FA",
        icons: [
          {
            src: "favicon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
