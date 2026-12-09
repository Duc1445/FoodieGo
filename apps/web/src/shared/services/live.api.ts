import { api } from '../api/api';
import type { LatLng } from '../realtime/types';

export interface RideQuote {
  quoteId: string; cityId: string; distanceM: number; fareVnd: number;
  surgeMultiplier: number; expiresAtMs: number; polyline: [number, number][];
}
export interface DriverPing { lat: number; lng: number; heading?: number; speedKmh?: number; recordedAtMs: number }
export interface LiveSnapshot {
  cityId: string;
  drivers: { id: string; lat: number; lng: number; status: string; lost: boolean }[];
  searching: { orderId: string; lat: number; lng: number; serviceType: string }[];
  surge: number;
  dispatchers: Record<string, boolean>;
  stuck: string[];
}
export interface LiveCity {
  id: string; name: string; enabled: boolean;
  center: LatLng | [number, number]; bbox: unknown;
}
export type DemoAction = 'kill-dispatcher' | 'dead-zone' | 'burst' | 'peak' | 'peak-end' | 'city' | 'bots';

// Every call returns the response body as the API sends it.
const body = async <T>(p: Promise<{ data: T }>): Promise<T> => (await p).data;

export const quoteRide = (pickup: LatLng, dropoff: LatLng) =>
  body<RideQuote>(api.post('/rides/quote', { pickup, dropoff }));
export const createRide = (data: {
  quoteId: string; pickup: LatLng; dropoff: LatLng;
  pickupAddress?: string; dropoffAddress?: string; paymentMethod: 'cash';
}) => body<{ data: unknown }>(api.post('/rides', data));
export const getDeliveryQuote = (addressId: string) =>
  body<{ distanceM: number; deliveryFee: number; surgeMultiplier: number; cityId: string }>(
    api.get('/cart/delivery-quote', { params: { addressId } }));
export const driverStatus = (orderId: string, status: 'PICKED_UP' | 'DELIVERED') =>
  body<{ data: unknown }>(api.post(`/orders/${orderId}/driver-status`, { status }));
export const adminResolve = (orderId: string, action: 'DELIVERED' | 'CANCELLED', reason: string) =>
  body<{ data: unknown }>(api.post(`/admin/orders/${orderId}/resolve`, { action, reason }));

export const ping = (p: DriverPing | { pings: DriverPing[] }) =>
  body<{ accepted: number; dropped: number }>(api.post('/location/ping', p));
export const goOnline = () => body<{ status: string }>(api.post('/location/online'));
export const goOffline = () => body<{ status: string }>(api.post('/location/offline'));
export const getMyLocation = () => body<Record<string, string>>(api.get('/location/me'));
export const getRoute = (from: LatLng, to: LatLng) =>
  body<{ polyline: [number, number][]; distanceM: number }>(
    api.get('/location/route', { params: { from: `${from.lat},${from.lng}`, to: `${to.lat},${to.lng}` } }));

export const currentOffer = () => body<{ data: unknown | null }>(api.get('/dispatch/offers/current'));
export const acceptOffer = (orderId: string) =>
  body<{ data: { orderId: string; status: 'ASSIGNED' } }>(api.post(`/dispatch/offers/${orderId}/accept`));
export const declineOffer = (orderId: string) => body<unknown>(api.post(`/dispatch/offers/${orderId}/decline`));
export const releaseOrder = (orderId: string) => body<unknown>(api.post(`/dispatch/orders/${orderId}/release`));

export const liveSnapshot = (city: string) =>
  body<LiveSnapshot>(api.get('/admin/live/snapshot', { params: { city } }));
export const liveCities = () => body<LiveCity[]>(api.get('/admin/live/cities'));
export const demo = (action: DemoAction, data: Record<string, unknown> = {}) =>
  body<unknown>(api.post(`/admin/live/demo/${action}`, data));
