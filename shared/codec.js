// Run-length code for prerendered frames. Pixels are heat classes 0–15 ('0'–'9', 'a'–'f'). A
// run of 1–5 pixels of one class is one printable character; '!' ends a pixel row. Backslash
// is skipped so the codes embed in a plain string literal.
export const CLASSES = '0123456789abcdef';
export const ROW_END = '!';
const FIRST = 35;
const RUN = 5;

export function runCode(cls, length) {
  const code = FIRST + cls * RUN + length - 1;
  return String.fromCharCode(code >= 92 ? code + 1 : code);
}

// Pixel text for every code: TABLE[charCode] is the run it stands for.
export function runTable() {
  const table = [];
  table[ROW_END.charCodeAt(0)] = '\n';
  for (let cls = 0; cls < CLASSES.length; cls++)
    for (let length = 1; length <= RUN; length++)
      table[runCode(cls, length).charCodeAt(0)] = CLASSES[cls].repeat(length);
  return table;
}

// `classes` holds one class per pixel, row by row.
export function encodeFrame(classes, width) {
  let out = '';
  for (let row = 0; row < classes.length; row += width) {
    if (row) out += ROW_END;
    for (let x = row; x < row + width;) {
      let end = x;
      while (end < row + width && classes[end] === classes[x] && end - x < RUN) end++;
      out += runCode(classes[x], end - x);
      x = end;
    }
  }
  return out;
}
