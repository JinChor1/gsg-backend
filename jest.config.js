/** @type {import('jest').Config} */
export default {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  transform: {
    '^.+\\.ts$': [
      '@swc/jest',
      {
        jsc: { parser: { syntax: 'typescript' }, target: 'es2023' },
        module: { type: 'commonjs' },
      },
    ],
  },
  // Source uses NodeNext-style `./x.js` imports; resolve them to the .ts files.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  collectCoverageFrom: [
    'src/**/*.ts',
    // Composition/wiring files: exercised by integration tests, not unit tests.
    '!src/server.ts',
    '!src/db/seed.cli.ts',
    '!src/db/migrate.ts',
    '!src/openapi/generate.ts',
    '!src/db/client.ts',
    '!src/lib/redis.ts',
    '!src/lib/logger.ts',
    '!src/test/**',
    '!src/db/schema.ts',
  ],
  coverageThreshold: {
    global: { branches: 70, functions: 70, lines: 70, statements: 70 },
  },
}
