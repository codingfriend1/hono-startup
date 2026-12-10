/**
 * Temporal, the built-in date and time API. Loads the polyfill only in browsers that don't
 * have it yet, so it costs nothing once they do.
 */
export default async () => {
  if (!('Temporal' in globalThis)) await import('temporal-polyfill/global')
}
