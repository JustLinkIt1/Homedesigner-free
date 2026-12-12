import { registerPlugin } from '@capacitor/core';
import { isIosApp } from './platform';
import { isRoomScan, type RoomScan } from './roomScan';

/** ios/App/App/RoomScanPlugin.swift */
interface RoomScanPlugin {
  isSupported(): Promise<{ supported: boolean }>;
  scan(): Promise<RoomScan | { cancelled: true }>;
}

const RoomScanNative = registerPlugin<RoomScanPlugin>('RoomScan');

/**
 * True on an iPhone or iPad with a LiDAR scanner and iOS 16+. False on the web,
 * on Android, and in an iOS build from before the scanner was added (the
 * plugin is then missing and the call rejects).
 */
export async function roomScanSupported(): Promise<boolean> {
  if (!isIosApp()) return false;
  try {
    return (await RoomScanNative.isSupported()).supported === true;
  } catch {
    return false;
  }
}

/** Run a scan. Null when the user cancelled; throws when the scan failed. */
export async function scanRoom(): Promise<RoomScan | null> {
  const res = await RoomScanNative.scan();
  if ('cancelled' in res && res.cancelled) return null;
  if (!isRoomScan(res)) throw new Error('The scan came back empty');
  return res;
}
