export const SEALS: { public: string; personal: string };
export function sealSnapshot<T extends { product?: string }>(snap: T, by: string): T;
export function snapshotBoundaryProblems(snap: unknown, expected?: string): string[];
export function assertSnapshotBoundary<T>(snap: T, expected?: string): T;
