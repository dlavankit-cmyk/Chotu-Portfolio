import { mergeConfig } from "vite";
import base from "./vite.config";

// Version 2 is a page of its own. It is added to what the first build left in dist/ and changes none of it.
export default mergeConfig(base, {
  build: { emptyOutDir: false, copyPublicDir: false, rolldownOptions: { input: "v2.html" } },
});
