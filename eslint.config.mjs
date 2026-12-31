import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // テストが作る報告書（生成物）
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
  ]),
  // 「_」で始まる引数は、使わないことを明示したものとして扱う（useActionState に渡す関数の第1引数など）
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  // 書き方をそろえる（docs/rules/coding-style.md）
  {
    files: ["src/**/*.{ts,tsx}", "e2e/**/*.ts", "scripts/**/*.js", "jest.*.js", "playwright.config.ts"],
    rules: {
      semi: ["error", "never"],
      quotes: ["error", "single", { avoidEscape: true }],
    },
  },
  // 描くたびに .bind() し直した Server Action を渡すと、画面の準備の前に押されたときに、サーバーでの描画が終わらなくなる（src/lib/form-state.ts の FormAction）
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name=/^use(FormAction|ActionState)$/] > CallExpression[callee.property.name='bind']",
          message: "Server Action への .bind() は、フォームの部品に渡す側（サーバー側の部品）で行ってください",
        },
        // じかに呼ぶと、重ねる記号が何万個も続く文字で、長さの2乗の時間がかかる
        {
          selector: "CallExpression[callee.property.name='normalize']",
          message: "文字の幅をそろえるときは、src/lib/text.ts の evenWidth を使ってください",
        },
      ],
    },
  },
  // 確認と知らせは、画面の中に出す（docs/rules/architecture.md の「入力フォームとボタン」）
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "window", property: "confirm", message: "SubmitButton の confirm か、ask.ts の ask() を使ってください" },
        { object: "window", property: "alert", message: "ask.ts の tell() を使ってください" },
      ],
      "no-restricted-globals": ["error", "confirm", "alert"],
    },
  },
  // 別の人の画面を閉じ忘れないように、終わったら閉じる test を使う（docs/rules/testing.md）
  {
    files: ["e2e/**/*.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: ["@playwright/test", "playwright/test"].map((name) => ({ name, importNames: ["test", "default"], message: "./test の test を使ってください" })) },
      ],
    },
  },
  // Allow 'any' type in test files
  {
    files: ["**/__tests__/**", "**/*.test.*", "**/*.spec.*"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
]);

export default eslintConfig;
