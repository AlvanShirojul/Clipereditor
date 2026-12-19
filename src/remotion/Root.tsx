import React from 'react';
import { Composition } from 'remotion';
import { RangkaiVideo, type RangkaiVideoProps } from './RangkaiVideo';
import { MotionBroll } from './MotionBroll';
import { makeDefaultProject } from '../../shared/project';
import { makeDefaultMotionSpec, type MotionBrollSpec } from '../../shared/motion';

const placeholder = makeDefaultProject({ id: 'render-placeholder', name: 'Rangkai', aspectRatio: '9:16' });
const motionPlaceholder = makeDefaultMotionSpec();

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="RangkaiVideo"
      component={RangkaiVideo}
      durationInFrames={300}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ state: placeholder, baseUrl: '' } satisfies RangkaiVideoProps}
      calculateMetadata={({ props }) => {
        const state = (props as RangkaiVideoProps).state;
        return {
          width: state.width,
          height: state.height,
          fps: state.fps,
          durationInFrames: Math.max(1, state.durationInFrames),
        };
      }}
    />
    <Composition
      id="MotionBroll"
      component={MotionBroll}
      durationInFrames={motionPlaceholder.durationInFrames}
      fps={motionPlaceholder.fps}
      width={motionPlaceholder.width}
      height={motionPlaceholder.height}
      defaultProps={{ spec: motionPlaceholder }}
      calculateMetadata={({ props }) => {
        const spec = (props as { spec: MotionBrollSpec }).spec;
        return {
          width: spec.width,
          height: spec.height,
          fps: spec.fps,
          durationInFrames: Math.max(1, spec.durationInFrames),
        };
      }}
    />
  </>
);
