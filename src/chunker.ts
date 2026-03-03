import crypto from "node:crypto";
import type { DocumentMeta, EmbeddingChunk } from "./types.js";

const HEADING_REGEX = /^(#{1,3})\s+(.+)$/gm;
const MAX_CHUNK_CHARS = 3000;
const OVERLAP_LINES = 2;

function contentHash(text: string): string {
  return crypto.createHash("md5").update(text).digest("hex");
}

interface HeadingMark {
  level: number;
  text: string;
  lineIndex: number;
}

function findHeadings(content: string): HeadingMark[] {
  const lines = content.split("\n");
  const marks: HeadingMark[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,3})\s+(.+)$/);
    if (m) {
      marks.push({ level: m[1].length, text: m[2].trim(), lineIndex: i });
    }
  }
  return marks;
}

function buildSectionHeading(
  headingStack: { level: number; text: string }[]
): string {
  return headingStack.map((h) => h.text).join(" > ");
}

export function chunkDocument(doc: DocumentMeta): EmbeddingChunk[] {
  const lines = doc.content.split("\n");
  const headings = findHeadings(doc.content);

  if (headings.length === 0) {
    const text = doc.content.trim();
    if (!text) return [];
    return [
      {
        id: `${doc.path}#0`,
        docPath: doc.path,
        title: doc.title,
        sectionHeading: doc.title || doc.path,
        content: text,
        startLine: 0,
        endLine: lines.length - 1,
        contentHash: contentHash(text),
      },
    ];
  }

  const sections: {
    headingStack: { level: number; text: string }[];
    startLine: number;
    endLine: number;
  }[] = [];

  const headingStack: { level: number; text: string }[] = [];

  for (let i = 0; i < headings.length; i++) {
    const h = headings[i];
    const nextStart = i + 1 < headings.length ? headings[i + 1].lineIndex : lines.length;

    while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= h.level) {
      headingStack.pop();
    }
    headingStack.push({ level: h.level, text: h.text });

    sections.push({
      headingStack: [...headingStack],
      startLine: h.lineIndex,
      endLine: nextStart - 1,
    });
  }

  // Content before the first heading
  if (headings[0].lineIndex > 0) {
    const preContent = lines.slice(0, headings[0].lineIndex).join("\n").trim();
    if (preContent) {
      sections.unshift({
        headingStack: [{ level: 1, text: doc.title || doc.path }],
        startLine: 0,
        endLine: headings[0].lineIndex - 1,
      });
    }
  }

  const chunks: EmbeddingChunk[] = [];
  let chunkIdx = 0;

  for (const section of sections) {
    const sectionLines = lines.slice(section.startLine, section.endLine + 1);
    const sectionText = sectionLines.join("\n").trim();
    if (!sectionText) continue;

    const sectionHeading = buildSectionHeading(section.headingStack);

    if (sectionText.length <= MAX_CHUNK_CHARS) {
      chunks.push({
        id: `${doc.path}#${chunkIdx++}`,
        docPath: doc.path,
        title: doc.title,
        sectionHeading,
        content: sectionText,
        startLine: section.startLine,
        endLine: section.endLine,
        contentHash: contentHash(sectionText),
      });
    } else {
      const subChunks = splitLongSection(sectionLines, MAX_CHUNK_CHARS);
      for (const sub of subChunks) {
        chunks.push({
          id: `${doc.path}#${chunkIdx++}`,
          docPath: doc.path,
          title: doc.title,
          sectionHeading,
          content: sub.text,
          startLine: section.startLine + sub.startOffset,
          endLine: section.startLine + sub.endOffset,
          contentHash: contentHash(sub.text),
        });
      }
    }
  }

  return chunks;
}

function splitLongSection(
  lines: string[],
  maxChars: number
): { text: string; startOffset: number; endOffset: number }[] {
  const results: { text: string; startOffset: number; endOffset: number }[] = [];
  let start = 0;

  while (start < lines.length) {
    let end = start;
    let charCount = 0;

    while (end < lines.length) {
      const lineLen = lines[end].length + 1;
      if (charCount + lineLen > maxChars && end > start) break;
      charCount += lineLen;
      end++;
    }

    const text = lines.slice(start, end).join("\n").trim();
    if (text) {
      results.push({ text, startOffset: start, endOffset: end - 1 });
    }

    start = Math.max(start + 1, end - OVERLAP_LINES);
  }

  return results;
}

export function chunkDocuments(docs: DocumentMeta[]): EmbeddingChunk[] {
  const allChunks: EmbeddingChunk[] = [];
  for (const doc of docs) {
    allChunks.push(...chunkDocument(doc));
  }
  return allChunks;
}
