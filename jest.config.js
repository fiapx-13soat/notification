// Base compartilhada. `npm test` roda os unitários (rápido, sem Docker);
// `npm run test:int` roda os *.int-spec.ts, que sobem Postgres via Testcontainers.
const base = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  transform: { '^.+\\.ts$': 'ts-jest' },
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts'],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
  moduleNameMapper: {
    '^src/(.*)$': '<rootDir>/src/$1',
  },
};

const integration = process.env.TEST_INTEGRATION === '1';

module.exports = {
  ...base,
  testRegex: integration ? '.*\\.int-spec\\.ts$' : '.*(?<!\\.int)\\.spec\\.ts$',
};
