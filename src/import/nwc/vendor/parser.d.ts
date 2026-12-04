export interface NWCFile {
  version: number;
  title: string;
  staffs: { name: string; objects: unknown[]; lyrics: unknown[] }[];
}
export function parseNWC(buffer: Uint8Array): NWCFile;
