import React from 'react';
import { AbsoluteFill, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from 'remotion';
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
import type { MotionBrollSpec, MotionScene } from '../../shared/motion';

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

const Glyph: React.FC<{ name: string; size?: number; color?: string }> = ({
  name,
  size = 64,
  color = 'currentColor',
}) => {
  const Icon = GLYPHS[name] ?? Sparkles;
  return <Icon size={size} color={color} strokeWidth={2.2} />;
};

const PALETTE: Record<
  string,
  { bg: string; fg: string; muted: string; accent: string; line: string; dark?: boolean }
> = {
  lime: { bg: '#F2EEE2', fg: '#0B0D10', muted: '#5B5F57', accent: '#B7E400', line: 'rgba(11,13,16,0.16)' },
  violet: { bg: '#F0EDE4', fg: '#141024', muted: '#5F5870', accent: '#7B5CFF', line: 'rgba(20,16,36,0.16)' },
  cyan: { bg: '#EEF1EA', fg: '#071417', muted: '#526568', accent: '#00B8D9', line: 'rgba(7,20,23,0.16)' },
  amber: { bg: '#F4EEDF', fg: '#161006', muted: '#6B5B3E', accent: '#D89B00', line: 'rgba(22,16,6,0.16)' },
  red: { bg: '#F3ECE7', fg: '#190A0A', muted: '#6E5050', accent: '#E23D3D', line: 'rgba(25,10,10,0.16)' },
  dark: { bg: '#0A0C10', fg: '#F7F9FC', muted: '#9AA6B8', accent: '#C8FF3D', line: 'rgba(247,249,252,0.18)', dark: true },
};

const SceneFrame: React.FC<{ scene: MotionScene; frame: number; fps: number; palette: typeof PALETTE[string]; index: number }> = ({
  scene,
  frame,
  fps,
  palette,
  index,
}) => {
  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 150, mass: 0.7 } });
  const reveal = interpolate(enter, [0, 1], [0, 1]);
  const rise = interpolate(enter, [0, 1], [64, 0]);
  const words = (scene.text || '').split(/\s+/).filter(Boolean);

  return (
    <AbsoluteFill
      style={{
        background: palette.bg,
        color: palette.fg,
        padding: '7%',
        fontFamily: 'Instrument Sans, Arial, sans-serif',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 16, letterSpacing: '0.16em', fontWeight: 700 }}>
        <span>RANGKAI / B-ROLL</span>
        <span style={{ color: palette.muted }}>0{index + 1}</span>
      </div>
      <div style={{ height: 2, background: palette.line, marginTop: 16, transform: `scaleX(${reveal})`, transformOrigin: 'left' }} />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 26 }}>
        {scene.kind === 'title' || scene.kind === 'outro' ? (
          <>
            <div style={{ transform: `translateY(${rise}px)`, opacity: reveal }}>
              <div style={{ fontSize: scene.text.length > 18 ? 92 : 124, lineHeight: 0.92, letterSpacing: '-0.06em', fontWeight: 850, textTransform: 'uppercase' }}>
                {scene.text}
              </div>
              <div style={{ width: 150, height: 14, background: palette.accent, marginTop: 26, transform: `scaleX(${reveal})`, transformOrigin: 'left' }} />
            </div>
            {scene.subtext ? (
              <div style={{ fontSize: 34, lineHeight: 1.3, color: palette.muted, maxWidth: '86%', opacity: reveal }}>
                {scene.subtext}
              </div>
            ) : null}
            <div style={{ display: 'flex', alignItems: 'center', gap: 15, color: palette.accent, opacity: reveal }}>
              <Glyph name={scene.icon} size={30} color={palette.accent} />
              <span style={{ fontSize: 18, letterSpacing: '0.16em', fontWeight: 700 }}>{scene.kind === 'outro' ? 'FOLLOW FOR MORE' : 'MOTION B-ROLL'}</span>
            </div>
          </>
        ) : scene.kind === 'words' ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 20, rowGap: 6 }}>
            {words.map((word, wordIndex) => {
              const wordSpring = spring({
                frame: Math.max(0, frame - wordIndex * 4),
                fps,
                config: { damping: 12, stiffness: 220, mass: 0.5 },
              });
              return (
                <span
                  key={`${word}-${wordIndex}`}
                  style={{
                    display: 'inline-block',
                    fontSize: 86,
                    lineHeight: 1,
                    letterSpacing: '-0.055em',
                    fontWeight: 850,
                    textTransform: 'uppercase',
                    color: wordIndex === words.length - 1 ? palette.accent : palette.fg,
                    transform: `translateY(${interpolate(wordSpring, [0, 1], [52, 0])}px) scale(${interpolate(wordSpring, [0, 1], [0.9, 1])})`,
                    opacity: wordSpring,
                  }}
                >
                  {word}
                </span>
              );
            })}
            {scene.subtext ? <div style={{ width: '100%', marginTop: 18, fontSize: 30, color: palette.muted }}>{scene.subtext}</div> : null}
          </div>
        ) : scene.kind === 'stat' ? (
          <div style={{ transform: `translateY(${rise}px)`, opacity: reveal }}>
            <div style={{ fontSize: 210, lineHeight: 0.82, letterSpacing: '-0.07em', fontWeight: 850, color: palette.accent }}>
              {scene.text}
            </div>
            <div style={{ fontSize: 46, lineHeight: 1.25, maxWidth: '82%', marginTop: 28 }}>{scene.subtext || 'dari transkrip video'}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 26, color: palette.muted }}>
              <Glyph name={scene.icon} size={28} color={palette.accent} />
              <span style={{ fontSize: 18, letterSpacing: '0.12em' }}>ANGKA DARI VIDEO</span>
            </div>
          </div>
        ) : scene.kind === 'quote' ? (
          <div style={{ transform: `translateY(${rise}px)`, opacity: reveal }}>
            <div style={{ fontSize: 120, lineHeight: 0.6, color: palette.accent, fontWeight: 850 }}>“</div>
            <div style={{ fontSize: 58, lineHeight: 1.16, letterSpacing: '-0.035em', fontWeight: 700, maxWidth: '92%' }}>
              {scene.text}
            </div>
            {scene.subtext ? <div style={{ marginTop: 24, fontSize: 26, color: palette.muted }}>{scene.subtext}</div> : null}
          </div>
        ) : (
          <div style={{ transform: `translateY(${rise}px) scale(${interpolate(enter, [0, 1], [0.86, 1])})`, opacity: reveal, display: 'flex', flexDirection: 'column', gap: 28 }}>
            <div
              style={{
                width: 190,
                height: 190,
                borderRadius: 46,
                background: palette.fg,
                color: palette.accent,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `rotate(${interpolate(enter, [0, 1], [-10, -3])}deg)`,
              }}
            >
              <Glyph name={scene.icon} size={100} color={palette.accent} />
            </div>
            <div style={{ fontSize: 70, lineHeight: 1, letterSpacing: '-0.05em', fontWeight: 850, textTransform: 'uppercase' }}>{scene.text}</div>
            {scene.subtext ? <div style={{ fontSize: 32, color: palette.muted }}>{scene.subtext}</div> : null}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: palette.muted, fontSize: 14, letterSpacing: '0.14em' }}>
        <span>{scene.kind.toUpperCase()}</span>
        <span>REMOTION</span>
      </div>
    </AbsoluteFill>
  );
};

