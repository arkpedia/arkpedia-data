export interface MediaDelivery {
  version: 1 | 2;
  baseRevision: string;
  /** Folder -> the revision that stores it, where that is not the base. */
  overrides: Record<string, string>;
  /** Version 2, image and skin art only: revision -> folder -> file names stored there. */
  files?: Record<string, Record<string, string[]>>;
}
export type MediaDeliveryMaps = Record<string, Record<string, MediaDelivery>>;
export declare const MAX_MEDIA_DELIVERY_BYTES: number;
export function reusesMediaFiles(repository: string): boolean;
export function mediaGroup(repository: string, path: string): string;
export function validateMediaDelivery(value: unknown): MediaDeliveryMaps;
export function mediaRevision(maps: MediaDeliveryMaps | undefined, repository: string, revision: string, encodedPath: string, rawPath?: boolean): string;
