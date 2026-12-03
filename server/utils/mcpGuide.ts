export const MCP_GUIDE = `# Portfolio MCP

Writer for this portfolio. Another project's AI uses it to see projects that already exist and to insert or update one.

Works in both local dev (\`http://localhost:3000/mcp\`) and production (\`https://olddface.my.id/mcp\`).

## Connect

Set \`NUXT_MCP_TOKEN\` in your environment (\`.env\` locally, or Cloudflare Workers secrets in production) and pass it as a Bearer token.

\`\`\`json
{
  "mcpServers": {
    "portfolio": {
      "url": "https://olddface.my.id/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_NUXT_MCP_TOKEN"
      }
    }
  }
}
\`\`\`

Protocol: JSON-RPC \`2025-03-26\` over \`POST /mcp\` (use \`http://localhost:3000/mcp\` when running \`npm run dev\`).

On connect, read the resource \`portfolio://guide\` (this file), then call \`list_projects\` before writing.

## See what exists

\`list_projects\` takes no arguments. It returns each project's \`slug\`, \`name\`, \`description\`, \`stack\`, \`repo\`, \`demo\`, \`image_url\`, and public \`url\` (\`/projects/<slug>\`).

\`get_project\` takes \`{ "slug": "citra-artframe" }\`. It returns the full row, including markdown \`body\`, \`highlights\`, and gallery \`images\`.

Match an existing project by slug before inserting. Slugs are lowercase, with non-alphanumeric runs turned into single hyphens.

## Insert or update

Call \`upsert_project\`. If the slug already exists, only the fields you send are updated. If it does not exist, a project is created and \`name\` is required.

| Field | Create | Update |
| --- | --- | --- |
| \`name\` | Required | Optional |
| \`slug\` | Optional. Derived from \`name\` when omitted | Identifies the row |
| \`description\` | Optional. Defaults to empty | Optional |
| \`body\` | Optional markdown shown on the project page | Optional |
| \`highlights\` | Optional string array | Replaces the whole list when sent |
| \`stack\` | Optional string array | Replaces the whole list when sent |
| \`repo\` | Optional text or URL | Optional |
| \`demo\` | Optional URL. Defaults to \`#\` | Optional |
| \`image_url\` | Optional cover URL | Send \`""\` to clear it |
| \`images\` | Optional http(s) URLs | Appended to the gallery. They are not replaced |

\`image_url\` and each gallery URL must be \`http\` or \`https\`.

Example:

\`\`\`json
{
  "name": "Example",
  "slug": "example",
  "description": "One-line summary.",
  "body": "## Overview\\n\\nWhat it does.",
  "highlights": ["Shipped the public site"],
  "stack": ["Nuxt", "Vue"],
  "repo": "https://github.com/org/example",
  "demo": "https://example.com",
  "image_url": "https://image.example/cover.webp",
  "images": ["https://image.example/shot.webp"]
}
\`\`\`

The result includes \`"created": true\` or \`false\`, the saved project, and \`url\`. The public page is \`/projects/<slug>\`.
`
