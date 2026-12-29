import { Plugin } from "rollup";
import { Node } from "estree";
import { walk } from "estree-walker";
import MagicString from "magic-string";
import { posix as path } from "path";

enum NodeType {
  Literal = "Literal",
  CallExpression = "CallExpression",
  Identifier = "Identifier",
  ImportDeclaration = "ImportDeclaration",
}

function isEmpty(array: any[] | undefined) {
  return !array || array.length === 0;
}

function getRequireSource(node: any): Node | false {
  if (node.type !== NodeType.CallExpression) {
    return false;
  }

  if (node.callee.type !== NodeType.Identifier || isEmpty(node.arguments)) {
    return false;
  }

  const args = node.arguments;

  if (node.callee.name !== "require" || args[0].type !== NodeType.Literal) {
    return false;
  }

  return args[0];
}

function getImportSource(node: any): Node | false {
  if (
    node.type !== NodeType.ImportDeclaration ||
    node.source.type !== NodeType.Literal
  ) {
    return false;
  }

  return node.source;
}

const importNodeTypes = [NodeType.ImportDeclaration, NodeType.CallExpression];

const plugin = (
  moduleName: string | ((fileName: string) => string) = "external",
  sourceMaps = true
): Plugin => {
  const replace =
    typeof moduleName === "string"
      ? (fileName: string) => fileName.replace(/node_modules/g, moduleName)
      : moduleName;
  return {
    name: "rename-external-node-modules",
    renderChunk(code, chunk) {
      if (!chunk.imports.some((id) => id.includes("node_modules"))) {
        return null;
      }

      const { fileName } = chunk;
      const newFileName = fileName.includes("node_modules")
        ? replace(fileName)
        : fileName;
      const magicString = new MagicString(code);
      const ast = this.parse(code, {
        ecmaVersion: "latest",
        sourceType: "module",
      });

      walk(ast, {
        enter(node) {
          if (importNodeTypes.includes(node.type as NodeType)) {
            const req: any = getRequireSource(node) || getImportSource(node);

            if (
              req &&
              typeof req.value === "string" &&
              req.value.includes("node_modules")
            ) {
              const { start, end } = req;
              // compute a new path relative to the bundle root
              const bundlePath = replace(
                path.join(path.dirname(fileName), req.value)
              );
              // and then format the path relative to the updated chunk path
              const newPath = path.relative(
                path.dirname(newFileName),
                bundlePath
              );

              // add ./ to files relative to project root
              const normalizedPath =
                newPath.startsWith("./") || newPath.startsWith("../")
                  ? newPath
                  : `./${newPath}`;

              magicString.overwrite(start, end, `'${normalizedPath}'`);
            }
          }
        },
      });

      // Let Rollup compose these edits with earlier transforms.
      return {
        code: magicString.toString(),
        map: sourceMaps ? magicString.generateMap({ hires: true }) : null,
      };
    },
    generateBundle(_, bundle) {
      const changedFiles: string[] = [];
      Object.entries(bundle).forEach(([fileName, chunkInfo]) => {
        if (fileName.includes("node_modules")) {
          const newFileName = replace(fileName);
          chunkInfo.fileName = newFileName;
          changedFiles.push(fileName);
        }
      });
      for (const fileName of changedFiles) {
        const file = bundle[fileName];
        const newFileName = file.fileName;
        delete bundle[fileName];
        bundle[newFileName] = file;
      }
    },
  };
};

export default plugin;
