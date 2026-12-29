export interface DesignProgress {
  progress: true;
  stage: string;
  parts: number;
}

export type ProgressFn = (update: DesignProgress) => void;

export function progressEvent(stage: string, parts = 0): DesignProgress {
  return { progress: true, stage, parts };
}

export function draftedPartCount(text: string): number {
  const matches = text.match(/"solids"\s*:/g);
  return matches ? matches.length : 0;
}
