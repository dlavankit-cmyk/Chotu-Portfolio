import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const FILE = fileURLToPath(new URL("../src/content/desk-layout.json", import.meta.url));

/** JSON the way the file is written by hand: whatever fits on a line stays on one. */
function tidy(value: unknown, indent = ""): string {
  const flat = JSON.stringify(value, null, 1).replace(/\n\s*/g, " ").replace(/([[{]) /g, "$1").replace(/ ([\]}])/g, "$1");
  if (value === null || typeof value !== "object" || (indent && flat.length < (indent.length > 2 ? 260 : 180)) || (Array.isArray(value) && flat.length < 120)) return flat;
  const inner = indent + "  ";
  const rows = Array.isArray(value)
    ? value.map((v) => inner + tidy(v, inner))
    : Object.entries(value).map(([k, v]) => `${inner}${JSON.stringify(k)}: ${tidy(v, inner)}`);
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  return `${open}\n${rows.join(",\n")}\n${indent}${close}`;
}

/** Lets the edit mode write the layout file. It exists only in the dev server, and only for pages of its own. */
export function deskSave(): Plugin {
  return {
    name: "desk-save",
    apply: "serve",
    // the page that saved it knows already; reloading it would throw away its undo
    handleHotUpdate: ({ file }) => (file === FILE ? [] : undefined),
    configureServer(server) {
      server.middlewares.use("/__desk/save", (req, res) => {
        const end = (code: number, text: string) => {
          res.statusCode = code;
          res.end(text);
        };
        if (req.method !== "POST" || !req.headers.origin || new URL(req.headers.origin).host !== req.headers.host) return end(403, "Only the edit mode can save.");
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", async () => {
          try {
            const layout = JSON.parse(body);
            for (const key of ["categories", "loops", "monitors", "objects", "light", "grain", "camera", "table"]) if (!layout[key]) throw new Error(`${key} is missing`);
            await writeFile(FILE, `${tidy(layout)}\n`);
            end(200, "saved");
          } catch (e) {
            end(400, String(e));
          }
        });
      });
    },
  };
}
