import * as diff from "diff";

export interface DiffLine {
  type: "added" | "removed" | "unchanged";
  text: string;
  lineNumberOld?: number;
  lineNumberNew?: number;
}

export function computeConfigDiff(baseline: string, candidate: string): DiffLine[] {
  const patches = diff.diffLines(baseline, candidate);
  const result: DiffLine[] = [];

  let oldLine = 1;
  let newLine = 1;

  for (const part of patches) {
    const lines = part.value.replace(/\r\n/g, "\n").split("\n");
    if (lines[lines.length - 1] === "") lines.pop();

    for (const line of lines) {
      if (part.added) {
        result.push({
          type: "added",
          text: line,
          lineNumberNew: newLine++,
        });
      } else if (part.removed) {
        result.push({
          type: "removed",
          text: line,
          lineNumberOld: oldLine++,
        });
      } else {
        result.push({
          type: "unchanged",
          text: line,
          lineNumberOld: oldLine++,
          lineNumberNew: newLine++,
        });
      }
    }
  }

  return result;
}
