import { normForCompare, similarity } from "./lang";

/** Generic Needleman–Wunsch style ordered alignment. Returns pairs of indexes (or null for a gap). */
export function alignSequences(n: number, m: number, score: (i: number, j: number) => number, gap = -0.4, minScore = 0): [number | null, number | null][] {
  const S: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  const B: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)); // 0 diag,1 up,2 left
  for (let i = 1; i <= n; i++) { S[i][0] = i * gap; B[i][0] = 1; }
  for (let j = 1; j <= m; j++) { S[0][j] = j * gap; B[0][j] = 2; }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sc = score(i - 1, j - 1);
      const diag = sc >= minScore ? S[i - 1][j - 1] + sc : -Infinity;
      const up = S[i - 1][j] + gap;
      const left = S[i][j - 1] + gap;
      if (diag >= up && diag >= left) { S[i][j] = diag; B[i][j] = 0; }
      else if (up >= left) { S[i][j] = up; B[i][j] = 1; }
      else { S[i][j] = left; B[i][j] = 2; }
    }
  }
  const out: [number | null, number | null][] = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    const b = B[i][j];
    if (i > 0 && j > 0 && b === 0) { out.push([i - 1, j - 1]); i--; j--; }
    else if (i > 0 && (j === 0 || b === 1)) { out.push([i - 1, null]); i--; }
    else { out.push([null, j - 1]); j--; }
  }
  return out.reverse();
}

/** Language-neutral tokens (numbers, codes, ALLCAPS, capitalised proper nouns) shared between two texts. */
export function neutralOverlap(a: string, b: string): number {
  const tok = (s: string) => new Set((s.match(/\b(\d[\d.,]*|[A-Z]{2,}[A-Z0-9-]*|[A-Z][a-z]+\d+\w*)\b/g) || []).map((x) => x.toLowerCase()));
  const A = tok(a), B = tok(b);
  if (!A.size || !B.size) return 0;
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  return i / Math.max(A.size, B.size);
}

export const lengthRatio = (a: string, b: string) => {
  const x = a.length, y = b.length;
  return x && y ? Math.min(x, y) / Math.max(x, y) : 0;
};

export { normForCompare, similarity };
