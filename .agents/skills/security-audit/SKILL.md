---
name: security-audit
description: >-
  Use this skill whenever the user asks for a security audit, vulnerability
  review, OWASP check, secret/dependency scan, or security hardening of a
  repository or PR. Delegates to the `security-auditor` specialist agent,
  leverages open-source security MCPs/scanners (OpenAudit, Semgrep, Trivy,
  Gitleaks, Trail of Bits skills), produces a prioritized report, and fixes
  approved findings with regression tests and learned security rules.
---

# Security Audit Workflow (On-Demand Specialist Audit)

Run this workflow whenever the user asks to audit a codebase, module, or PR for security vulnerabilities—or before shipping auth, payment, permission, or public API changes.

## 1. Check Available Open-Source Security Tooling & MCPs
Check `.agentic/plugins.manifest.json` and local scanners. Recommend enabling any of these **open-source** packs if the project handles auth, APIs, payments, or sensitive data:
- **`openaudit-security-mcp`** (`@openaudit/cli` — wraps **Semgrep** SAST + **Trivy** CVE/IaC + **Gitleaks** secrets in one local MCP server)
- **`semgrep-security-mcp`** (`uvx semgrep-mcp` — official Semgrep SAST MCP across 15+ languages)
- **`trailofbits-security`** (`trailofbits/skills` — Trail of Bits static-analysis & security auditing skills)

Enable/install on any user project via:
```bash
agentic plugins enable openaudit-security-mcp
agentic plugins enable trailofbits-security
agentic plugins install trailofbits-security
```
*(Set `"enableOptionalMcp": true` in `.agentic/plugins.manifest.json` and run `agentic sync` to emit the MCP config into `.agents/plugins/agentic-loop/mcp_config.json` and `.mcp.json`.)*

## 2. Run Deterministic Open-Source Scanners First
Before manual review, run any available read-only scanners (via active MCP tools or local CLI):
- **SAST**: Semgrep (`semgrep scan --config auto` or `semgrep` / `openaudit` MCP)
- **Dependencies / CVEs**: Trivy (`trivy fs .`), `npm audit`, `pip-audit`, `govulncheck`, or `cargo audit`
- **Secrets**: Gitleaks (`gitleaks detect --no-git` / `agentic review --all`)
- **IaC / Containers / CI**: Trivy config scan, check `Dockerfile`, `docker-compose.yml`, Terraform, and `.github/workflows/*.yml` (`permissions`, untrusted `issue_comment` triggers, script injection)

## 3. Delegate Deep Audit to `security-auditor` (Read-Only)
Invoke the **`security-auditor`** specialist agent (`reasoning-heavy` tier: Antigravity `pro`, Claude `opus`, Codex `high`) to inspect high-risk surfaces:
1. **Authentication & Authorization**: Broken access control, IDOR, missing ownership checks, JWT/session validation, privilege escalation.
2. **Injection & Input Validation**: SQL/NoSQL injection, OS command injection (`exec`/`spawn` with shell interpolation), XSS, SSRF, path traversal, prototype pollution.
3. **Secrets & Sensitive Data**: Hardcoded credentials, `.env` leaks, PII in logs/error stack traces, weak crypto or hardcoded salts/IVs.
4. **Dependencies & Supply Chain**: Known CVEs, unpinned CI actions, unsafe postinstall scripts, unverified external downloads.
5. **Infrastructure & Agent Safety**: Container root user, overly broad CORS/CSP, GitHub Actions `pull_request_target`/`issue_comment` abuse, MCP tool poisoning or overly permissive hooks.

## 4. Produce Prioritized Security Audit Report
Present a crisp, actionable table grouped by severity:
- **Critical**: Directly exploitable RCE, auth bypass, secret leak, or SQLi.
- **High**: IDOR, SSRF, stored XSS, high-severity CVE in reachable code, CI privilege escalation.
- **Medium**: Missing rate limiting, weak headers/CORS, verbose error leakage, defense-in-depth gaps.
- **Low / Hardening**: Minor hygiene improvements.

For each finding include: `Severity | Category (OWASP/CWE) | file:line | Attack Scenario | Recommended Fix`.

## 5. Remediate Approved Findings & Teach the Learning Loop
Once the user confirms which findings to fix:
1. Create a feature branch (`agent/security-audit-fixes`).
2. Hand code fixes to `implementer` and regression security tests (`GR-003`) to `verifier-tester`.
3. Record durable security lessons so the same vulnerability class is prevented in future PRs:
   ```bash
   agentic memory add --category security --title "..." --rule "..." --source-pr "security-audit"
   agentic sync
   ```
4. Pass **`pre-commit-review`** (`agentic review .`), verify all tests pass, and open a GitHub PR with the security audit summary.
