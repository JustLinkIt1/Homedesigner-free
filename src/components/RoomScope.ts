import { createContext } from 'react';
import type { FloorGeom, FloorInfo, Point } from '../types';

export const RoomScope = createContext<{
  floors: FloorInfo[];
  floorGeom: Record<string, FloorGeom>;
  geom: FloorGeom;
  placing: () => boolean;
  place: (point: Point) => void;
} | null>(null);
