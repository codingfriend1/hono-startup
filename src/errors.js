import {
  createProblemTypeRegistry,
  problemDetails,
  problemDetailsHandler,
} from 'hono-problem-details'
import { zodProblemHook } from 'hono-problem-details/zod'

/**
 * Every error response uses RFC 9457 Problem Details (`application/problem+json`):
 * { type, status, title, detail, instance, ...extensions }
 *
 * - Throw `problems.create(...)` for errors your API defines.
 * - Throw `problemDetails({ status, detail })` or Hono's `HTTPException` for one-off errors.
 * - Anything else becomes a 500 with a generic message, so internals never leak.
 */
export { problemDetails }

/** Errors this API defines. Each gets a stable `type` URI and a `code` clients can switch on. */
export const problems = createProblemTypeRegistry(
  {
    UNAUTHORIZED: { type: '/problems/unauthorized', status: 401, title: 'Unauthorized' },
    FORBIDDEN: { type: '/problems/forbidden', status: 403, title: 'Forbidden' },
    NOT_FOUND: { type: '/problems/not-found', status: 404, title: 'Not Found' },
    CONFLICT: { type: '/problems/conflict', status: 409, title: 'Conflict' },
    PAYLOAD_TOO_LARGE: {
      type: '/problems/payload-too-large',
      status: 413,
      title: 'Payload Too Large',
    },
    RATE_LIMITED: { type: '/problems/rate-limited', status: 429, title: 'Too Many Requests' },
  },
  { autoCode: true },
)

/** `app.onError` handler. Logging happens in the request logger. */
export const errorHandler = problemDetailsHandler({ autoInstance: true })

/** `app.notFound` handler for unknown routes. */
export const notFoundHandler = () => {
  throw problems.create('NOT_FOUND', { detail: 'No route matches this path' })
}

/** Validation hook: invalid input becomes a 422 with an `errors` array. */
export const validationHook = zodProblemHook()
