import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["tests/*.d1.test.ts"], testTimeout: 120_000 } });
