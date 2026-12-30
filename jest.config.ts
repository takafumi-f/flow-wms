import type { Config } from 'jest';

const common = {
  testEnvironment: 'node',
  preset: 'ts-jest',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};

const config: Config = {
  projects: [
    {
      ...common,
      displayName: 'lib',
      testMatch: ['<rootDir>/src/__tests__/lib/**/*.test.ts'],
    },
    {
      ...common,
      displayName: 'api',
      testMatch: ['<rootDir>/src/__tests__/api/**/*.test.ts'],
      globalSetup: '<rootDir>/src/__tests__/api/helpers/global-setup.ts',
      globalTeardown: '<rootDir>/src/__tests__/api/helpers/global-teardown.ts',
      setupFilesAfterEnv: ['<rootDir>/src/__tests__/api/helpers/setup.ts'],
      moduleNameMapper: {
        // ログイン状態だけは偽物に置き換える
        '^@/lib/auth$': '<rootDir>/src/__tests__/api/helpers/auth.ts',
        '^pdfkit$': '<rootDir>/src/__tests__/api/helpers/pdfkit.ts',
        ...common.moduleNameMapper,
      },
    },
  ],
  collectCoverageFrom: [
    'src/lib/**/*.ts',
    'src/app/api/**/*.ts',
  ],
};

export default config;
