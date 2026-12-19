import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  Video,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type {
  BrollClip,
  CaptionWord,
  PopupClip,
  Project,
  SfxClip,
  TextClip,
  VideoClip,
} from '../../shared/project';
import {
  AlertTriangle,
  ArrowUp,
  BadgeDollarSign,
  Check,
  Clock,
  Eye,
  Flame,
  Heart,
  Play,
  Rocket,
  Sparkles,
  Star,
  Target,
  ThumbsUp,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { transitionById } from '../../shared/transitions';

export type RangkaiVideoProps = { state: Project; baseUrl?: string };

const absoluteSrc = (src: string, baseUrl = ''): string => {
  if (!src) return src;
  if (/^(https?:|data:|blob:)/i.test(src)) return src;
  return `${baseUrl.replace(/\/+$/, '')}${src.startsWith('/') ? src : `/${src}`}`;
};

const CARD_THEMES: Record<string, { bg: string; accent: string; text: string; muted: string }> = {
  lime: { bg: '#0B1206', accent: '#C8FF3D', text: '#F4FFD9', muted: '#B7C79A' },
  violet: { bg: '#0D0A1A', accent: '#8B7BFF', text: '#F0ECFF', muted: '#B8AEE0' },
  cyan: { bg: '#061217', accent: '#4DE1FF', text: '#E3FBFF', muted: '#9BC6CE' },
  amber: { bg: '#140F04', accent: '#FFC45C', text: '#FFF3D9', muted: '#C9B68E' },
  red: { bg: '#150607', accent: '#FF5D5D', text: '#FFE8E8', muted: '#D3A0A0' },
  dark: { bg: '#0A0C10', accent: '#F2F5F9', text: '#F7F9FC', muted: '#AEB7C4' },
};

type GlyphProps = { size?: number; color?: string; strokeWidth?: number };
const GLYPHS: Record<string, React.ComponentType<GlyphProps>> = {
  sparkles: Sparkles,
  flame: Flame,
  zap: Zap,
  check: Check,
  star: Star,
  'arrow-up': ArrowUp,
  eye: Eye,
  heart: Heart,
  target: Target,
  money: BadgeDollarSign,
  rocket: Rocket,
  clock: Clock,
  alert: AlertTriangle,
  thumb: ThumbsUp,
  play: Play,
  trending: TrendingUp,
};

const PopupGlyph: React.FC<{ name: string; size?: number; color?: string }> = ({
  name,
  size = 36,
  color = 'currentColor',
}) => {
  const Glyph = GLYPHS[name] ?? Sparkles;
  return <Glyph size={size} color={color} strokeWidth={2.4} />;
};

const PopupLayer: React.FC<{ clip: PopupClip }> = ({ clip }) => {  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const entry = spring({ frame, fps, config: { damping: 12, stiffness: 210, mass: 0.6 } });
  const exit = interpolate(
    frame,
    [Math.max(0, clip.durationInFrames - 7), clip.durationInFrames],
    [1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
  );
  const entranceOpacity = clip.animation === 'none' ? 1 : interpolate(frame, [0, 4], [0, 1], { extrapolateRight: 'clamp' });
  const entranceY = clip.animation === 'slide-up' ? interpolate(entry, [0, 1], [48, 0]) : 0;
  const entranceScale = clip.animation === 'pop' ? interpolate(entry, [0, 1], [0.55, 1]) : 1;
  const fontSize = Math.round(38 * clip.size);

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          left: `${clip.x * 100}%`,
          top: `${clip.y * 100}%`,
          transform: `translate(-50%, -50%) translateY(${entranceY}px) scale(${entranceScale}) rotate(${clip.rotation}deg)`,
          opacity: entranceOpacity * exit,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: Math.round(12 * clip.size),
          padding: clip.kind === 'icon' ? `${Math.round(14 * clip.size)}px ${Math.round(22 * clip.size)}px` : `${Math.round(16 * clip.size)}px ${Math.round(28 * clip.size)}px`,
          borderRadius: 999,
          background: clip.background,
          color: clip.color,
          border: '2px solid rgba(0,0,0,0.14)',
          boxShadow: '0 18px 50px rgba(0,0,0,0.4)',
          fontFamily: 'Instrument Sans, Arial, sans-serif',
          fontWeight: 800,
          fontSize,
          lineHeight: 1.05,
          letterSpacing: '-0.02em',
          textTransform: 'uppercase',
          whiteSpace: 'nowrap',
          maxWidth: '88%',
        }}
      >
        {clip.kind === 'icon' ? (
          <PopupGlyph name={clip.icon} size={Math.round(38 * clip.size)} color={clip.color} />
        ) : null}
        {clip.text ? <span>{clip.text}</span> : null}
      </div>
    </AbsoluteFill>
  );
};

