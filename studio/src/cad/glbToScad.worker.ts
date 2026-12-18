import { convertGlbToOpenScad, type GlbConvertOptions } from './glbToScadConverter';

self.onmessage = (event: MessageEvent<{ bytes: ArrayBuffer; options: GlbConvertOptions }>) => {
  try {
    self.postMessage({ result: convertGlbToOpenScad(event.data.bytes, event.data.options) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
