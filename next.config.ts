import type { NextConfig } from "next";

const config: NextConfig = {
  // Native / heavy server-only packages must not be bundled.
  serverExternalPackages: ["better-sqlite3", "playwright", "pdfkit", "exceljs", "image-size"],
  poweredByHeader: false,
};
export default config;
