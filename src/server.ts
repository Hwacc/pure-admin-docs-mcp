import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DocsSyncer } from "./sync.js";
import { DocsIndexer } from "./indexer.js";
import { parseHeadings } from "./parser.js";
import type { Embedder } from "./embedder.js";
import type { VectorStore } from "./vector-store.js";

export interface ServerDeps {
  syncer: DocsSyncer;
  indexer: DocsIndexer;
  embedder: Embedder | null;
  vectorStore: VectorStore | null;
}

export function createServer({ syncer, indexer, embedder, vectorStore }: ServerDeps) {
  const server = new McpServer({
    name: "docs-server",
    version: "1.0.0",
  });

  // ── Tool: sync_documents ──
  server.registerTool(
    "sync_documents",
    {
      description:
        "Sync markdown documents from a GitHub repository. Clone on first call, pull updates on subsequent calls.",
      inputSchema: {
        repo_url: z
          .string()
          .optional()
          .describe("GitHub repository URL. Required on first sync."),
        branch: z
          .string()
          .optional()
          .describe("Branch name, defaults to master."),
      },
    },
    async ({ repo_url, branch }) => {
      const result = await syncer.sync(repo_url, branch);
      if (!result.success) {
        return {
          content: [{ type: "text" as const, text: result.message }],
          isError: true,
        };
      }

      const count = await indexer.buildIndex(syncer.getLocalPath());
      return {
        content: [
          {
            type: "text" as const,
            text: `${result.message}\nIndexed ${count} documents.`,
          },
        ],
      };
    }
  );

  // ── Tool: list_documents ──
  server.registerTool(
    "list_documents",
    {
      description:
        "List all indexed documents with path, title, and description. Optionally filter by directory.",
      inputSchema: {
        directory: z
          .string()
          .optional()
          .describe("Filter documents under a specific directory."),
      },
    },
    async ({ directory }) => {
      const docs = indexer.listDocuments(directory);
      const list = docs.map((d) => ({
        path: d.path,
        title: d.title,
        description: d.description,
      }));
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(list, null, 2) },
        ],
      };
    }
  );

  // ── Tool: read_document ──
  server.registerTool(
    "read_document",
    {
      description: "Read the full content of a specific document by its relative path.",
      inputSchema: {
        path: z.string().describe("Relative path of the document to read."),
      },
    },
    async ({ path: docPath }) => {
      const content = indexer.getDocumentContent(docPath);
      if (content === null) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Document not found: ${docPath}`,
            },
          ],
          isError: true,
        };
      }
      return {
        content: [{ type: "text" as const, text: content }],
      };
    }
  );

  // ── Tool: search_documents ──
  server.registerTool(
    "search_documents",
    {
      description:
        "Full-text search across all indexed documents. Returns matching documents with relevance scores.",
      inputSchema: {
        query: z.string().describe("Search query keywords."),
        limit: z
          .number()
          .optional()
          .describe("Maximum number of results to return. Default 10."),
      },
    },
    async ({ query, limit }) => {
      const results = indexer.search(query, limit ?? 10);
      if (results.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No documents found matching: "${query}"`,
            },
          ],
        };
      }
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(results, null, 2) },
        ],
      };
    }
  );

  // ── Tool: get_document_outline ──
  server.registerTool(
    "get_document_outline",
    {
      description: "Get the heading outline (h1-h6 hierarchy) of a specific document.",
      inputSchema: {
        path: z.string().describe("Relative path of the document."),
      },
    },
    async ({ path: docPath }) => {
      const doc = indexer.getDocument(docPath);
      if (!doc) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Document not found: ${docPath}`,
            },
          ],
          isError: true,
        };
      }
      const outline = parseHeadings(doc.content);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(outline, null, 2) },
        ],
      };
    }
  );

  // ── Tool: get_table_of_contents ──
  server.registerTool(
    "get_table_of_contents",
    {
      description: "Get the directory tree structure of all indexed documents.",
    },
    async () => {
      const tree = indexer.getDocumentTree();
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(tree, null, 2) },
        ],
      };
    }
  );

  // ── Tool: semantic_search ──
  if (embedder && vectorStore) {
    const _embedder = embedder;
    const _vectorStore = vectorStore;
    server.registerTool(
      "semantic_search",
      {
        description:
          "Semantic search using embeddings. Best for natural language questions about the documentation (e.g. 'how to configure dynamic routes?').",
        inputSchema: {
          query: z.string().describe("Natural language query."),
          top_k: z
            .number()
            .optional()
            .describe("Number of results to return. Default 5."),
        },
      },
      async ({ query, top_k }) => {
        if (!_vectorStore.hasEmbeddings()) {
          return {
            content: [
              {
                type: "text" as const,
                text: "Semantic search is not available. Embeddings have not been built yet.",
              },
            ],
            isError: true,
          };
        }
        const queryEmbedding = await _embedder.embed([query]);
        const results = _vectorStore.search(queryEmbedding[0], top_k ?? 5);
        if (results.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: `No semantically relevant documents found for: "${query}"`,
              },
            ],
          };
        }
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(results, null, 2),
            },
          ],
        };
      }
    );
  }

  // ── Resource: docs://toc ──
  server.registerResource(
    "toc",
    "docs://toc",
    { description: "Full document directory tree in JSON format.", mimeType: "application/json" },
    async (uri) => {
      const tree = indexer.getDocumentTree();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(tree, null, 2),
          },
        ],
      };
    }
  );

  // ── Resource Template: docs://doc/{path} ──
  server.registerResource(
    "doc",
    new ResourceTemplate("docs://doc/{+path}", { list: undefined }),
    { description: "Read a document by its relative path.", mimeType: "text/markdown" },
    async (uri, params) => {
      const docPath = params.path as string;
      const content = indexer.getDocumentContent(docPath);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/markdown",
            text: content ?? `Document not found: ${docPath}`,
          },
        ],
      };
    }
  );

  return server;
}
