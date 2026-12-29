import { mergeConfig } from 'vitest/config';
import base from './vitest.config.ts';

// mergeConfig concatenates arrays: replace include explicitly to keep this suite opt-in.
const config = mergeConfig(base, { test: { hookTimeout: 60000 } });
config.test!.include = ['tests/postgres/**/*.acceptance.ts'];
export default config;
