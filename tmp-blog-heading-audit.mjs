import fs from "fs";

const c = fs.readFileSync("src/data/blogArticles.ts", "utf8");
const re = /slug:\s*"([^"]+)"[\s\S]*?content:\s*`([\s\S]*?)`/g;
const noH2 = [];
const h3Before = [];
const all = [];
let m;
while ((m = re.exec(c))) {
  const slug = m[1];
  const content = m[2];
  all.push(slug);
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let firstHeading = null;
  for (const l of lines) {
    if (/^#{1,6}\s/.test(l)) {
      firstHeading = l;
      break;
    }
  }
  if (!/^##\s/m.test(content)) noH2.push(slug);
  if (firstHeading && firstHeading.startsWith("###")) h3Before.push(slug);
}

const placeholders = (c.match(/featuredImage:\s*"\/placeholder\.svg"/g) || []).length;
const relativeFeatured = (c.match(/featuredImage:\s*"\/[^"]+"/g) || []).length;
const absoluteFeatured = (c.match(/featuredImage:\s*"https?:\/\//g) || []).length;

console.log(
  JSON.stringify(
    {
      articles: all.length,
      noMarkdownH2: noH2.length,
      noMarkdownH2Sample: noH2.slice(0, 40),
      markdownH3BeforeH2: h3Before.length,
      markdownH3BeforeH2Sample: h3Before.slice(0, 20),
      featuredImagePlaceholderSvg: placeholders,
      featuredImageRelative: relativeFeatured,
      featuredImageAbsolute: absoluteFeatured,
    },
    null,
    2
  )
);
