// Which exercise list the child's grid shows (audit 4.12 #15).
//
// The page renders the server's list. The phone's stored catalogue is only the
// fallback for when that list cannot be trusted to be today's: offline, or a
// document the service worker replayed from an earlier day. Online on the day
// it was rendered, the server's list wins: it already knows what the parent
// hid since the phone last synced, and the stored catalogue does not, so an
// exercise hidden by the parent used to reappear and then answer "Harjutus ei
// ole saadaval" when tapped.
export function prefersStoredCatalogue({ online, renderedDate, today }: { online: boolean; renderedDate: string | undefined; today: string }) {
  if (!online) return true;
  return renderedDate !== today;
}