export const MotionBroll: React.FC<{ spec: MotionBrollSpec }> = ({ spec }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const palette = PALETTE[spec.theme] ?? PALETTE.lime;
  const scenes = spec.scenes.length ? spec.scenes : [{ kind: 'title' as const, text: spec.title, subtext: '', icon: 'sparkles' as const }];
  const per = Math.max(1, Math.floor(durationInFrames / scenes.length));
  const progress = Math.min(1, frame / Math.max(1, durationInFrames - 1));

  return (
    <AbsoluteFill style={{ backgroundColor: palette.bg }}>
      {scenes.map((scene, index) => {
        const from = index * per;
        const sceneDuration = index === scenes.length - 1 ? durationInFrames - from : per;
        return (
          <Sequence key={index} from={from} durationInFrames={Math.max(1, sceneDuration)}>
            <SceneFrame scene={scene} frame={frame - from} fps={fps} palette={PALETTE[scene.theme ?? spec.theme] ?? palette} index={index} />
          </Sequence>
        );
      })}
      <div style={{ position: 'absolute', left: '7%', right: '7%', bottom: '3.2%', height: 4, background: palette.line }}>
        <div style={{ height: '100%', width: `${progress * 100}%`, background: palette.accent }} />
      </div>
    </AbsoluteFill>
  );
};
