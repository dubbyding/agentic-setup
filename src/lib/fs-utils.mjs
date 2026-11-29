import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function readText(filePath, fallback = "") {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return fallback;
  }
}

export function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeText(filePath, content) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, "utf8");
}

export function writeJson(filePath, data) {
  writeText(filePath, JSON.stringify(data, null, 2) + "\n");
}

export function appendJsonl(filePath, entry) {
  ensureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, JSON.stringify(entry) + "\n", "utf8");
}

export function copyDirRecursive(srcDir, destDir, options = {}) {
  const { dryRun = false, filter = null } = options;
  const copied = [];
  if (!fs.existsSync(srcDir)) return copied;

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (filter && !filter(srcPath, entry)) continue;
    if (entry.isDirectory()) {
      copied.push(...copyDirRecursive(srcPath, destPath, options));
    } else {
      if (!dryRun) {
        ensureDir(path.dirname(destPath));
        fs.copyFileSync(srcPath, destPath);
      }
      copied.push(destPath);
    }
  }
  return copied;
}

/**
 * Replaces or appends a managed marker block without clobbering user content
 * outside the markers.
 */
export function upsertManagedBlock(existingContent, blockId, innerContent, options = {}) {
  const startMarker = `<!-- AGENTIC:BEGIN ${blockId} -->`;
  const endMarker = `<!-- AGENTIC:END ${blockId} -->`;
  const normalizedInner = innerContent.trim();
  const replacement = `${startMarker}\n${normalizedInner}\n${endMarker}`;

  const startIdx = existingContent.indexOf(startMarker);
  const endIdx = existingContent.indexOf(endMarker);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existingContent.slice(0, startIdx);
    const after = existingContent.slice(endIdx + endMarker.length);
    return `${before}${replacement}${after}`.replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
  }

  if (!existingContent.trim()) {
    const header = options.defaultHeader ? `${options.defaultHeader.trim()}\n\n` : "";
    return `${header}${replacement}\n`;
  }

  return `${existingContent.trimEnd()}\n\n${replacement}\n`;
}

export function resolveHome(p) {
  if (!p) return p;
  if (p.startsWith("~/") || p === "~") {
    return path.join(os.homedir(), p.slice(1));
  }
  return p;
}

export function fileExists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

export function toPosixPath(p) {
  return p.split(path.sep).join("/");
}

/**
 * Simple glob matcher supporting *, **, and ? for rule scope filtering.
 */
export function matchGlob(pattern, filePath) {
  const normFile = toPosixPath(filePath).replace(/^\.\//, "");
  const normPattern = toPosixPath(pattern).replace(/^\.\//, "");
  if (normPattern === "*" || normPattern === "**" || normPattern === "**/*") return true;

  let regexStr = "^";
  let i = 0;
  while (i < normPattern.length) {
    const ch = normPattern[i];
    if (ch === "*") {
      if (normPattern[i + 1] === "*") {
        if (normPattern[i + 2] === "/") {
          regexStr += "(?:.*/)?";
          i += 3;
        } else {
          regexStr += ".*";
          i += 2;
        }
      } else {
        regexStr += "[^/]*";
        i += 1;
      }
    } else if (ch === "?") {
      regexStr += "[^/]";
      i += 1;
    } else if (".+^${}()|[]\\".includes(ch)) {
      regexStr += `\\${ch}`;
      i += 1;
    } else {
      regexStr += ch;
      i += 1;
    }
  }
  regexStr += "$";
  return new RegExp(regexStr, "i").test(normFile);
}
