// Line diff (longest common subsequence) returned as side-by-side rows: [oldLine, newLine, changed].
export function sideBySide(before, after, limit = 2000) {
  const a = before.replace(/\n$/, "").split("\n").slice(0, limit);
  const b = after.replace(/\n$/, "").split("\n").slice(0, limit);
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const rows = [];
  let removed = [];
  let added = [];
  const flush = () => {
    for (let k = 0; k < Math.max(removed.length, added.length); k += 1) rows.push([removed[k] ?? "", added[k] ?? "", true]);
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); rows.push([a[i], b[j], false]); i += 1; j += 1; }
    else if (j >= b.length || (i < a.length && table[i + 1][j] >= table[i][j + 1])) { removed.push(a[i]); i += 1; }
    else { added.push(b[j]); j += 1; }
  }
  flush();
  return rows;
}
