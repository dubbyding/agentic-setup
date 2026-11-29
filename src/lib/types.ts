export interface ProjectDetection {
  root: string;
  projectName: string;
  stacks: string[];
  frameworks: string[];
  tools: string[];
  signals: string[];
  verificationCommands: string[];
  gitRemote: string;
  isEmptyRepo: boolean;
}

export interface LearnedRule {
  id: string;
  title: string;
  category: string;
  scope: string[];
  tags: string[];
  rule: string;
  rationale: string;
  badExample?: string;
  goodExample?: string;
  sourcePr: string;
  sourceUrl: string;
  status: "active" | "proposed" | "deprecated";
  deprecatedReason?: string;
  timesApplied: number;
  createdAt: string;
  updatedAt: string;
  origin?: "local" | "workspace" | "global";
}

export interface MemoryStore {
  version: string;
  scope: string;
  updatedAt: string;
  rules: LearnedRule[];
}

export interface McpServerConfig {
  command: string;
  args: string[];
  env?: Record<string, string>;
  optional?: boolean;
  note?: string;
}

export interface PluginInstallConfig {
  strategy: "git-skill-sync" | "cli-or-git" | "cli-only";
  repoUrl?: string;
  skillFolderName?: string;
  cliCommand?: string;
  cliArgs?: string[];
  npmPackage?: string;
  claudeMarketplace?: string[];
}

export interface PluginCatalogEntry {
  id: string;
  name: string;
  description: string;
  kind?: string;
  alwaysRecommend?: boolean;
  recommendOnMultiRepo?: boolean;
  matchStacks?: string[];
  matchFrameworks?: string[];
  matchTools?: string[];
  skills?: string[];
  repository?: string;
  install?: PluginInstallConfig;
  mcpServers?: Record<string, McpServerConfig>;
  rules?: string[];
  recommendedPackages?: Record<string, string[]>;
}

export interface PluginCatalog {
  version: string;
  plugins: PluginCatalogEntry[];
}

export interface ProjectManifest {
  version: string;
  projectName: string;
  detected: {
    stacks: string[];
    frameworks: string[];
    tools: string[];
    verificationCommands: string[];
  };
  enabledPlugins: string[];
  installedExternalPacks?: string[];
  enableOptionalMcp: boolean;
  customMcpServers: Record<string, McpServerConfig>;
}

export interface CodeFileEntry {
  path: string;
  directory: string;
  language: string;
  bytes: number;
  lines: number | null;
  isTest: boolean;
  doc: string;
  symbols: string[];
  imports: string[];
  usesEsm: boolean;
  usesCjs: boolean;
}

export interface DirectorySummary {
  fileCount: number;
  lines: number;
  languages: string[];
}

export interface CodebaseIndex {
  version: string;
  projectName: string;
  root: string;
  generatedAt: string;
  totals: {
    fileCount: number;
    totalLines: number;
    testFileCount: number;
  };
  byLanguage: Record<string, number>;
  byDirectory: Record<string, DirectorySummary>;
  conventions: string[];
  files: CodeFileEntry[];
}

export interface WorkspaceRepoRef {
  name: string;
  relPath: string;
  absPath: string;
}

export interface WorkspaceManifestRepo {
  name: string;
  relPath: string;
  path?: string;
  stacks?: string[];
  frameworks?: string[];
  enabledPlugins?: string[];
  fileCount?: number;
  totalLines?: number;
  gitRemote?: string;
}

export interface WorkspaceManifest {
  version: string;
  mode: "single" | "multi-repo";
  workspaceName: string;
  updatedAt: string;
  repos: WorkspaceManifestRepo[];
}

export type HarnessName = "antigravity" | "claude" | "codex" | "openclaw" | "hermes";

export interface CodexModelSpec {
  model: string;
  reasoningEffort: string;
}

export interface CanonicalAgentSpec {
  id: string;
  role: string;
  tier: string;
  writeAccess: boolean;
  conditional?: string;
  whenToUse: string;
  tools?: {
    claude?: string;
    antigravity?: {
      enableWriteTools: boolean;
      enableMCPTools: boolean;
    };
  };
  instructions: string[];
}

export interface ResolvedAgent extends CanonicalAgentSpec {
  enabled: boolean;
  models: {
    antigravity: string;
    claude: string;
    codex: CodexModelSpec;
    openclaw: string;
    hermes: string;
  };
}

export interface ReviewFinding {
  severity: "blocker" | "warning" | "info";
  ruleId: string;
  file: string;
  line: number;
  message: string;
}
