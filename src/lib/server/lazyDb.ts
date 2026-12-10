// The database, opened on first use instead of when the module loads, so a
// route or page that imports this can be built and loaded without a DB file.
export async function getDb() {
  return (await import('@/lib/db')).default;
}
