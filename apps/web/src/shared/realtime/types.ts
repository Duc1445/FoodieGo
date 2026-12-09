// Realtime socket: ws://host:3009/ws?city=..&orderId=.. ; the JWT is sent as subprotocols ['bearer', token], not in the URL.
export interface LatLng { lat: number; lng: number }
export type ServiceType = 'FOOD' | 'RIDE';
export type DriverLiveStatus = 'AVAILABLE' | 'BUSY' | 'OFFLINE';

interface Base { ts: number }

export interface LocationUpdated extends Base {
  type: 'LocationUpdated';
  driverId: string; cityId: string; lat: number; lng: number; status: DriverLiveStatus; heading?: number;
}
export interface OrderStatusChanged extends Base {
  type: 'OrderStatusChanged';
  orderId: string; cityId: string; serviceType: ServiceType; from: string; to: string; driverId?: string; pickup: LatLng;
}
export interface SurgeUpdated extends Base {
  type: 'SurgeUpdated'; cityId: string; multiplier: number; searching: number; available: number;
}
export interface DriverConnectionLost extends Base {
  type: 'DriverConnectionLost'; driverId: string; orderId: string; cityId: string; sinceMs: number;
}
export interface OrderStuck extends Base { type: 'OrderStuck'; orderId: string; cityId: string }
export interface DispatchOffer extends Base {
  type: 'DispatchOffer';
  orderId: string; serviceType: ServiceType; cityId: string; pickup: LatLng; dropoff: LatLng;
  distanceM: number; fareVnd: number; cashToCollectVnd: number; restaurantName?: string; expiresAtMs: number;
}
export interface OfferRevoked extends Base { type: 'OfferRevoked'; orderId: string; reason: string }
export interface DriverLocation extends Base {
  type: 'DriverLocation'; orderId: string; driverId: string; lat: number; lng: number; heading?: number;
}
export interface DispatcherStatus extends Base {
  type: 'DispatcherStatus'; instances: Record<string, boolean>;
}

export interface BatchFrame {
  type: 'batch'; items: Exclude<RealtimeMessage, BatchFrame>[];
}

export type RealtimeMessage =
  | BatchFrame | LocationUpdated | OrderStatusChanged | SurgeUpdated | DriverConnectionLost | OrderStuck
  | DispatchOffer | OfferRevoked | DriverLocation | DispatcherStatus;
