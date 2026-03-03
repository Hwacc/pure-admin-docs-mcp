import fs from "node:fs";
import type { EmbeddingChunk, SemanticSearchResult } from "./types.js";

interface CacheData {
  version: number;
  chunks: EmbeddingChunk[];
}

const CACHE_VERSION = 1;

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export class VectorStore {
  private chunks: EmbeddingChunk[] = [];
  private cacheFile: string;

  constructor(cacheFile: string) {
    this.cacheFile = cacheFile;
  }

  setChunks(chunks: EmbeddingChunk[]): void {
    this.chunks = chunks;
  }

  getChunks(): EmbeddingChunk[] {
    return this.chunks;
  }

  getChunksByHash(): Map<string, EmbeddingChunk> {
    const map = new Map<string, EmbeddingChunk>();
    for (const chunk of this.chunks) {
      if (chunk.embedding) {
        map.set(chunk.contentHash, chunk);
      }
    }
    return map;
  }

  search(queryEmbedding: number[], topK: number = 5): SemanticSearchResult[] {
    const scored: { chunk: EmbeddingChunk; score: number }[] = [];

    for (const chunk of this.chunks) {
      if (!chunk.embedding) continue;
      const score = cosineSimilarity(queryEmbedding, chunk.embedding);
      scored.push({ chunk, score });
    }

    scored.sort((a, b) => b.score - a.score);

    return scored.slice(0, topK).map(({ chunk, score }) => ({
      docPath: chunk.docPath,
      title: chunk.title,
      sectionHeading: chunk.sectionHeading,
      content: chunk.content,
      score,
    }));
  }

  async save(): Promise<void> {
    const data: CacheData = {
      version: CACHE_VERSION,
      chunks: this.chunks,
    };
    fs.writeFileSync(this.cacheFile, JSON.stringify(data), "utf-8");
  }

  async load(): Promise<boolean> {
    try {
      if (!fs.existsSync(this.cacheFile)) return false;
      const raw = fs.readFileSync(this.cacheFile, "utf-8");
      const data: CacheData = JSON.parse(raw);
      if (data.version !== CACHE_VERSION) return false;
      this.chunks = data.chunks;
      return true;
    } catch {
      return false;
    }
  }

  hasEmbeddings(): boolean {
    return this.chunks.some((c) => c.embedding && c.embedding.length > 0);
  }

  getChunkCount(): number {
    return this.chunks.length;
  }
}
