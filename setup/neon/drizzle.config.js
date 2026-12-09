import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.js',
  out: './drizzle',
  // Your Neon connection string. Use the direct (unpooled) URL for migrations.
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
})
