import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref
} from 'react';
import type { CircleMarker as LeafletCircleMarker } from 'leaflet';
import { Pause, Play } from 'lucide-react';
import { CircleMarker, useMap } from 'react-leaflet';
import VehicleMap from '@/components/shared/vehicle-map';
import { Button } from '@/components/ui/button';
import type { GpsDataRow } from '@/lib/api/gps';
import { buildPlayback, playbackAt } from '@/lib/utils/gps-playback';

// Recorded seconds per second on screen.
const RATES = [5, 20, 60, 120] as const;
const NO_LIVE_POSITIONS: never[] = [];

interface MarkerHandle {
  moveTo: (latitude: number, longitude: number) => void;
}

// Moved through Leaflet directly. Re-rendering the map for every step would
// restyle every line of a day-long route many times a second.
function PlaybackMarker({
  start,
  ref
}: {
  start: [number, number];
  ref: Ref<MarkerHandle>;
}) {
  const map = useMap();
  const marker = useRef<LeafletCircleMarker>(null);
  useImperativeHandle(
    ref,
    () => ({
      moveTo: (latitude, longitude) => {
        marker.current?.setLatLng([latitude, longitude]);
        if (!map.getBounds().contains([latitude, longitude]))
          map.panTo([latitude, longitude], { animate: false });
      }
    }),
    [map]
  );
  return (
    <CircleMarker
      ref={marker}
      className="gps-playback-marker"
      center={start}
      radius={9}
      pathOptions={{
        color: '#ffffff',
        weight: 3,
        fillColor: '#dc2626',
        fillOpacity: 1
      }}
    />
  );
}

/** A recorded route with a marker that replays it. Remount it for a new route. */
export default function RoutePlayback({
  points,
  routeKey,
  fitRequest,
  mapHeight,
  fullscreen
}: {
  points: GpsDataRow[];
  routeKey: string;
  fitRequest: number;
  mapHeight: string;
  fullscreen: boolean;
}) {
  const frames = useMemo(() => buildPlayback(points), [points]);
  const duration = frames.at(-1)?.playAt ?? 0;
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState<number>(RATES[1]);
  const [position, setPosition] = useState(0);
  const marker = useRef<MarkerHandle>(null);

  const elapsed = Math.min(position, duration);
  const now = playbackAt(frames, elapsed);
  const started = playing || elapsed > 0;
  const finished = elapsed >= duration;

  useEffect(() => {
    if (!playing) return;
    let previous = performance.now();
    let request = requestAnimationFrame(function step(time) {
      // A hidden tab stops the frames. Resume from there instead of leaping on.
      const passed = Math.min(time - previous, 250);
      previous = time;
      setPosition((value) => Math.min(value + passed * rate, duration));
      request = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(request);
  }, [playing, rate, duration]);

  useEffect(() => {
    if (playing && finished) setPlaying(false);
  }, [playing, finished]);

  useEffect(() => {
    if (started) marker.current?.moveTo(now.latitude, now.longitude);
  }, [started, now.latitude, now.longitude]);

  const { latitude, longitude } = frames[0];
  const map = useMemo(
    () => (
      <VehicleMap
        gpsData={NO_LIVE_POSITIONS}
        routePoints={points}
        routeKey={routeKey}
        fitRequest={fitRequest}
        height={mapHeight}
      >
        {started && (
          <PlaybackMarker ref={marker} start={[latitude, longitude]} />
        )}
      </VehicleMap>
    ),
    [points, routeKey, fitRequest, mapHeight, started, latitude, longitude]
  );

  const toggle = () => {
    if (!playing && finished) setPosition(0);
    setPlaying(!playing);
  };
  const timeLabel = new Date(now.time).toLocaleString();

  return (
    <>
      <div className={fullscreen ? 'min-h-64 flex-1 [&>div]:max-h-none' : ''}>
        {map}
      </div>
      <div
        role="group"
        aria-label="Route playback"
        className="flex flex-col gap-3 border-t px-4 py-3"
      >
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={duration === 0} onClick={toggle}>
            {playing ? (
              <Pause className="size-3.5" />
            ) : (
              <Play className="size-3.5" />
            )}
            {playing ? 'Pause' : 'Play'}
          </Button>
          <input
            type="range"
            aria-label="Playback position"
            aria-valuetext={timeLabel}
            className="accent-signal h-6 min-w-0 flex-1 cursor-pointer disabled:cursor-not-allowed"
            min={0}
            max={duration}
            step={1000}
            value={elapsed}
            disabled={duration === 0}
            onChange={(e) => setPosition(Number(e.target.value))}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-sm tabular-nums">
            <span data-testid="playback-time" className="font-medium">
              {timeLabel}
            </span>
            <span className="text-muted-foreground">
              {' · '}
              {now.speed === null
                ? 'Speed unknown'
                : `${Math.round(now.speed)} km/h`}
            </span>
          </p>
          <div role="group" aria-label="Playback speed" className="flex gap-1">
            {RATES.map((value) => (
              <Button
                key={value}
                size="sm"
                variant={value === rate ? 'secondary' : 'ghost'}
                aria-pressed={value === rate}
                onClick={() => setRate(value)}
              >
                {value}×
              </Button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
