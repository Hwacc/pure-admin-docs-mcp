import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(__dirname, "..", ".env") });
import { DocsSyncer } from "./sync.js";
import { DocsIndexer } from "./indexer.js";
import { createServer } from "./server.js";
import { chunkDocuments } from "./chunker.js";
import { createEmbedder, getEmbeddingConfig } from "./embedder.js";
import { VectorStore } from "./vector-store.js";
import type { Embedder } from "./embedder.js";

const CACHE_DIR = path.resolve(__dirname, "..", "docs-cache");
const EMBEDDINGS_CACHE = path.resolve(CACHE_DIR, ".embeddings-cache.json");

const REPO_URL =
  process.env.DOCS_REPO_URL || "https://github.com/pure-admin/pure-admin-doc";
const BRANCH = process.env.DOCS_BRANCH || "master";

function log(msg: string) {
  process.stderr.write(`[docs-server] ${msg}\n`);
}

async function buildSemanticIndex(
  indexer: DocsIndexer,
  embedder: Embedder,
  vectorStore: VectorStore
): Promise<void> {
  const loaded = await vectorStore.load();
  const cachedHashes = loaded ? vectorStore.getChunksByHash() : new Map();

  const docs = indexer.listDocuments();
  const allChunks = chunkDocuments(docs);
  log(`Chunked ${docs.length} documents into ${allChunks.length} chunks`);

  const needEmbedding = allChunks.filter((c) => !cachedHashes.has(c.contentHash));

  for (const chunk of allChunks) {
    const cached = cachedHashes.get(chunk.contentHash);
    if (cached?.embedding) {
      chunk.embedding = cached.embedding;
    }
  }

  if (needEmbedding.length > 0) {
    log(`Generating embeddings for ${needEmbedding.length} new/changed chunks...`);
    const texts = needEmbedding.map(
      (c) => `${c.sectionHeading}\n${c.content}`
    );
    const embeddings = await embedder.embed(texts);
    for (let i = 0; i < needEmbedding.length; i++) {
      needEmbedding[i].embedding = embeddings[i];
    }
    log(`Embeddings generated successfully`);
  } else {
    log(`All ${allChunks.length} chunks loaded from cache`);
  }

  vectorStore.setChunks(allChunks);
  await vectorStore.save();
}

async function main() {
  const syncer = new DocsSyncer(CACHE_DIR);
  const indexer = new DocsIndexer();

  let embedder: Embedder | null = null;
  let vectorStore: VectorStore | null = null;

  const embeddingConfig = getEmbeddingConfig();
  try {
    embedder = createEmbedder(embeddingConfig);
    vectorStore = new VectorStore(EMBEDDINGS_CACHE);
    log(`Embedding provider: ${embeddingConfig.provider}`);
  } catch (err) {
    log(`Semantic search disabled: ${err}`);
  }

  const server = createServer({ syncer, indexer, embedder, vectorStore });

  const syncResult = await syncer.sync(REPO_URL, BRANCH);
  if (syncResult.success) {
    const count = await indexer.buildIndex(syncer.getLocalPath());
    log(`${syncResult.message} | Indexed ${count} documents`);

    if (embedder && vectorStore) {
      try {
        await buildSemanticIndex(indexer, embedder, vectorStore);
        log(`Semantic search ready (${vectorStore.getChunkCount()} chunks)`);
      } catch (err) {
        log(`Semantic index build failed: ${err}`);
      }
    }
  } else {
    log(`Initial sync failed: ${syncResult.message}`);
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
  log("MCP server running on stdio");
}

main().catch((err) => {
  log(`Fatal error: ${err}`);
  process.exit(1);
});
