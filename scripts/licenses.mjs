import fs from "node:fs";
const packages = [
  "@fontsource-variable/noto-sans-hebrew",
  "@fontsource-variable/newsreader",
  "@fontsource-variable/inter",
  "lucide-react",
  "pdfjs-dist",
  "react",
  "react-dom",
  "scheduler",
  "world-atlas",
  "d3-geo",
  "d3-array",
  "topojson-client",
  "internmap",
];
const text = packages.map((pkg) => {
  const path = "node_modules/" + pkg + "/";
  return (
    pkg +
    "\n" +
    fs.readFileSync(
      path + fs.readdirSync(path).find((n) => n.startsWith("LICENSE")),
      "utf8",
    )
  );
});
fs.writeFileSync(
  "web/public/notices.txt",
  text.join("\n\n").replace(/[ \t]+$/gm, ""),
);
