import {
  decomposeScadToDisassemblableDesign,
  type ScadDecompositionResult,
} from './scadScadzConverter';

type DecomposeOpts = NonNullable<Parameters<typeof decomposeScadToDisassemblableDesign>[1]>;

export interface ConverterWorkerRequest {
  id: number;
  scadText: string;
  options: Omit<DecomposeOpts, 'resolveInclude' | 'resolveAssetPath'>;
}

export interface ConverterWorkerResponse {
  id: number;
  ok: boolean;
  result?: ScadDecompositionResult;
  error?: string;
}

self.onmessage = (ev: MessageEvent<ConverterWorkerRequest>) => {
  const { id, scadText, options } = ev.data;
  try {
    const result = decomposeScadToDisassemblableDesign(scadText, options);
    const resp: ConverterWorkerResponse = { id, ok: true, result };
    (self as unknown as Worker).postMessage(resp);
  } catch (err) {
    const resp: ConverterWorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(resp);
  }
};
