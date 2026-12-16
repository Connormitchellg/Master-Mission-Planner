/* Magnetic variation from the World Magnetic Model 2025 (magvar package). East positive. */
import { magvar as wmm } from 'magvar';

export const magvarAt = (lat: number, lon: number, date: Date = new Date()): number => wmm(lat, lon, 0, date);

export const mvText = (v: number): string => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? 'E' : 'W'}`;
