import type { ReactNode } from 'react';
import './vanem.css';

// The parent area's own styles load here, so the children's pages never
// download them. Everything the parent area shares with the child pages stays
// in globals.css.
export default function ParentAreaLayout({ children }: { children: ReactNode }) {
  return children;
}
