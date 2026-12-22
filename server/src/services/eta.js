import { config } from '../config.js';

const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in km between two {lat, lng} points. */
export function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Travel minutes from restaurant to address: fixed handover + distance at rider speed. */
export function travelMinutes(restaurant, address) {
  const km = haversineKm(restaurant, address);
  return Math.round(config.handoverMinutes + (km / config.riderSpeedKmph) * 60);
}

/** Delivery ETA in minutes = prep time + distance-based travel time. */
export function etaMinutes(prepMinutes, restaurant, address) {
  return prepMinutes + travelMinutes(restaurant, address);
}

export const round1 = (n) => Math.round(n * 10) / 10;