const VideoLayer: React.FC<{
  clip: VideoClip;
  separateAudio: boolean;
  audioSrc: string;
  baseUrl: string;
}> = ({ clip, separateAudio, audioSrc, baseUrl }) => {
  const focus = `${clip.style.focusPoint.x * 100}% ${clip.style.focusPoint.y * 100}%`;
  return (
    <AbsoluteFill style={{ overflow: 'hidden', backgroundColor: '#000' }}>
      <Video
        src={absoluteSrc(clip.src, baseUrl)}
        trimBefore={clip.fromOffset}
        trimAfter={clip.fromOffset + clip.durationInFrames}
        volume={separateAudio ? 0 : clip.muted ? 0 : clip.volume}
        playbackRate={clip.effects.playbackRate}
        pauseWhenBuffering
        style={{
          width: '100%',
          height: '100%',
          objectFit: clip.style.fit,
          objectPosition: focus,
          transform: `scale(${clip.style.scale}) rotate(${clip.style.rotate}deg)`,
          filter: `blur(${clip.effects.blur}px) brightness(${clip.effects.brightness}) saturate(${clip.effects.saturation})`,
        }}
      />
      {separateAudio ? (
        <Audio
          src={absoluteSrc(audioSrc, baseUrl)}
          trimBefore={clip.fromOffset}
          trimAfter={clip.fromOffset + clip.durationInFrames}
          volume={clip.muted ? 0 : clip.volume}
          playbackRate={clip.effects.playbackRate}
        />
      ) : null}
    </AbsoluteFill>
  );
};

