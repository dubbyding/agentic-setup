#!/usr/bin/env bash
set -euo pipefail

# Agentic Setup one-line installer (macOS / Linux / WSL / Git Bash)
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.sh | bash
# Optional env vars:
#   AGENTIC_REPO           Git repo URL (default: https://github.com/dubbyding/agentic-setup.git)
#   AGENTIC_BRANCH         Git branch   (default: main)
#   AGENTIC_HOME           Install dir  (default: $HOME/.agentic-setup)
#   AGENTIC_BIN_DIR        Shim bin dir (default: $HOME/.local/bin)
#   AGENTIC_TARGETS        Comma-separated harness targets (default: all)
#   AGENTIC_SKIP_GLOBAL    Set to 1 to skip `agentic install-global`
#   AGENTIC_NO_MODIFY_PATH Set to 1 to skip modifying shell profile files

REPO_URL="${AGENTIC_REPO:-https://github.com/dubbyding/agentic-setup.git}"
BRANCH="${AGENTIC_BRANCH:-main}"
INSTALL_DIR="${AGENTIC_HOME:-$HOME/.agentic-setup}"
BIN_DIR="${AGENTIC_BIN_DIR:-$HOME/.local/bin}"
TARGETS="${AGENTIC_TARGETS:-}"
SKIP_GLOBAL="${AGENTIC_SKIP_GLOBAL:-0}"
NO_MODIFY_PATH="${AGENTIC_NO_MODIFY_PATH:-0}"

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

append_path_if_missing() {
  local rc_file="$1"
  local line="$2"
  mkdir -p "$(dirname "$rc_file")"
  touch "$rc_file"
  if grep -Fq "$BIN_DIR" "$rc_file" 2>/dev/null; then
    return 1
  fi
  printf "\n# Added by agentic-setup installer\n%s\n" "$line" >> "$rc_file"
  return 0
}

PRIMARY_RC=""
UPDATED_RCS=()

if [ "$NO_MODIFY_PATH" != "1" ]; then
  case ":${PATH}:" in
    *":${BIN_DIR}:"*)
      log "$BIN_DIR is already in PATH."
      ;;
    *)
      SHELL_NAME="$(basename "${SHELL:-}")"
      case "$SHELL_NAME" in
        zsh)
          PRIMARY_RC="$HOME/.zshrc"
          if append_path_if_missing "$HOME/.zshrc" "export PATH=\"$BIN_DIR:\$PATH\""; then
            UPDATED_RCS+=("$HOME/.zshrc")
          fi
          ;;
        fish)
          PRIMARY_RC="$HOME/.config/fish/config.fish"
          if append_path_if_missing "$HOME/.config/fish/config.fish" "fish_add_path \"$BIN_DIR\""; then
            UPDATED_RCS+=("$HOME/.config/fish/config.fish")
          fi
          ;;
        bash)
          PRIMARY_RC="$HOME/.bashrc"
          if append_path_if_missing "$HOME/.bashrc" "export PATH=\"$BIN_DIR:\$PATH\""; then
            UPDATED_RCS+=("$HOME/.bashrc")
          fi
          if [ -f "$HOME/.bash_profile" ] || [ "$(uname -s)" = "Darwin" ]; then
            if append_path_if_missing "$HOME/.bash_profile" "export PATH=\"$BIN_DIR:\$PATH\""; then
              UPDATED_RCS+=("$HOME/.bash_profile")
            fi
          fi
          ;;
        *)
          PRIMARY_RC="$HOME/.profile"
          if append_path_if_missing "$HOME/.profile" "export PATH=\"$BIN_DIR:\$PATH\""; then
            UPDATED_RCS+=("$HOME/.profile")
          fi
          ;;
      esac

      if [ "${#UPDATED_RCS[@]}" -gt 0 ]; then
        log "Added $BIN_DIR to PATH in: ${UPDATED_RCS[*]}"
      fi
      ;;
  esac
fi

export PATH="$BIN_DIR:$PATH"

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

if [ -n "$PRIMARY_RC" ] && [ "${#UPDATED_RCS[@]}" -gt 0 ]; then
  printf "\nPATH was updated automatically. Reload your current shell (or open a new terminal):\n"
  printf "  source \"%s\"\n" "$PRIMARY_RC"
fi

printf "\nDone! Bootstrap any single-folder repo or multi-repo workspace with:\n"
printf "  agentic init /path/to/your-project\n"
