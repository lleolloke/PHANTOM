/**
 * Shared error type for expected, user-actionable PHANTOM failures.
 *
 * Kept in its own module so low-level helpers (discovery, scanning) can throw a
 * consistent error without importing the scan orchestrator.
 */
export class PhantomError extends Error {
  override name = 'PhantomError';
}
