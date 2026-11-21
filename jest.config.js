export default {
  testEnvironment: 'node',
  transform: {
    '^.+\\.js$': 'babel-jest',
    '^.+\\.jsx$': 'babel-jest'
  },
  testMatch: [
    '**/__tests__/**/*.js',
    '**/?(*.)+(spec|test).js'
  ],
  moduleNameMapper: {
    '^@forge/api$': '<rootDir>/src/__mocks__/@forge/api.js',
    '^@forge/llm$': '<rootDir>/src/__mocks__/@forge/llm.js',
    '^@forge/kvs$': '<rootDir>/src/__mocks__/@forge/kvs.js'
  },
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/**/*.test.js',
    '!src/**/*.spec.js'
  ],
  verbose: true
};
