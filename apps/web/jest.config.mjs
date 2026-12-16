import nextJest from 'next/jest.js';

const createJestConfig = nextJest({ dir: './' });

/** @type {import('jest').Config} */
const customJestConfig = {
  // Component tests opt into jsdom with a `@jest-environment jsdom` docblock.
  testEnvironment: 'node',
  testMatch: ['**/src/**/*.test.ts', '**/src/**/*.test.tsx'],
};

// d3 and next-intl ship ESM only; let next/jest's SWC transform compile them.
const ESM_PACKAGES = [
  'd3',
  'd3-[^/]+',
  'internmap',
  'delaunator',
  'robust-predicates',
  'next-intl',
  'use-intl',
  '@formatjs/[^/]+',
  'intl-messageformat',
];

export default async function config() {
  const resolved = await createJestConfig(customJestConfig)();
  resolved.transformIgnorePatterns = [
    `/node_modules/(?!(${ESM_PACKAGES.join('|')})/)`,
    '^.+\\.module\\.(css|sass|scss)$',
  ];
  return resolved;
}
