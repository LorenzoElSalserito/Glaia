import { builtinModules } from 'node:module'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const BUILTINS = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]))

/**
 * The MCP server as one self-contained CommonJS file: the app copies it out of
 * its package and assistants start it in Node mode, where Electron's own
 * modules do not exist. An import of Electron stops the build.
 */
export default defineConfig({
  ssr: { noExternal: true },
  build: {
    ssr: resolve('src/mcp/index.ts'),
    outDir: resolve('out/main/mcp'),
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      external: (id) => {
        if (BUILTINS.has(id)) return true
        if (id === 'electron') throw new Error('The MCP server must not import Electron')
        return false
      },
      output: { format: 'cjs', entryFileNames: 'glaia-mcp.cjs', inlineDynamicImports: true },
    },
  },
})
