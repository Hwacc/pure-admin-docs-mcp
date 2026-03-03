import OpenAI from "openai";
import type { EmbeddingConfig } from "./types.js";

export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
}

const DASHSCOPE_BASE_URL =
  "https://dashscope.aliyuncs.com/compatible-mode/v1";
const BATCH_SIZE = 20;

class DashScopeEmbedder implements Embedder {
  private client: OpenAI;
  private model: string;

  constructor(config: EmbeddingConfig) {
    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseUrl || DASHSCOPE_BASE_URL,
    });
    this.model = config.model || "text-embedding-v3";
  }

  async embed(texts: string[]): Promise<number[][]> {
    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
      const batch = texts.slice(i, i + BATCH_SIZE);
      const response = await this.client.embeddings.create({
        model: this.model,
        input: batch,
      });

      const sorted = response.data.sort((a, b) => a.index - b.index);
      for (const item of sorted) {
        results.push(item.embedding);
      }
    }

    return results;
  }
}

class LocalEmbedder implements Embedder {
  private pipeline: any = null;

  private async loadPipeline(): Promise<any> {
    if (this.pipeline) return this.pipeline;
    try {
      const { pipeline } = await import("@xenova/transformers" as string);
      this.pipeline = await pipeline(
        "feature-extraction",
        "Xenova/bge-small-zh-v1.5"
      );
      return this.pipeline;
    } catch (err) {
      throw new Error(
        `Failed to load local embedding model. Install @xenova/transformers: ${err}`
      );
    }
  }

  async embed(texts: string[]): Promise<number[][]> {
    const pipe = await this.loadPipeline();
    const results: number[][] = [];

    for (const text of texts) {
      const output = await pipe(text, { pooling: "cls", normalize: true });
      results.push(Array.from(output.data as Float32Array));
    }

    return results;
  }
}

export function createEmbedder(config: EmbeddingConfig): Embedder {
  if (config.provider === "local") {
    return new LocalEmbedder();
  }
  if (!config.apiKey) {
    throw new Error(
      "DASHSCOPE_API_KEY is required when using dashscope embedding provider."
    );
  }
  return new DashScopeEmbedder(config);
}

export function getEmbeddingConfig(): EmbeddingConfig {
  return {
    provider:
      (process.env.EMBEDDING_PROVIDER as "dashscope" | "local") || "dashscope",
    apiKey: process.env.DASHSCOPE_API_KEY,
    baseUrl: process.env.EMBEDDING_BASE_URL,
    model: process.env.EMBEDDING_MODEL,
  };
}
