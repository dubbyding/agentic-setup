#!/usr/bin/env bash
set -euo pipefail

# Agentic Setup one-line installer (macOS / Linux / WSL / Git Bash)
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.sh | bash
# Optional env vars:
#   AGENTIC_REPO        Git repo URL (default: https://github.com/dubbyding/agentic-setup.git)
#   AGENTIC_BRANCH      Git branch   (default: main)
#   AGENTIC_HOME        Install dir  (default: $HOME/.agentic-setup)
#   AGENTIC_BIN_DIR     Shim bin dir (default: $HOME/.local/bin)
#   AGENTIC_TARGETS     Comma-separated harness targets (default: all)
#   AGENTIC_SKIP_GLOBAL Set to 1 to skip `agentic install-global`

REPO_URL="${AGENTIC_REPO:-https://github.com/dubbyding/agentic-setup.git}"
BRANCH="${AGENTIC_BRANCH:-main}"
INSTALL_DIR="${AGENTIC_HOME:-$HOME/.agentic-setup}"
BIN_DIR="${AGENTIC_BIN_DIR:-$HOME/.local/bin}"
TARGETS="${AGENTIC_TARGETS:-}"
SKIP_GLOBAL="${AGENTIC_SKIP_GLOBAL:-0}"

log() { printf "[agentic-setup] %s\n" "$*"; }
err() { printf "[agentic-setup] ERROR: %s\n" "$*" >&2; exit 1; }

command -v git >/dev/null 2>&1 || err "git is required but was not found in PATH."
command -v node >/dev/null 2>&1 || err "Node.js (>= 22.18) is required. Install from https://nodejs.org/"

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "${NODE_MAJOR:-0}" -lt 22 ]; then
  err "Node.js >= 22.18 is required for native TypeScript execution (found $(node --version))."
fi

if [ -d "$INSTALL_DIR/.git" ]; then
  log "Updating existing installation in $INSTALL_DIR..."
  git -C "$INSTALL_DIR" fetch origin "$BRANCH" --depth 1
  git -C "$INSTALL_DIR" checkout "$BRANCH" >/dev/null 2>&1 || true
  git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH"
else
  log "Cloning $REPO_URL ($BRANCH) into $INSTALL_DIR..."
  rm -rf "$INSTALL_DIR"
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
fi

chmod +x "$INSTALL_DIR/bin/agentic.mjs"

mkdir -p "$BIN_DIR"
cat > "$BIN_DIR/agentic" <<EOF
#!/usr/bin/env bash
exec node "$INSTALL_DIR/bin/agentic.mjs" "\$@"
EOF
chmod +x "$BIN_DIR/agentic"
log "Installed CLI shim at $BIN_DIR/agentic"

if [ "$SKIP_GLOBAL" != "1" ]; then
  log "Installing global agent configs (Antigravity, Claude Code, Codex, OpenClaw, Hermes)..."
  if [ -n "$TARGETS" ]; then
    node "$INSTALL_DIR/bin/agentic.mjs" install-global --targets "$TARGETS"
  else
    node "$INSTALL_DIR/bin/agentic.mjs" install-global
  fi
fi

log "Running environment doctor check..."
node "$INSTALL_DIR/bin/agentic.mjs" doctor "$INSTALL_DIR" || true

case ":${PATH}:" in
  *":${BIN_DIR}:"*) ;;
  *)
    printf "\nAdd %s to your PATH so you can run 'agentic' anywhere:\n" "$BIN_DIR"
    printf "  export PATH=\"%s:\$PATH\"\n" "$BIN_DIR"
    ;;
esac

printf "\nDone! Bootstrap any single-folder repo or multi-repo workspace with:\n"
printf "  agentic init /path/to/your-project\n"
