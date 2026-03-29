export interface PresetOptions {
  imageFormat: string;
  jpegQuality?: number;
  x264Preset: string;
  audioCodec: string;
  scale: number;
}

export const PRESETS: Record<string, PresetOptions> = {
  preview: {
    imageFormat: 'jpeg',
    jpegQuality: 60,
    x264Preset: 'ultrafast',
    audioCodec: 'mp3',
    scale: 0.5,
  },
  standard: {
    imageFormat: 'jpeg',
    jpegQuality: 80,
    x264Preset: 'fast',
    audioCodec: 'mp3',
    scale: 1.0,
  },
  hq: {
    imageFormat: 'png',
    x264Preset: 'medium',
    audioCodec: 'aac',
    scale: 1.0,
  },
};
