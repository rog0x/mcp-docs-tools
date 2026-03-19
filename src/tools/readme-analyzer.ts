import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

interface SectionCheck {
  name: string;
  found: boolean;
  aliases: string[];
}

interface AnalysisResult {
  score: number;
  foundSections: string[];
  missingSections: string[];
  suggestions: string[];
  wordCount: number;
  hasTitle: boolean;
  hasBadges: boolean;
  hasTableOfContents: boolean;
  hasCodeBlocks: boolean;
  hasLinks: boolean;
}

const REQUIRED_SECTIONS: { name: string; aliases: string[] }[] = [
  { name: "Installation", aliases: ["install", "installing", "setup", "getting started", "quick start"] },
  { name: "Usage", aliases: ["usage", "how to use", "basic usage", "examples", "guide"] },
  { name: "License", aliases: ["license", "licensing"] },
  { name: "Description", aliases: ["description", "about", "overview", "introduction", "what is"] },
  { name: "Contributing", aliases: ["contributing", "contribute", "development", "how to contribute"] },
  { name: "API", aliases: ["api", "api reference", "api documentation", "methods", "endpoints", "reference"] },
  { name: "Configuration", aliases: ["configuration", "config", "options", "settings", "environment variables"] },
  { name: "Requirements", aliases: ["requirements", "prerequisites", "dependencies", "system requirements"] },
  { name: "Changelog", aliases: ["changelog", "changes", "release notes", "versions", "history"] },
  { name: "Testing", aliases: ["testing", "tests", "test", "running tests"] },
];

function analyzeReadme(content: string): AnalysisResult {
  const lines = content.split("\n");
  const lowerContent = content.toLowerCase();

  // Check for title (first H1)
  const hasTitle = /^#\s+.+/m.test(content);

  // Check for badges (common badge patterns)
  const hasBadges = /\[!\[.+\]\(.+\)\]\(.+\)/.test(content) || /!\[.+\]\(https:\/\/img\.shields\.io/.test(content);

  // Check for table of contents
  const hasTableOfContents =
    /table of contents/i.test(content) || (content.match(/^-\s+\[.+\]\(#.+\)/gm)?.length ?? 0) >= 3;

  // Check for code blocks
  const hasCodeBlocks = /```[\s\S]*?```/.test(content);

  // Check for links
  const hasLinks = /\[.+\]\(.+\)/.test(content);

  // Word count (excluding code blocks and markdown syntax)
  const textOnly = content
    .replace(/```[\s\S]*?```/g, "")
    .replace(/[#*_`\[\]()>|-]/g, " ");
  const wordCount = textOnly.split(/\s+/).filter((w) => w.length > 0).length;

  // Extract all headings
  const headings: string[] = [];
  for (const line of lines) {
    const headingMatch = line.match(/^#{1,6}\s+(.+)/);
    if (headingMatch) {
      headings.push(headingMatch[1].trim().toLowerCase());
    }
  }

  // Check sections
  const checks: SectionCheck[] = REQUIRED_SECTIONS.map((section) => {
    const allTerms = [section.name.toLowerCase(), ...section.aliases];
    const found = allTerms.some(
      (term) =>
        headings.some((h) => h.includes(term)) || lowerContent.includes(`## ${term}`)
    );
    return { name: section.name, found, aliases: section.aliases };
  });

  const foundSections = checks.filter((c) => c.found).map((c) => c.name);
  const missingSections = checks.filter((c) => !c.found).map((c) => c.name);

  // Calculate score
  let score = 0;
  const totalChecks = REQUIRED_SECTIONS.length + 5; // sections + structural elements

  // Section scores (weighted: some sections matter more)
  const criticalSections = ["Installation", "Usage", "License", "Description"];
  for (const section of checks) {
    if (section.found) {
      score += criticalSections.includes(section.name) ? 2 : 1;
    }
  }
  const maxSectionScore = criticalSections.length * 2 + (REQUIRED_SECTIONS.length - criticalSections.length);

  // Structural scores
  if (hasTitle) score += 1;
  if (hasBadges) score += 0.5;
  if (hasTableOfContents) score += 0.5;
  if (hasCodeBlocks) score += 1;
  if (hasLinks) score += 0.5;
  if (wordCount > 100) score += 0.5;
  if (wordCount > 500) score += 0.5;

  const maxScore = maxSectionScore + 4.5;
  const normalizedScore = Math.min(100, Math.round((score / maxScore) * 100));

  // Generate suggestions
  const suggestions: string[] = [];
  if (!hasTitle) suggestions.push("Add a clear project title as an H1 heading at the top.");
  if (!hasBadges)
    suggestions.push("Add status badges (build, coverage, npm version) for quick project health visibility.");
  if (!hasTableOfContents && wordCount > 300)
    suggestions.push("Add a Table of Contents for easier navigation since the README is long.");

  for (const missing of missingSections) {
    const section = REQUIRED_SECTIONS.find((s) => s.name === missing);
    if (criticalSections.includes(missing)) {
      suggestions.push(`[Critical] Add a "${missing}" section - this is essential for users.`);
    } else {
      suggestions.push(`[Recommended] Add a "${missing}" section to improve completeness.`);
    }
  }

  if (!hasCodeBlocks) suggestions.push("Include code examples in fenced code blocks to help users get started.");
  if (wordCount < 50) suggestions.push("The README is very short. Expand it with more detail about the project.");

  return {
    score: normalizedScore,
    foundSections,
    missingSections,
    suggestions,
    wordCount,
    hasTitle,
    hasBadges,
    hasTableOfContents,
    hasCodeBlocks,
    hasLinks,
  };
}

export function registerReadmeAnalyzer(server: McpServer): void {
  server.tool(
    "analyze_readme",
    "Analyze a README.md file content: check for required sections (install, usage, license), rate completeness 0-100, and suggest missing sections.",
    {
      content: z.string().describe("The full text content of the README.md file to analyze"),
    },
    async ({ content }) => {
      try {
        const result = analyzeReadme(content);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text" as const, text: `Error analyzing README: ${message}` }],
          isError: true,
        };
      }
    }
  );
}
