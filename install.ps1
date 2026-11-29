# Agentic Setup one-line installer for Windows PowerShell
# Usage:
#   irm https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.ps1 | iex
# Or with curl.exe:
#   curl.exe -fsSL https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.ps1 | powershell -NoProfile -Command -
#
# Optional env vars:
#   AGENTIC_REPO           Git repo URL (default: https://github.com/dubbyding/agentic-setup.git)
#   AGENTIC_BRANCH         Git branch   (default: main)
#   AGENTIC_HOME           Install dir  (default: $HOME\.agentic-setup)
#   AGENTIC_BIN_DIR        Shim bin dir (default: $HOME\.local\bin)
#   AGENTIC_TARGETS        Comma-separated harness targets (default: all)
#   AGENTIC_SKIP_GLOBAL    Set to "1" to skip `agentic install-global`
#   AGENTIC_NO_MODIFY_PATH Set to "1" to skip modifying User PATH

$ErrorActionPreference = "Stop"

$RepoUrl = if ($env:AGENTIC_REPO) { $env:AGENTIC_REPO } else { "https://github.com/dubbyding/agentic-setup.git" }
$Branch = if ($env:AGENTIC_BRANCH) { $env:AGENTIC_BRANCH } else { "main" }
$InstallDir = if ($env:AGENTIC_HOME) { $env:AGENTIC_HOME } else { Join-Path $HOME ".agentic-setup" }
$BinDir = if ($env:AGENTIC_BIN_DIR) { $env:AGENTIC_BIN_DIR } else { Join-Path $HOME ".local\bin" }
$Targets = $env:AGENTIC_TARGETS
$SkipGlobal = if ($env:AGENTIC_SKIP_GLOBAL) { $env:AGENTIC_SKIP_GLOBAL } else { "0" }
$NoModifyPath = if ($env:AGENTIC_NO_MODIFY_PATH) { $env:AGENTIC_NO_MODIFY_PATH } else { "0" }

function Write-Log($Message) {
  Write-Host "[agentic-setup] $Message"
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw "[agentic-setup] ERROR: git is required but was not found in PATH."
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "[agentic-setup] ERROR: Node.js (>= 22.18) is required. Install from https://nodejs.org/"
}

$NodeMajor = [int](node -p 'Number(process.versions.node.split(".")[0])')
if ($NodeMajor -lt 22) {
  $NodeVer = node --version
  throw "[agentic-setup] ERROR: Node.js >= 22.18 is required for native TypeScript execution (found $NodeVer)."
}

if (Test-Path (Join-Path $InstallDir ".git")) {
  Write-Log "Updating existing installation in $InstallDir..."
  git -C $InstallDir fetch origin $Branch --depth 1
  git -C $InstallDir checkout $Branch 2>$null
  git -C $InstallDir pull --ff-only origin $Branch
} else {
  Write-Log "Cloning $RepoUrl ($Branch) into $InstallDir..."
  if (Test-Path $InstallDir) {
    Remove-Item -Recurse -Force $InstallDir
  }
  git clone --depth 1 --branch $Branch $RepoUrl $InstallDir
}

New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

$Entrypoint = Join-Path $InstallDir "bin\agentic.mjs"
$CmdShim = Join-Path $BinDir "agentic.cmd"
"@echo off`r`nnode `"$Entrypoint`" %*`r`n" | Set-Content -Path $CmdShim -Encoding ASCII

Write-Log "Installed CLI shim at $CmdShim"

# Auto-add BinDir to User PATH (case-insensitive deduplication) and current PowerShell session
if ($NoModifyPath -ne "1") {
  $NormalizedBin = $BinDir.TrimEnd("\")
  $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not $UserPath) { $UserPath = "" }
  $PathParts = @($UserPath -split ";" | Where-Object { $_ -ne "" })
  $AlreadyInUserPath = @($PathParts | Where-Object { $_.TrimEnd("\") -ieq $NormalizedBin }).Count -gt 0

  if (-not $AlreadyInUserPath) {
    $NextUserPath = if ($UserPath) { "$UserPath;$BinDir" } else { $BinDir }
    [Environment]::SetEnvironmentVariable("Path", $NextUserPath, "User")
    Write-Log "Added $BinDir to your User PATH."
  } else {
    Write-Log "$BinDir is already in your User PATH."
  }

  $SessionParts = @($env:Path -split ";" | Where-Object { $_ -ne "" })
  $AlreadyInSession = @($SessionParts | Where-Object { $_.TrimEnd("\") -ieq $NormalizedBin }).Count -gt 0
  if (-not $AlreadyInSession) {
    $env:Path = "$BinDir;$env:Path"
  }
}

if ($SkipGlobal -ne "1") {
  Write-Log "Installing global agent configs (Antigravity, Claude Code, Codex, OpenClaw, Hermes)..."
  if ($Targets) {
    node $Entrypoint install-global --targets $Targets
  } else {
    node $Entrypoint install-global
  }
}

Write-Log "Running environment doctor check..."
try {
  node $Entrypoint doctor $InstallDir
} catch {
  # Doctor warnings (e.g., optional gh CLI) should not fail installation
}

Write-Host ""
Write-Host "Done! Bootstrap any single-folder repo or multi-repo workspace with:"
Write-Host "  agentic init C:\path\to\your-project"
