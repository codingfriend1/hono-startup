import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: ['./src/db.js', './src/**/*.table.js'],
  out: './drizzle',
})
