import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

interface EndpointParam {
  name: string;
  location: "path" | "query" | "header" | "body";
  type: string;
  required: boolean;
  description: string;
}

interface StatusCodeDoc {
  code: number;
  description: string;
  example?: string;
}

interface EndpointDoc {
  method: string;
  url: string;
  summary: string;
  description?: string;
  params: EndpointParam[];
  requestBody?: string;
  responseExample?: string;
  statusCodes: StatusCodeDoc[];
  tags?: string[];
  authentication?: string;
}

function generateEndpointMarkdown(endpoint: EndpointDoc): string {
  const lines: string[] = [];

  // Header
  lines.push(`### \`${endpoint.method.toUpperCase()} ${endpoint.url}\``);
  lines.push("");
  lines.push(endpoint.summary);
  if (endpoint.description) {
    lines.push("");
    lines.push(endpoint.description);
  }
  lines.push("");

  // Tags
  if (endpoint.tags && endpoint.tags.length > 0) {
    lines.push(`**Tags:** ${endpoint.tags.join(", ")}`);
    lines.push("");
  }

  // Authentication
  if (endpoint.authentication) {
    lines.push(`**Authentication:** ${endpoint.authentication}`);
    lines.push("");
  }

  // Parameters table
  const hasParams = endpoint.params.length > 0;
  if (hasParams) {
    lines.push("#### Parameters");
    lines.push("");
    lines.push("| Name | Location | Type | Required | Description |");
    lines.push("|------|----------|------|----------|-------------|");
    for (const param of endpoint.params) {
      lines.push(
        `| \`${param.name}\` | ${param.location} | \`${param.type}\` | ${param.required ? "Yes" : "No"} | ${param.description} |`
      );
    }
    lines.push("");
  }

  // Request body
  if (endpoint.requestBody) {
    lines.push("#### Request Body");
    lines.push("");
    lines.push("```json");
    lines.push(endpoint.requestBody);
    lines.push("```");
    lines.push("");
  }

  // Response example
  if (endpoint.responseExample) {
    lines.push("#### Response Example");
    lines.push("");
    lines.push("```json");
    lines.push(endpoint.responseExample);
    lines.push("```");
    lines.push("");
  }

  // Status codes
  if (endpoint.statusCodes.length > 0) {
    lines.push("#### Status Codes");
    lines.push("");
    lines.push("| Code | Description |");
    lines.push("|------|-------------|");
    for (const sc of endpoint.statusCodes) {
      lines.push(`| \`${sc.code}\` | ${sc.description} |`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

function generateFullApiDoc(
  endpoints: EndpointDoc[],
  apiTitle: string,
  baseUrl?: string,
  apiDescription?: string
): string {
  const lines: string[] = [];

  lines.push(`# ${apiTitle}`);
  lines.push("");

  if (apiDescription) {
    lines.push(apiDescription);
    lines.push("");
  }

  if (baseUrl) {
    lines.push(`**Base URL:** \`${baseUrl}\``);
    lines.push("");
  }

  // Table of contents
  lines.push("## Endpoints");
  lines.push("");
  for (const ep of endpoints) {
    const anchor = `${ep.method.toLowerCase()}-${ep.url.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}`;
    lines.push(`- [\`${ep.method.toUpperCase()} ${ep.url}\`](#${anchor})`);
  }
  lines.push("");

  lines.push("---");
  lines.push("");

  // Group by tags if available
  const tagged = new Map<string, EndpointDoc[]>();
  const untagged: EndpointDoc[] = [];

  for (const ep of endpoints) {
    if (ep.tags && ep.tags.length > 0) {
      const tag = ep.tags[0];
      const existing = tagged.get(tag) ?? [];
      existing.push(ep);
      tagged.set(tag, existing);
    } else {
      untagged.push(ep);
    }
  }

  if (tagged.size > 0) {
    for (const [tag, eps] of tagged) {
      lines.push(`## ${tag}`);
      lines.push("");
      for (const ep of eps) {
        lines.push(generateEndpointMarkdown(ep));
        lines.push("---");
        lines.push("");
      }
    }
  }

  if (untagged.length > 0) {
    if (tagged.size > 0) {
      lines.push("## Other");
      lines.push("");
    }
    for (const ep of untagged) {
      lines.push(generateEndpointMarkdown(ep));
      lines.push("---");
      lines.push("");
    }
  }

  return lines.join("\n");
}

const paramSchema = z.object({
  name: z.string().describe("Parameter name"),
  location: z.enum(["path", "query", "header", "body"]).describe("Where the parameter is sent"),
  type: z.string().describe("Data type, e.g. 'string', 'integer', 'boolean'"),
  required: z.boolean().describe("Whether the parameter is required"),
  description: z.string().describe("Description of the parameter"),
});

const statusCodeSchema = z.object({
  code: z.number().describe("HTTP status code"),
  description: z.string().describe("Description of when this status is returned"),
  example: z.string().optional().describe("Optional response body example for this status"),
});

const endpointSchema = z.object({
  method: z.string().describe("HTTP method (GET, POST, PUT, DELETE, PATCH)"),
  url: z.string().describe("URL path, e.g. '/api/users/:id'"),
  summary: z.string().describe("Brief one-line summary of the endpoint"),
  description: z.string().optional().describe("Detailed description of the endpoint"),
  params: z.array(paramSchema).optional().default([]).describe("Parameters for this endpoint"),
  requestBody: z.string().optional().describe("JSON string example of the request body"),
  responseExample: z.string().optional().describe("JSON string example of a successful response"),
  statusCodes: z
    .array(statusCodeSchema)
    .optional()
    .default([])
    .describe("Possible HTTP status codes returned"),
  tags: z.array(z.string()).optional().describe("Tags for grouping endpoints"),
  authentication: z.string().optional().describe("Authentication requirements"),
});

export function registerApiDocGenerator(server: McpServer): void {
  server.tool(
    "generate_api_docs",
    "Generate REST API documentation in Markdown from endpoint descriptions. Includes method, URL, parameters, request/response examples, and status codes.",
    {
      apiTitle: z.string().describe("Title for the API documentation"),
      baseUrl: z.string().optional().describe("Base URL for the API, e.g. 'https://api.example.com/v1'"),
      apiDescription: z.string().optional().describe("General description of the API"),
      endpoints: z.array(endpointSchema).describe("Array of endpoint definitions to document"),
    },
    async ({ apiTitle, baseUrl, apiDescription, endpoints }) => {
      try {
        const docs: EndpointDoc[] = endpoints.map((ep) => ({
          method: ep.method,
          url: ep.url,
          summary: ep.summary,
          description: ep.description,
          params: ep.params ?? [],
          requestBody: ep.requestBody,
          responseExample: ep.responseExample,
          statusCodes: ep.statusCodes ?? [],
          tags: ep.tags,
          authentication: ep.authentication,
        }));

        const markdown = generateFullApiDoc(docs, apiTitle, baseUrl, apiDescription);

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  markdown,
                  stats: {
                    totalEndpoints: docs.length,
                    methods: Object.fromEntries(
                      ["GET", "POST", "PUT", "DELETE", "PATCH"]
                        .map((m) => [m, docs.filter((d) => d.method.toUpperCase() === m).length])
                        .filter(([, count]) => (count as number) > 0)
                    ),
                    tags: [...new Set(docs.flatMap((d) => d.tags ?? []))],
                  },
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text" as const, text: `Error generating API docs: ${message}` }],
          isError: true,
        };
      }
    }
  );
}
