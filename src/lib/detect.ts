import fs from "node:fs";
import path from "node:path";
import { fileExists, readJson, readText } from "./fs-utils.ts";
import type { ProjectDetection } from "./types.ts";

interface PackageJsonShape {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}

/**
 * Auto-detects languages, frameworks, package managers, test runners,
 * infrastructure, and Git hosting details in a target repository.
 */
export function detectProjectStack(targetDir: string): ProjectDetection {
  const root = path.resolve(targetDir);
  const stacks = new Set<string>();
  const frameworks = new Set<string>();
  const tools = new Set<string>();
  const verificationCommands: string[] = [];
  const signals: string[] = [];

  const pkgPath = path.join(root, "package.json");
  if (fileExists(pkgPath)) {
    const pkg = readJson<PackageJsonShape>(pkgPath, {});
    stacks.add("javascript");
    signals.push("package.json");

    const allDeps: Record<string, string> = {
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {}),
      ...(pkg.peerDependencies || {})
    };

    const pm = fileExists(path.join(root, "pnpm-lock.yaml"))
      ? "pnpm"
      : fileExists(path.join(root, "yarn.lock"))
        ? "yarn"
        : fileExists(path.join(root, "bun.lockb")) || fileExists(path.join(root, "bun.lock"))
          ? "bun"
          : "npm";
    tools.add(pm);

    if (fileExists(path.join(root, "tsconfig.json")) || allDeps.typescript) {
      stacks.add("typescript");
      signals.push("typescript");
    }
    if (allDeps.next) frameworks.add("nextjs");
    if (allDeps.react) frameworks.add("react");
    if (allDeps.vue || allDeps.nuxt) frameworks.add("vue");
    if (allDeps.svelte) frameworks.add("svelte");
    if (
      allDeps.tailwindcss ||
      fileExists(path.join(root, "tailwind.config.js")) ||
      fileExists(path.join(root, "tailwind.config.ts"))
    ) {
      tools.add("tailwind");
      frameworks.add("frontend-ui");
    }
    if (
      allDeps.react ||
      allDeps.next ||
      allDeps.vue ||
      allDeps.nuxt ||
      allDeps.svelte ||
      allDeps["@angular/core"] ||
      allDeps.astro
    ) {
      frameworks.add("frontend-ui");
    }
    if (allDeps.express || allDeps.fastify || allDeps.hono || allDeps["@nestjs/core"]) {
      frameworks.add("node-backend");
    }
    if (allDeps.prisma || allDeps["@prisma/client"] || allDeps["drizzle-orm"] || allDeps.pg || allDeps.mongoose) {
      tools.add("database-orm");
    }
    if (allDeps["@supabase/supabase-js"] || fileExists(path.join(root, "supabase"))) {
      tools.add("supabase");
      tools.add("database-orm");
    }
    if (allDeps["@sentry/node"] || allDeps["@sentry/nextjs"] || allDeps["@sentry/react"] || allDeps["@sentry/browser"]) {
      tools.add("sentry");
    }
    if (allDeps["@playwright/test"] || allDeps.playwright || allDeps.cypress) {
      tools.add("browser-e2e");
    }
    if (allDeps.vitest || allDeps.jest || allDeps.mocha) {
      tools.add("js-testing");
    }
    if (allDeps.stripe || allDeps["@stripe/stripe-js"]) {
      tools.add("payments");
    }
    if (allDeps["next-auth"] || allDeps["@clerk/nextjs"] || allDeps["@auth0/nextjs-auth0"] || allDeps["better-auth"]) {
      tools.add("auth");
    }

    const scripts = pkg.scripts || {};
    if (scripts.lint) verificationCommands.push(`${pm} run lint`);
    if (scripts.typecheck) verificationCommands.push(`${pm} run typecheck`);
    if (scripts.test) verificationCommands.push(`${pm} test`);
    if (scripts.build) verificationCommands.push(`${pm} run build`);
  }

  // Python detection
  const hasPyproject = fileExists(path.join(root, "pyproject.toml"));
  const hasRequirements = fileExists(path.join(root, "requirements.txt"));
  const hasSetupPy = fileExists(path.join(root, "setup.py"));
  if (hasPyproject || hasRequirements || hasSetupPy) {
    stacks.add("python");
    signals.push(hasPyproject ? "pyproject.toml" : hasRequirements ? "requirements.txt" : "setup.py");
    const pyText = `${readText(path.join(root, "pyproject.toml"))}\n${readText(path.join(root, "requirements.txt"))}`;
    if (/fastapi/i.test(pyText)) frameworks.add("fastapi");
    if (/django/i.test(pyText)) frameworks.add("django");
    if (/pytest/i.test(pyText)) {
      tools.add("pytest");
      verificationCommands.push("pytest");
    }
    if (/ruff/i.test(pyText)) {
      tools.add("ruff");
      verificationCommands.push("ruff check .");
    }
    if (/mypy|pyright/i.test(pyText)) {
      tools.add("python-typecheck");
    }
    if (fileExists(path.join(root, "uv.lock"))) tools.add("uv");
  }

  // Go detection
  if (fileExists(path.join(root, "go.mod"))) {
    stacks.add("go");
    signals.push("go.mod");
    verificationCommands.push("go test ./...");
  }

  // Rust detection
  if (fileExists(path.join(root, "Cargo.toml"))) {
    stacks.add("rust");
    signals.push("Cargo.toml");
    verificationCommands.push("cargo test");
  }

  // Docker / Cloud / Infra detection
  if (
    fileExists(path.join(root, "Dockerfile")) ||
    fileExists(path.join(root, "docker-compose.yml")) ||
    fileExists(path.join(root, "compose.yaml"))
  ) {
    tools.add("docker");
    signals.push("docker");
  }
  if (fileExists(path.join(root, "wrangler.toml")) || fileExists(path.join(root, "wrangler.jsonc"))) {
    tools.add("cloudflare");
    signals.push("cloudflare");
  }
  if (fileExists(path.join(root, "vercel.json"))) {
    tools.add("vercel");
    signals.push("vercel");
  }
  if (fileExists(path.join(root, "supabase"))) {
    tools.add("supabase");
    tools.add("database-orm");
    signals.push("supabase");
  }
  if (fileExists(path.join(root, "terraform")) || fileExists(path.join(root, "main.tf"))) {
    tools.add("terraform");
    signals.push("terraform");
  }
  if (fileExists(path.join(root, "k8s")) || fileExists(path.join(root, "helm"))) {
    tools.add("kubernetes");
    signals.push("kubernetes");
  }

  // GitHub Actions / GitHub repo detection
  if (fileExists(path.join(root, ".github"))) {
    tools.add("github");
    signals.push(".github");
  }

  let gitRemote = "";
  const gitConfigPath = path.join(root, ".git", "config");
  if (fileExists(gitConfigPath)) {
    const gitConfig = readText(gitConfigPath);
    const remoteMatch = gitConfig.match(/url\s*=\s*(.+)/);
    if (remoteMatch) {
      gitRemote = remoteMatch[1].trim();
      if (/github\.com/i.test(gitRemote)) tools.add("github");
    }
  }

  // Standalone HTML/CSS UI projects even without package.json
  if (
    fileExists(path.join(root, "index.html")) ||
    fileExists(path.join(root, "public", "index.html")) ||
    fileExists(path.join(root, "src", "App.tsx")) ||
    fileExists(path.join(root, "src", "App.jsx"))
  ) {
    frameworks.add("frontend-ui");
  }

  let topEntries: string[] = [];
  try {
    topEntries = fs.readdirSync(root).filter((n) => !n.startsWith("."));
  } catch {
    topEntries = [];
  }

  return {
    root,
    projectName: path.basename(root),
    stacks: [...stacks],
    frameworks: [...frameworks],
    tools: [...tools],
    signals,
    verificationCommands: [...new Set(verificationCommands)],
    gitRemote,
    isEmptyRepo: topEntries.length === 0 && signals.length === 0
  };
}
