export interface DocumentMeta {
  id: string;
  path: string;
  title: string;
  description: string;
  headings: string;
  content: string;
  frontmatter: Record<string, unknown>;
}

export interface OutlineItem {
  level: number;
  text: string;
  children: OutlineItem[];
}

export interface SearchResult {
  path: string;
  title: string;
  description: string;
  score: number;
  match: Record<string, string[]>;
}

export interface DocTreeNode {
  name: string;
  path: string;
  type: "file" | "directory";
  title?: string;
  children?: DocTreeNode[];
}

export interface SyncResult {
  success: boolean;
  message: string;
  docCount?: number;
}

export interface EmbeddingChunk {
  id: string;
  docPath: string;
  title: string;
  sectionHeading: string;
  content: string;
  startLine: number;
  endLine: number;
  contentHash: string;
  embedding?: number[];
}

export interface SemanticSearchResult {
  docPath: string;
  title: string;
  sectionHeading: string;
  content: string;
  score: number;
}

export interface EmbeddingConfig {
  provider: "dashscope" | "local";
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}
