import { analyzeAudio } from '../shared/analysis';
self.onmessage = (event: MessageEvent<Float32Array>) => {
  try {
    const analysis = analyzeAudio(event.data, progress => self.postMessage({ progress }));
    self.postMessage({ analysis }, { transfer: [analysis.samples.buffer] });
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
