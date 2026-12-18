import { solveFem, type FemInput, type FemResult } from './femSolver';

export type FemReply = { result: FemResult } | { error: string };

self.onmessage = ({ data }: MessageEvent<FemInput>) => {
  try {
    const result = solveFem(data);
    const message: FemReply = { result };
    self.postMessage(message, {
      transfer: [
        result.centers.buffer,
        result.stresses.buffer,
        result.displacements.buffer,
        result.principalStresses.buffer,
        result.minPrincipalStresses.buffer,
        result.shearStresses.buffer,
        result.safetyFactors.buffer,
        result.nodePositions.buffer,
        result.nodeDisplacements.buffer,
        result.elementNodes.buffer,
      ],
    });
  } catch (error) {
    const message: FemReply = { error: error instanceof Error ? error.message : String(error) };
    self.postMessage(message);
  }
};
