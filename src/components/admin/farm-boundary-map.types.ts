import type { GpsPoint } from '@/lib/farm-api';

export type FarmBoundaryMapProps = {
  points: GpsPoint[];
  editable: boolean;
  center: GpsPoint | null;
  onAddPoint: (point: GpsPoint) => void;
};
