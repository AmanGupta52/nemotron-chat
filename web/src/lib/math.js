// Models write maths as \[ \], \( \) or $ $. Markdown eats the backslashes, so convert
// everything to the $$ form that remark-math reads. Code blocks are left untouched.
const CODE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/g;
const percent = (tex) => tex.replace(/(?<!\\)%/g, "\\%"); // a bare % is a LaTeX comment

function convert(text) {
  return text
    .replace(/(^[ \t]*)?\\\[([\s\S]+?)\\\]/gm, (_, indent, tex) => {
      const pad = indent || "";
      const body = percent(tex).trim().split("\n").map((line) => pad + line.trim()).join("\n");
      return `${indent === undefined ? "\n" : ""}${pad}$$\n${body}\n${pad}$$\n`;
    })
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => `$$${percent(tex).trim()}$$`)
    // $x^2$ is maths; prices such as "$5 and $10" are not.
    .replace(/(?<![\\$])\$(?![\s$])([^$\n]*?[\\^_{=][^$\n]*?)(?<![\s\\])\$(?![$\d])/g, (_, tex) => `$$${percent(tex)}$$`);
}

export const normalizeMath = (content) =>
  String(content || "").split(CODE).map((part, i) => (i % 2 ? part : convert(part))).join("");
