module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '\\.integration\\.test\\.ts$'],
  // The server builds as native Node16 modules so it can dynamic-import() the ESM-only
  // better-auth. Jest runs CommonJS, where import() becomes require() and jest.mock works;
  // tsc (npm run build / CI typecheck) is what type-checks the source.
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      { tsconfig: { module: 'commonjs', esModuleInterop: true, isolatedModules: true } },
    ],
  },
};
