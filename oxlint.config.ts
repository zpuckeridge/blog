import { defineConfig } from "oxlint";
import astro from "ultracite/oxlint/astro";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";

export default defineConfig({
  extends: [core, react, astro],
  jsPlugins: [
    { name: "react-doctor", specifier: "oxlint-plugin-react-doctor" },
  ],
  overrides: [
    {
      files: ["**/*.astro"],
      rules: {
        // Astro frontmatter allows `return Astro.redirect(...)` outside a function body.
        "unicorn/prefer-module": "off",
      },
    },
    {
      files: ["src/components/player.tsx"],
      rules: {
        // YouTube and other third-party iframes need full embed capabilities; sandbox blocks playback.
        "react-doctor/iframe-missing-sandbox": "off",
        "react/iframe-missing-sandbox": "off",
      },
    },
    {
      files: ["src/components/contributions-graph-skeleton.tsx"],
      rules: {
        // Block-level skeleton layout; <output> is phrasing-only and cannot wrap the heatmap grid.
        "jsx_a11y/prefer-tag-over-role": "off",
      },
    },
  ],
});
