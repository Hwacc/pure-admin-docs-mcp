import fs from "node:fs/promises";
import matter from "gray-matter";
import type { DocumentMeta, OutlineItem } from "./types.js";

const HEADING_REGEX = /^(#{1,6})\s+(.+)$/gm;

export function parseHeadings(content: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const stack: { level: number; item: OutlineItem }[] = [];

  for (const match of content.matchAll(HEADING_REGEX)) {
    const level = match[1].length;
    const text = match[2].trim();
    const item: OutlineItem = { level, text, children: [] };

    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      stack.pop();
    }

    if (stack.length === 0) {
      items.push(item);
    } else {
      stack[stack.length - 1].item.children.push(item);
    }

    stack.push({ level, item });
  }

  return items;
}

function extractTitle(
  frontmatter: Record<string, unknown>,
  content: string
): string {
  if (typeof frontmatter.title === "string" && frontmatter.title) {
    return frontmatter.title;
  }
  const firstHeading = content.match(/^#\s+(.+)$/m);
  if (firstHeading) {
    return firstHeading[1].trim();
  }
  return "";
}

function extractDescription(
  frontmatter: Record<string, unknown>,
  content: string
): string {
  if (
    typeof frontmatter.description === "string" &&
    frontmatter.description
  ) {
    return frontmatter.description;
  }
  const plainText = content
    .replace(/^#{1,6}\s+.+$/gm, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`]+`/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~]+/g, "")
    .replace(/\n+/g, " ")
    .trim();

  return plainText.slice(0, 200);
}

function extractHeadingsText(content: string): string {
  const headings: string[] = [];
  for (const match of content.matchAll(HEADING_REGEX)) {
    headings.push(match[2].trim());
  }
  return headings.join(" ");
}

export async function parseDocument(
  filePath: string,
  relativePath: string
): Promise<DocumentMeta> {
  const raw = await fs.readFile(filePath, "utf-8");
  const { data: frontmatter, content } = matter(raw);

  return {
    id: relativePath,
    path: relativePath,
    title: extractTitle(frontmatter, content),
    description: extractDescription(frontmatter, content),
    headings: extractHeadingsText(content),
    content,
    frontmatter,
  };
}

export async function readDocumentContent(
  filePath: string
): Promise<string> {
  return fs.readFile(filePath, "utf-8");
}
