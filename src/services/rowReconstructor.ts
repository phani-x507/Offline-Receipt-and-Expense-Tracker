export interface OcrBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrLineLike {
  text: string;
  boundingBox: OcrBoundingBox;
}

export interface OcrBlockLike {
  text?: string;
  lines?: OcrLineLike[];
}

export interface ReceiptRow {
  text: string;
  yCenter: number;
  xStart: number;
  xEnd: number;
  lineCount: number;
}

export interface ReconstructedReceipt {
  rows: ReceiptRow[];
  /** Rows joined with newlines — the input fed to parsing / the LLM. */
  text: string;
  /** Plain OCR line order, useful as a fallback when geometry is missing. */
  rawText: string;
}

interface LineItem {
  line: OcrLineLike;
  yCenter: number;
  xStart: number;
  xEnd: number;
}

/**
 * Groups OCR text lines into visual receipt rows by vertical position so
 * columns (item name | qty | price) stay on the same line for extraction.
 * Tolerance scales with the median line height.
 */
export function reconstructReceiptRows(
  blocks: OcrBlockLike[] | null | undefined,
): ReconstructedReceipt {
  const lines: OcrLineLike[] = [];
  for (const block of blocks ?? []) {
    for (const line of block.lines ?? []) {
      if (line && typeof line.text === 'string' && line.text.trim()) {
        lines.push(line);
      }
    }
  }
  if (lines.length === 0) {
    return { rows: [], text: '', rawText: '' };
  }

  const rawText = lines.map((line) => line.text).join('\n');
  const heights = lines
    .map((line) => line.boundingBox?.height)
    .filter((height): height is number => Number.isFinite(height) && height > 0)
    .sort((a, b) => a - b);
  const medianHeight = heights.length > 0 ? heights[Math.floor(heights.length / 2)] : 12;
  const tolerance = Math.max(medianHeight * 0.6, 4);
  const columnGapThreshold = Math.max(medianHeight * 0.8, 8);

  const items: LineItem[] = lines
    .map((line) => {
      const box = line.boundingBox ?? { x: 0, y: 0, width: 0, height: 0 };
      return {
        line,
        yCenter: box.y + box.height / 2,
        xStart: box.x,
        xEnd: box.x + box.width,
      };
    })
    .sort((a, b) => a.yCenter - b.yCenter || a.xStart - b.xStart);

  const groups: { items: LineItem[]; ySum: number }[] = [];
  for (const item of items) {
    const current = groups[groups.length - 1];
    if (current) {
      const meanY = current.ySum / current.items.length;
      if (Math.abs(item.yCenter - meanY) <= tolerance) {
        current.items.push(item);
        current.ySum += item.yCenter;
        continue;
      }
    }
    groups.push({ items: [item], ySum: item.yCenter });
  }

  const rows: ReceiptRow[] = [];
  for (const group of groups) {
    const sorted = [...group.items].sort((a, b) => a.xStart - b.xStart);
    let text = '';
    let previousEnd: number | null = null;
    for (const item of sorted) {
      const lineText = item.line.text.replace(/\s+/g, ' ').trim();
      if (!lineText) continue;
      if (text.length === 0) {
        text = lineText;
      } else {
        const gap = previousEnd !== null ? item.xStart - previousEnd : 0;
        const separator = gap > columnGapThreshold ? '   ' : ' ';
        text += separator + lineText;
      }
      previousEnd = item.xEnd;
    }
    if (!text) continue;
    rows.push({
      text,
      yCenter: group.ySum / group.items.length,
      xStart: Math.min(...sorted.map((item) => item.xStart)),
      xEnd: Math.max(...sorted.map((item) => item.xEnd)),
      lineCount: sorted.length,
    });
  }

  rows.sort((a, b) => a.yCenter - b.yCenter || a.xStart - b.xStart);
  return {
    rows,
    text: rows.map((row) => row.text).join('\n'),
    rawText,
  };
}
