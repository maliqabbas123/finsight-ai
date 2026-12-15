import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["dist/**", ".wrangler/**", "coverage/**", "experiments/**"] },
  { ...js.configs.recommended, files: ["*.js"] },
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: ["**/*.{ts,tsx}"] })),
];
