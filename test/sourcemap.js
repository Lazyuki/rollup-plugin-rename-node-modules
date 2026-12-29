const assert = require("assert");
const path = require("path");
const { rollup } = require("rollup");
const renameNodeModules = require("../dist/index.js");

async function testSourceMap() {
  const entry = path.resolve("index.js");
  const dependency = path.resolve("node_modules/dep/index.js");
  const source = 'import { n } from "dep";\nconsole.log(n);';
  const bundle = await rollup({
    input: entry,
    plugins: [
      renameNodeModules(),
      {
        name: "fixture",
        resolveId(id) {
          return id === "dep" ? dependency : id;
        },
        load(id) {
          return id === entry ? source : "export const n = 1;";
        },
      },
    ],
  });
  const { output } = await bundle.generate({
    dir: "dist",
    format: "es",
    preserveModules: true,
    sourcemap: true,
  });

  const chunk = output.find((file) => file.isEntry);
  assert(chunk.code.includes("./external/dep/index.js"));
  assert.strictEqual(chunk.map.file, chunk.fileName);
  assert.deepStrictEqual(chunk.map.sources, ["../index.js"]);
  assert.deepStrictEqual(chunk.map.sourcesContent, [source]);
  assert(chunk.map.mappings);
}

testSourceMap().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
