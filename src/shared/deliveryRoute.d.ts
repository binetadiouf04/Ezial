export const HUB_MERGE_METERS: number;
export const MAX_ROUTE_POINTS: number;
export interface RawPickupPoint { lat: number; lng: number; name?: string; shopId?: string; supplierId?: string }
export interface PickupPoint { key: string; lat: number; lng: number; names: string[]; shopIds: string[]; supplierIds: string[] }
export interface LatLng { lat: number; lng: number }
export interface RouteStop { seq: number; kind: 'pickup' | 'hub' | 'client'; key: string; lat: number; lng: number; names: string[]; shopIds: string[]; supplierIds: string[]; legMeters: number }
export interface PlannedRoute { stops: RouteStop[]; totalMeters: number; feeFcfa: number; collectionFcfa: number; usesHub: boolean }
export interface RouteNode { id: string; lat: number; lng: number }
export function deliveryFeeForMeters(meters: number): number | null;
export const MULTI_SHOP_COLLECTION_FCFA: number;
export function multiShopCollectionFee(shopCount: number): number;
export function pointKey(lat: number, lng: number): string;
export function haversineMeters(a: LatLng, b: LatLng): number;
export function groupPickupPoints(raw: RawPickupPoint[]): PickupPoint[] | null;
export function routeNodes(points: PickupPoint[], client: LatLng, hub: LatLng | null, hubRequired: boolean): { usesHub: boolean; atHub: PickupPoint[]; others: PickupPoint[]; origins: RouteNode[]; destinations: RouteNode[] };
export function planRoute(input: { points: PickupPoint[]; client: LatLng; hub?: LatLng | null; hubRequired?: boolean; dist: (from: string, to: string) => number | null | undefined }): PlannedRoute | null;
export function nextRouteStop(stops: RouteStop[], state: { done?: Set<number>; ready?: Set<number>; outForDelivery?: boolean }): { seq: number; waiting: boolean };
