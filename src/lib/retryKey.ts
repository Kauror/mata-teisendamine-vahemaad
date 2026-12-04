// A retry key for a store action that spends stars (audit 4.12 #14). The same
// key is sent for every try of one intended action, until one succeeds, so a
// re-tap after a lost response is recognised by the server as a retry instead
// of a second transfer. A different action (another amount, another kind)
// gets a fresh key.
export type RetryKey = { key: string; action: string };

export function retryKeyFor(current: RetryKey | null, action: string, create: () => string): RetryKey {
  return current && current.action === action ? current : { key: create(), action };
}
