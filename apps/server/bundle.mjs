import { build } from "esbuild";

await build({
  entryPoints: ["dist/index.js"],
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  minify: true,
  outfile: "dist/server.mjs",
  external: [
    "@libsql/client",
    "pdfkit",
    "nodemailer",
    "google-auth-library",
    "web-push",
    "pino",
    "pino-http",
  ],
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});
