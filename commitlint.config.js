// One line only, no scope: `<type>: <message>`. See AGENTS.md.
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "body-empty": [2, "always"],
    "footer-empty": [2, "always"],
    "scope-empty": [2, "always"],
    "header-max-length": [2, "always", 72],
  },
};
