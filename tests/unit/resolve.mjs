// Lets Node's built-in test runner load this app's TypeScript modules: the "@/" alias and extensionless local imports.
// No framework, no browser, no network. Run: npm run test:unit
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith("@/") ? new URL(specifier.slice(2), root) : specifier.startsWith(".") && context.parentURL ? new URL(specifier, context.parentURL) : null;
    if (local && !existsSync(fileURLToPath(local)) && existsSync(fileURLToPath(local) + ".ts")) return next(`${local.href}.ts`, context);
    return next(local && specifier.startsWith("@/") ? local.href : specifier, context);
  },
});
