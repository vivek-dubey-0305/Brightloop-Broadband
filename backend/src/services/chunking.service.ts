import { env } from "../config/env";

export interface TextChunk {
  chunkIndex: number;
  content: string;
  charStart: number;
  charEnd: number;
}

interface ParagraphSpan {
  text: string;
  start: number;
  end: number;
}

/**
 * Splits UTF-8 document text into paragraph-aligned chunks with bounded size
 * and character offsets for exact source citations.
 */
export function chunkText(
  rawText: string,
  maxChars: number = env.CHUNK_MAX_CHARS,
  overlapChars: number = env.CHUNK_OVERLAP_CHARS
): TextChunk[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [];
  }

  // Locate paragraph spans separated by one or more blank lines
  const paragraphs: ParagraphSpan[] = [];
  const separator = /\n{2,}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = separator.exec(normalized)) !== null) {
    const slice = normalized.slice(lastIndex, match.index).trim();
    if (slice) {
      const start = normalized.indexOf(slice, lastIndex);
      paragraphs.push({ text: slice, start, end: start + slice.length });
    }
    lastIndex = match.index + match[0].length;
  }

  const tail = normalized.slice(lastIndex).trim();
  if (tail) {
    const start = normalized.indexOf(tail, lastIndex);
    paragraphs.push({ text: tail, start, end: start + tail.length });
  }

  // Group paragraphs up to maxChars; split oversized single paragraphs if needed
  const chunks: TextChunk[] = [];
  let currentParts: ParagraphSpan[] = [];
  let currentLength = 0;

  const flushCurrent = () => {
    if (currentParts.length === 0) return;
    const content = currentParts.map((p) => p.text).join("\n\n");
    const charStart = currentParts[0].start;
    const charEnd = currentParts[currentParts.length - 1].end;
    chunks.push({
      chunkIndex: chunks.length,
      content,
      charStart,
      charEnd,
    });

    // Retain trailing paragraphs that fit within overlapChars for continuity
    if (overlapChars > 0) {
      const retained: ParagraphSpan[] = [];
      let retainedLen = 0;
      for (let i = currentParts.length - 1; i >= 0; i--) {
        const part = currentParts[i];
        if (retainedLen + part.text.length > overlapChars && retained.length > 0) {
          break;
        }
        retained.unshift(part);
        retainedLen += part.text.length + 2;
        if (retainedLen >= overlapChars) break;
      }
      currentParts = retained;
      currentLength = retained.reduce((acc, p) => acc + p.text.length, 0);
    } else {
      currentParts = [];
      currentLength = 0;
    }
  };

  for (const para of paragraphs) {
    if (para.text.length > maxChars) {
      flushCurrent();
      currentParts = [];
      currentLength = 0;

      // Hard-split oversized paragraph with overlap
      let offset = 0;
      const step = Math.max(1, maxChars - overlapChars);
      while (offset < para.text.length) {
        const sliceEnd = Math.min(para.text.length, offset + maxChars);
        const content = para.text.slice(offset, sliceEnd).trim();
        if (content) {
          chunks.push({
            chunkIndex: chunks.length,
            content,
            charStart: para.start + offset,
            charEnd: para.start + sliceEnd,
          });
        }
        if (sliceEnd >= para.text.length) break;
        offset += step;
      }
      continue;
    }

    const projected = currentLength + (currentParts.length > 0 ? 2 : 0) + para.text.length;
    if (projected > maxChars && currentParts.length > 0) {
      flushCurrent();
    }

    currentParts.push(para);
    currentLength += (currentParts.length > 1 ? 2 : 0) + para.text.length;
  }

  if (currentParts.length > 0) {
    const lastContent = currentParts.map((p) => p.text).join("\n\n");
    const lastChunk = chunks[chunks.length - 1];
    if (!lastChunk || lastChunk.content !== lastContent) {
      chunks.push({
        chunkIndex: chunks.length,
        content: lastContent,
        charStart: currentParts[0].start,
        charEnd: currentParts[currentParts.length - 1].end,
      });
    }
  }

  return chunks;
}
