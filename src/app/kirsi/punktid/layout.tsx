import type { ReactNode } from 'react';
// The Punktid styles still live with the parent area's (they started there,
// parent-only). The children's Punktid pages load the same sheet; its other
// rules are all scoped to parent-area classes.
import '@/app/vanem/vanem.css';

export default function ChildPunktidLayout({ children }: { children: ReactNode }) {
  return children;
}
