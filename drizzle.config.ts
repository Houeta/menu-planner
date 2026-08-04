import { defineConfig } from 'drizzle-kit';

const DEFAULT_DATABASE_URL = 'file:./data/menu-planner.db';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
  },
  strict: true,
  verbose: true,
});
