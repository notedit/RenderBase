import React from 'react';
import { Composition, AbsoluteFill, useCurrentFrame, interpolate } from 'remotion';

const HelloComposition: React.FC<{ title: string }> = ({ title }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 30], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: '#101820', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ color: '#FEE715', fontFamily: 'sans-serif', fontSize: 96, opacity }}>
        {title}
      </div>
      <div style={{ color: '#fff', fontFamily: 'sans-serif', fontSize: 32, marginTop: 24, opacity }}>
        frame {frame}
      </div>
    </AbsoluteFill>
  );
};

export const RemotionRoot: React.FC = () => (
  <Composition
    id="Hello"
    component={HelloComposition}
    durationInFrames={30}
    fps={30}
    width={640}
    height={360}
    defaultProps={{ title: 'RenderBase' }}
  />
);
