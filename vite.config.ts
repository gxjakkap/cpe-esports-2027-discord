import { defineConfig } from "vite-plus";

// drizzle/ is drizzle-kit output: keep it byte-for-byte as generated.
const ignorePatterns = ["node_modules/**", "data/**", "drizzle/**"];

export default defineConfig({
  fmt: {
    ignorePatterns,
    printWidth: 100,
  },
  lint: {
    ignorePatterns,
    options: {
      typeAware: true,
      typeCheck: false,
    },
  },
  staged: {
    "*.{js,ts,json,jsonc,md}": "vp check --fix",
  },
  test: {
    clearMocks: true,
    environment: "node",
    include: ["src/**/__test__/**/*.test.ts"],
    restoreMocks: true,
  },
});
