import next from "eslint-config-next/core-web-vitals";

export default [
  ...next,
  {
    files: ["src/**/*.{js,jsx,ts,tsx}", "scripts/**/*.ts"],
    rules: {
      "no-debugger": "error",
      "no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
      "no-unsafe-finally": "error",
      "no-constant-condition": "error",
    },
  },
];
