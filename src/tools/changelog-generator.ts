import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

type ChangeCategory = "Added" | "Changed" | "Fixed" | "Removed" | "Deprecated" | "Security";

interface ChangeEntry {
  category: ChangeCategory;
  message: string;
  scope?: string;
}

interface VersionBlock {
  version: string;
  date: string;
  entries: ChangeEntry[];
}

const CATEGORY_PATTERNS: { category: ChangeCategory; patterns: RegExp[] }[] = [
  {
    category: "Added",
    patterns: [/^feat/i, /^add/i, /^new/i, /^implement/i, /^introduce/i, /^create/i, /^support/i],
  },
  {
    category: "Fixed",
    patterns: [/^fix/i, /^bug/i, /^patch/i, /^resolve/i, /^correct/i, /^repair/i, /^hotfix/i],
  },
  {
    category: "Changed",
    patterns: [
      /^refactor/i, /^update/i, /^change/i, /^improve/i, /^enhance/i,
      /^modify/i, /^optimize/i, /^perf/i, /^style/i, /^chore/i, /^build/i, /^ci/i,
      /^docs/i, /^test/i, /^bump/i, /^upgrade/i, /^migrate/i,
    ],
  },
  {
    category: "Removed",
    patterns: [/^remove/i, /^delete/i, /^drop/i, /^deprecate.*remove/i, /^strip/i, /^clean/i],
  },
  {
    category: "Deprecated",
    patterns: [/^deprecat/i],
  },
  {
    category: "Security",
    patterns: [/^security/i, /^vuln/i, /^cve/i],
  },
];

function categorizeCommit(message: string): ChangeCategory {
  // Handle conventional commit format: type(scope): description
  const conventionalMatch = message.match(/^(\w+)(?:\(.*?\))?[!:]?\s*/);
  const prefix = conventionalMatch ? conventionalMatch[1] : message;

  for (const { category, patterns } of CATEGORY_PATTERNS) {
    for (const pattern of patterns) {
      if (pattern.test(prefix)) {
        return category;
      }
    }
  }
  return "Changed";
}

function parseScope(message: string): string | undefined {
  const match = message.match(/^\w+\(([^)]+)\)/);
  return match ? match[1] : undefined;
}

function cleanMessage(message: string): string {
  // Remove conventional commit prefix
  let cleaned = message.replace(/^\w+(?:\([^)]*\))?[!:]?\s*/, "");
  // Capitalize first letter
  if (cleaned.length > 0) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  // Remove trailing period if present
  cleaned = cleaned.replace(/\.$/, "");
  return cleaned || message;
}

function parseCommitMessages(messages: string[], version: string, date: string): VersionBlock {
  const entries: ChangeEntry[] = [];

  for (const raw of messages) {
    const msg = raw.trim();
    if (!msg) continue;

    const category = categorizeCommit(msg);
    const scope = parseScope(msg);
    const cleaned = cleanMessage(msg);

    entries.push({ category, message: cleaned, scope });
  }

  // Sort by category priority
  const categoryOrder: ChangeCategory[] = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"];
  entries.sort((a, b) => categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category));

  return { version, date, entries };
}

function formatChangelog(blocks: VersionBlock[], projectName?: string): string {
  const lines: string[] = [];

  lines.push("# Changelog");
  lines.push("");
  lines.push(
    `All notable changes to ${projectName ? `**${projectName}**` : "this project"} will be documented in this file.`
  );
  lines.push("");
  lines.push("The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),");
  lines.push("and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).");

  for (const block of blocks) {
    lines.push("");
    lines.push(`## [${block.version}] - ${block.date}`);

    // Group entries by category
    const grouped = new Map<ChangeCategory, ChangeEntry[]>();
    for (const entry of block.entries) {
      const existing = grouped.get(entry.category) ?? [];
      existing.push(entry);
      grouped.set(entry.category, existing);
    }

    const categoryOrder: ChangeCategory[] = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"];
    for (const cat of categoryOrder) {
      const entries = grouped.get(cat);
      if (!entries || entries.length === 0) continue;

      lines.push("");
      lines.push(`### ${cat}`);
      lines.push("");
      for (const entry of entries) {
        const scopePrefix = entry.scope ? `**${entry.scope}:** ` : "";
        lines.push(`- ${scopePrefix}${entry.message}`);
      }
    }
  }

  lines.push("");
  return lines.join("\n");
}

export function registerChangelogGenerator(server: McpServer): void {
  server.tool(
    "generate_changelog",
    "Generate CHANGELOG entries from git-style commit messages. Categorizes commits as Added/Changed/Fixed/Removed/Deprecated/Security and groups by version following Keep a Changelog format.",
    {
      versions: z
        .array(
          z.object({
            version: z.string().describe("Semantic version string, e.g. '1.2.0'"),
            date: z.string().describe("Release date in YYYY-MM-DD format"),
            commits: z.array(z.string()).describe("Array of git commit messages for this version"),
          })
        )
        .describe("Array of version objects, each containing version, date, and commit messages"),
      projectName: z.string().optional().describe("Optional project name for the changelog header"),
    },
    async ({ versions, projectName }) => {
      try {
        const blocks: VersionBlock[] = versions.map((v) =>
          parseCommitMessages(v.commits, v.version, v.date)
        );

        const changelog = formatChangelog(blocks, projectName);

        const summary = blocks.map((b) => ({
          version: b.version,
          date: b.date,
          totalEntries: b.entries.length,
          categories: Object.fromEntries(
            (["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"] as ChangeCategory[])
              .map((cat) => [cat, b.entries.filter((e) => e.category === cat).length])
              .filter(([, count]) => (count as number) > 0)
          ),
        }));

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ changelog, summary }, null, 2),
            },
          ],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text" as const, text: `Error generating changelog: ${message}` }],
          isError: true,
        };
      }
    }
  );
}
