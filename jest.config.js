module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  moduleFileExtensions: ['js','jsx','json'],
  setupFilesAfterEnv: ['<rootDir>/tests/testSetup.js'],
  testMatch: ['**/?(*.)+(spec|test).[jt]s?(x)'],
  verbose: true,
  maxWorkers: 1,
};