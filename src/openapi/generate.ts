/**
 * Writes docs/openapi.json from buildOpenApiDocument().
 *   tsx src/openapi/generate.ts           write the file
 *   tsx src/openapi/generate.ts --check   exit 1 if the file is missing or out of date
 * Output is formatted with the project's Prettier config, so `prettier --check` passes.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { format, resolveConfig } from 'prettier'
import { buildOpenApiDocument } from './openapi.js'

const OUTPUT = fileURLToPath(new URL('../../docs/openapi.json', import.meta.url))

async function render(): Promise<string> {
  const config = await resolveConfig(OUTPUT)
  return format(JSON.stringify(buildOpenApiDocument(), null, 2), {
    ...config,
    filepath: OUTPUT,
  })
}

async function main() {
  const expected = await render()
  if (process.argv.includes('--check')) {
    const actual = await readFile(OUTPUT, 'utf8').catch(() => '')
    if (actual !== expected) {
      console.error('docs/openapi.json is out of date. Run: npm run docs:openapi')
      process.exitCode = 1
      return
    }
    console.log('docs/openapi.json is up to date.')
    return
  }
  await writeFile(OUTPUT, expected)
  console.log('Wrote docs/openapi.json')
}

await main()
