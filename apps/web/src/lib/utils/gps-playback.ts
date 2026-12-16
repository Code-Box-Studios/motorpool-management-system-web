import type { GpsDataRow } from '@/lib/api/gps';
import { gpsPositionTime, hasGpsPosition, ROUTE_GAP_MS } from './gps-tracking';

export interface PlaybackFrame {
  /** When the position was measured. */
  time: number;
  /** Where it falls on the playback clock, which skips the gaps. */
  playAt: number;
  latitude: number;
  longitude: number;
  speed: number | null;
  /** No reports led up to this one, so nothing is known of the way here. */
  afterGap: boolean;
}

/** Recorded positions in time order, on a clock without the missing intervals. */
export function buildPlayback(points: GpsDataRow[]): PlaybackFrame[] {
  const frames: PlaybackFrame[] = [];
  for (const point of points) {
    const time = Date.parse(gpsPositionTime(point));
    if (!hasGpsPosition(point) || !Number.isFinite(time)) continue;
    const previous = frames.at(-1);
    if (previous && time < previous.time) continue;
    const elapsed = previous ? time - previous.time : 0;
    const afterGap = elapsed > ROUTE_GAP_MS;
    frames.push({
      time,
      playAt: previous ? previous.playAt + (afterGap ? 0 : elapsed) : 0,
      latitude: point.latitude!,
      longitude: point.longitude!,
      speed: point.speed,
      afterGap
    });
  }
  return frames;
}

/**
 * The vehicle at a moment of playback. Between two reports the position moves in
 * a straight line; the speed stays the last one reported, never an invented one.
 * Across a gap the vehicle jumps. `frames` must not be empty.
 */
export function playbackAt(
  frames: PlaybackFrame[],
  elapsed: number
): Pick<PlaybackFrame, 'time' | 'latitude' | 'longitude' | 'speed'> {
  let low = 0;
  let high = frames.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (frames[middle].playAt <= elapsed) low = middle;
    else high = middle - 1;
  }
  const current = frames[low];
  const next = frames[low + 1];
  if (!next || next.afterGap || elapsed <= current.playAt) return current;
  const share = (elapsed - current.playAt) / (next.playAt - current.playAt);
  const between = (from: number, to: number) => from + (to - from) * share;
  return {
    time: between(current.time, next.time),
    latitude: between(current.latitude, next.latitude),
    longitude: between(current.longitude, next.longitude),
    speed: current.speed
  };
}
