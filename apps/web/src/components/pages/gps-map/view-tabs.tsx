import { useNavigate } from '@tanstack/react-router';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export type GpsView = 'map' | 'violations';

/** The admin's switch between the map and the violations list. */
export default function GpsViewTabs({ view }: { view: GpsView }) {
  const navigate = useNavigate();
  return (
    <Tabs
      value={view}
      onValueChange={(next) =>
        void navigate({
          to: '/gps-map',
          search: next === 'violations' ? { view: 'violations' } : {}
        })
      }
    >
      <TabsList aria-label="GPS views">
        <TabsTrigger value="map">Map</TabsTrigger>
        <TabsTrigger value="violations">Violations</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
