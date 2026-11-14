import nextConfig from "eslint-config-next/core-web-vitals";

const eslintConfig = [
  {
    ignores: [".next-e2e-*/**", "playwright-report/**", "test-results/**"],
  },
  ...nextConfig,
];

export default eslintConfig;
