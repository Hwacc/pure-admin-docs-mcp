import MiniSearch from "minisearch";
import fg from "fast-glob";
import path from "node:path";
import fs from "node:fs";
import { parseDocument } from "./parser.js";
import type { DocumentMeta, DocTreeNode, SearchResult } from "./types.js";

function tokenize(text: string): string[] {
  const english = text.match(/[a-zA-Z0-9_]+/g) || [];
  const chinese = text.replace(/[a-zA-Z0-9_\s\p{P}]/gu, "");
  const bigrams: string[] = [];
  for (let i = 0; i < chinese.length - 1; i++) {
    bigrams.push(chinese.slice(i, i + 2));
  }
  if (chinese.length === 1) {
    bigrams.push(chinese);
  }
  return [...english.map((w) => w.toLowerCase()), ...bigrams];
}

export class DocsIndexer {
  private index: MiniSearch<DocumentMeta>;
  private documents: Map<string, DocumentMeta> = new Map();
  private docsRoot: string = "";

  constructor() {
    this.index = new MiniSearch<DocumentMeta>({
      fields: ["title", "headings", "content"],
      storeFields: ["title", "path", "description"],
      tokenize,
      searchOptions: {
        boost: { title: 3, headings: 2 },
        fuzzy: 0.2,
        prefix: true,
      },
    });
  }

  async buildIndex(docsPath: string): Promise<number> {
    this.docsRoot = docsPath;
    this.documents.clear();
    this.index.removeAll();

    const normalizedPath = docsPath.replace(/\\/g, "/");
    const pattern = `${normalizedPath}/**/*.md`;
    const files = await fg(pattern, {
      ignore: ["**/node_modules/**", "**/.git/**"],
      absolute: true,
    });

    const docs: DocumentMeta[] = [];

    for (const file of files) {
      const normalizedFile = file.replace(/\\/g, "/");
      const relativePath = path
        .relative(docsPath, normalizedFile)
        .replace(/\\/g, "/");
      try {
        const doc = await parseDocument(normalizedFile, relativePath);
        docs.push(doc);
        this.documents.set(relativePath, doc);
      } catch {
        // skip files that fail to parse
      }
    }

    if (docs.length > 0) {
      this.index.addAll(docs);
    }

    return docs.length;
  }

  search(query: string, limit: number = 10): SearchResult[] {
    const results = this.index.search(query);
    return results.slice(0, limit).map((r) => ({
      path: r.path as string,
      title: r.title as string,
      description: r.description as string,
      score: r.score,
      match: r.match,
    }));
  }

  getDocument(relativePath: string): DocumentMeta | undefined {
    return this.documents.get(relativePath);
  }

  listDocuments(directory?: string): DocumentMeta[] {
    const docs = Array.from(this.documents.values());
    if (!directory) return docs;
    const dir = directory.replace(/\\/g, "/").replace(/\/$/, "");
    return docs.filter((d) => d.path.startsWith(dir + "/") || d.path.startsWith(dir));
  }

  getDocumentTree(): DocTreeNode[] {
    const root: DocTreeNode = {
      name: "",
      path: "",
      type: "directory",
      children: [],
    };

    for (const doc of this.documents.values()) {
      const parts = doc.path.split("/");
      let current = root;

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isFile = i === parts.length - 1;
        const currentPath = parts.slice(0, i + 1).join("/");

        if (isFile) {
          current.children!.push({
            name: part,
            path: currentPath,
            type: "file",
            title: doc.title || part,
          });
        } else {
          let dir = current.children!.find(
            (c) => c.type === "directory" && c.name === part
          );
          if (!dir) {
            dir = {
              name: part,
              path: currentPath,
              type: "directory",
              children: [],
            };
            current.children!.push(dir);
          }
          current = dir;
        }
      }
    }

    return root.children || [];
  }

  getDocumentContent(relativePath: string): string | null {
    const fullPath = path.join(this.docsRoot, relativePath);
    try {
      return fs.readFileSync(fullPath, "utf-8");
    } catch {
      return null;
    }
  }

  getDocsRoot(): string {
    return this.docsRoot;
  }

  getDocumentCount(): number {
    return this.documents.size;
  }
}