const BrollLayer: React.FC<{ clip: BrollClip; baseUrl: string }> = ({ clip, baseUrl }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fade = Math.min(10, Math.max(1, Math.floor(clip.durationInFrames / 3)));
  const opacity =
    interpolate(frame, [0, fade, clip.durationInFrames - fade, clip.durationInFrames], [0, 1, 1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }) * clip.opacity;

  if (clip.kind === 'card') {
    const theme = CARD_THEMES[clip.theme] ?? CARD_THEMES.dark;
    const enter = spring({ frame, fps, config: { damping: 16, stiffness: 140, mass: 0.8 } });
    const exit = interpolate(
      frame,
      [Math.max(0, clip.durationInFrames - 12), clip.durationInFrames],
      [1, 0],
      { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
    );
    return (
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 78% 18%, ${theme.accent}22 0%, transparent 42%), ${theme.bg}`,
          opacity: opacity * exit,
          alignItems: 'center',
          justifyContent: 'center',
          padding: '8%',
          color: theme.text,
        }}
      >
        <div
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 26,
            transform: `translateY(${interpolate(enter, [0, 1], [56, 0])}px) scale(${interpolate(enter, [0, 1], [0.94, 1])})`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              color: theme.accent,
              fontFamily: 'Instrument Sans, Arial, sans-serif',
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: '0.22em',
            }}
          >
            <span style={{ width: 34, height: 2, background: theme.accent, display: 'inline-block' }} />
            B-ROLL
          </div>
          <div
            style={{
              width: 116,
              height: 116,
              borderRadius: 32,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: `${theme.accent}18`,
              border: `1px solid ${theme.accent}55`,
              transform: `rotate(${interpolate(enter, [0, 1], [-12, 0])}deg)`,
            }}
          >
            <PopupGlyph name={clip.icon} size={54} color={theme.accent} />
          </div>
          <div
            style={{
              fontFamily: 'Instrument Sans, Arial, sans-serif',
              fontSize: clip.title.length > 22 ? 72 : 88,
              lineHeight: 0.98,
              letterSpacing: '-0.045em',
              fontWeight: 800,
              textTransform: 'uppercase',
              color: theme.text,
              maxWidth: '100%',
            }}
          >
            {clip.title || 'B-ROLL'}
          </div>
          {clip.subtitle ? (
            <div
              style={{
                fontFamily: 'Instrument Sans, Arial, sans-serif',
                fontSize: 30,
                lineHeight: 1.3,
                color: theme.muted,
                maxWidth: '90%',
              }}
            >
              {clip.subtitle}
            </div>
          ) : null}
          <div style={{ height: 6, width: 120, background: theme.accent, borderRadius: 4 }} />
        </div>
      </AbsoluteFill>
    );
  }

  const style: React.CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: clip.fit,
    objectPosition: `${clip.focusPoint.x * 100}% ${clip.focusPoint.y * 100}%`,
    opacity,
    borderRadius: clip.radius,
  };
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', padding: 0 }}>
      {clip.media === 'video' ? (
        <Video src={absoluteSrc(clip.src, baseUrl)} muted style={style} />
      ) : (
        <Img src={absoluteSrc(clip.src, baseUrl)} style={style} />
      )}
    </AbsoluteFill>
  );
};

const CaptionLayer: React.FC<{ clip: TextClip; project: Project }> = ({ clip, project }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const style = project.captionStyle;
  const absolute = clip.startFrame + frame;

  const words: CaptionWord[] =
    clip.words.length > 0
      ? clip.words
      : [{ text: clip.text, startFrame: clip.startFrame, endFrame: clip.startFrame + clip.durationInFrames }];

  const entry = spring({ frame: Math.max(0, frame), fps, config: { damping: 14, stiffness: 180, mass: 0.7 } });
  const slideY = style.animation === 'slide' ? interpolate(entry, [0, 1], [42, 0]) : 0;
  const groupOpacity = style.animation === 'none' ? 1 : interpolate(frame, [0, 4], [0, 1], { extrapolateRight: 'clamp' });
  const groupScale = style.animation === 'pop' ? interpolate(entry, [0, 1], [0.82, 1]) : 1;

  const justify =
    style.position === 'bottom' ? 'flex-end' : style.position === 'center' ? 'center' : 'flex-start';

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: justify,
        paddingLeft: '6%',
        paddingRight: '6%',
        paddingBottom: style.marginV,
        paddingTop: style.marginV,
      }}
    >
      <div
        style={{
          opacity: groupOpacity,
          transform: `translateY(${slideY}px) scale(${groupScale})`,
          textAlign: 'center',
          fontFamily: `${style.fontFamily}, Arial, sans-serif`,
          fontWeight: 800,
          fontSize: style.fontSize,
          letterSpacing: '-0.01em',
          lineHeight: 1.04,
          color: style.color,
          textTransform: style.uppercase ? 'uppercase' : 'none',
          WebkitTextStrokeWidth: style.outlineWidth,
          WebkitTextStrokeColor: style.outlineColor,
          paintOrder: 'stroke fill',
          filter: 'drop-shadow(0 8px 18px rgba(0,0,0,0.45))',
          background: style.backdrop ? 'rgba(5,6,7,0.62)' : 'transparent',
          padding: style.backdrop ? '14px 26px' : 0,
          borderRadius: style.backdrop ? 18 : 0,
          width: '100%',
          maxWidth: '100%',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            alignItems: 'baseline',
            columnGap: '0.4em',
            rowGap: '0.02em',
            width: '100%',
          }}
        >
          {words.map((word, index) => {
            const active = absolute >= word.startFrame && absolute < word.endFrame;
            const since = Math.max(0, absolute - word.startFrame);
            const pop = spring({ frame: since, fps, config: { damping: 12, stiffness: 220, mass: 0.5 } });
            const scale = active ? 1.08 + 0.04 * pop : 1;
            return (
              <span
                key={`${clip.id}-${index}`}
                style={{
                  display: 'inline-block',
                  color: active ? style.activeColor : style.color,
                  transform: `scale(${scale})`,
                  transformOrigin: 'center bottom',
                  transition: 'color 60ms linear',
                }}
              >
                {word.text}
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const TransitionOverlay: React.FC<{ libraryId: string; durationInFrames: number }> = ({
  libraryId,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const item = transitionById(libraryId);
  if (!item || item.kind === 'cut') return null;
  const mid = Math.max(1, Math.floor(durationInFrames / 2));
  const opacity =
    item.kind === 'flash'
      ? interpolate(frame, [0, Math.min(2, mid), durationInFrames], [0, 1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : interpolate(frame, [0, mid, durationInFrames], [0, 1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
  return (
    <AbsoluteFill
      style={{
        backgroundColor: item.color,
        opacity,
        pointerEvents: 'none',
      }}
    />
  );
};

export const RangkaiVideo: React.FC<RangkaiVideoProps> = ({ state, baseUrl = '' }) => {
  const videoTrack = state.tracks.find((track) => track.type === 'video');
  const brollTrack = state.tracks.find((track) => track.type === 'broll');
  const captionTrack = state.tracks.find((track) => track.type === 'captions');
  const audioTrack = state.tracks.find((track) => track.type === 'audio');
  const separateAudio = state.source?.previewAudio === 'separate' && Boolean(state.source?.stream?.audioUrl);
  const audioSrc = `/api/projects/${state.id}/audio`;

  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      {videoTrack?.hidden
        ? null
        : (videoTrack?.clips ?? [])
            .filter((clip): clip is VideoClip => clip.type === 'video')
            .sort((a, b) => a.startFrame - b.startFrame)
            .map((clip) => (
              <Sequence
                key={clip.id}
                from={clip.startFrame}
                durationInFrames={clip.durationInFrames}
                premountFor={45}
              >
                <VideoLayer clip={clip} separateAudio={separateAudio} audioSrc={audioSrc} baseUrl={baseUrl} />
              </Sequence>
            ))}

      {state.transitions.map((transition) => {
        const item = transitionById(transition.libraryId);
        const left = state.tracks
          .flatMap((track) => track.clips)
          .find((clip) => clip.id === transition.leftClipId && clip.type === 'video');
        const right = state.tracks
          .flatMap((track) => track.clips)
          .find((clip) => clip.id === transition.rightClipId && clip.type === 'video');
        if (!item || item.kind === 'cut' || !left || !right) return null;
        const duration = Math.max(1, Math.min(transition.durationInFrames, left.durationInFrames, right.durationInFrames));
        const boundary = left.startFrame + left.durationInFrames;
        const from = Math.max(0, boundary - Math.floor(duration / 2));
        return (
          <Sequence key={transition.id} from={from} durationInFrames={duration} premountFor={20}>
            <TransitionOverlay libraryId={transition.libraryId} durationInFrames={duration} />
          </Sequence>
        );
      })}

      {brollTrack?.hidden
        ? null
        : (brollTrack?.clips ?? [])
            .filter((clip): clip is BrollClip => clip.type === 'broll')
            .map((clip) => (
              <Sequence key={clip.id} from={clip.startFrame} durationInFrames={clip.durationInFrames} premountFor={30}>
                <BrollLayer clip={clip} baseUrl={baseUrl} />
              </Sequence>
            ))}

      {audioTrack?.hidden
        ? null
        : (audioTrack?.clips ?? [])
            .filter((clip): clip is SfxClip => clip.type === 'sfx')
            .map((clip) => (
              <Sequence
                key={clip.id}
                from={clip.startFrame}
                durationInFrames={clip.durationInFrames}
                premountFor={30}
              >
                <Audio
                  src={absoluteSrc(clip.src, baseUrl)}
                  trimBefore={0}
                  trimAfter={clip.durationInFrames}
                  volume={clip.volume}
                />
              </Sequence>
            ))}

      {captionTrack?.hidden
        ? null
        : (captionTrack?.clips ?? [])
            .filter((clip): clip is TextClip => clip.type === 'text')
            .map((clip) => (
              <Sequence
                key={clip.id}
                from={clip.startFrame}
                durationInFrames={clip.durationInFrames}
                premountFor={30}
              >
                <CaptionLayer clip={clip} project={state} />
              </Sequence>
            ))}

      {brollTrack?.hidden
        ? null
        : (brollTrack?.clips ?? [])
            .filter((clip): clip is PopupClip => clip.type === 'popup')
            .map((clip) => (
              <Sequence
                key={clip.id}
                from={clip.startFrame}
                durationInFrames={clip.durationInFrames}
                premountFor={30}
              >
                <PopupLayer clip={clip} />
              </Sequence>
            ))}
    </AbsoluteFill>
  );
};
