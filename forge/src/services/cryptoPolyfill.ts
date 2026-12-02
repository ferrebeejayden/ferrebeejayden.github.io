/** Native: expose expo-crypto's CSPRNG as globalThis.crypto for uuid(). */
import * as Crypto from 'expo-crypto';

const g = globalThis as unknown as { crypto?: Record<string, unknown> };
g.crypto = g.crypto ?? {};
if (!g.crypto.getRandomValues) g.crypto.getRandomValues = Crypto.getRandomValues;
if (!g.crypto.randomUUID) g.crypto.randomUUID = Crypto.randomUUID;

export {};
