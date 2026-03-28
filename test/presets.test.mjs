import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../src/api/presets.mjs';

describe('Render Presets', () => {
  it('has preview, standard, and hq presets', () => {
    assert.ok(PRESETS.preview);
    assert.ok(PRESETS.standard);
    assert.ok(PRESETS.hq);
  });

  it('preview uses ultrafast and half scale', () => {
    assert.equal(PRESETS.preview.x264Preset, 'ultrafast');
    assert.equal(PRESETS.preview.scale, 0.5);
    assert.equal(PRESETS.preview.imageFormat, 'jpeg');
    assert.equal(PRESETS.preview.jpegQuality, 60);
  });

  it('standard uses fast preset and full scale', () => {
    assert.equal(PRESETS.standard.x264Preset, 'fast');
    assert.equal(PRESETS.standard.scale, 1.0);
    assert.equal(PRESETS.standard.imageFormat, 'jpeg');
    assert.equal(PRESETS.standard.jpegQuality, 80);
  });

  it('hq uses medium preset and png', () => {
    assert.equal(PRESETS.hq.x264Preset, 'medium');
    assert.equal(PRESETS.hq.scale, 1.0);
    assert.equal(PRESETS.hq.imageFormat, 'png');
    assert.equal(PRESETS.hq.audioCodec, 'aac');
  });
});
