import { testApp } from '@codingfriend1/hono-kit/test'
import { testDatabase } from '@codingfriend1/hono-kit/d1/test'
import app from '../src/index.js'

/** A fresh app on an in-memory database, with `request`, `fetch`, `signIn`, and `emails`. */
export const setup = async () => testApp(app, { db: await testDatabase() })
