import {
  aspectDimensions,
  captionClips,
  type CaptionStyle,
  type Project,
  type TextClip,
} from '../shared/project';

const assColor = (hex: string): string => {
  const clean = hex.replace('#', '').trim();
  const value = clean.length === 3 ? clean.split('').map((char) => char + char).join('') : clean.padEnd(6, '0').slice(0, 6);
  const r = value.slice(0, 2);
  const g = value.slice(2, 4);
  const b = value.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
};

const assTime = (seconds: number): string => {
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.floor((clamped - Math.floor(clamped)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};

const srtTime = (seconds: number): string => {
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.floor((clamped - Math.floor(clamped)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};

const escapeAss = (text: string): string =>
  text.replace(/\\/g, '\\\\').replace(/\{/g, '｛').replace(/\}/g, '｝').replace(/\r?\n/g, '\\N');

const escapeSrt = (text: string): string => text.replace(/\r?\n/g, ' ').trim();

export function wrapCaption(text: string, maxChars: number, maxLines = 2): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const head = lines.slice(0, maxLines - 1);
  const tail = lines.slice(maxLines - 1).join(' ');
  return [...head, tail.length > maxChars ? `${tail.slice(0, Math.max(4, maxChars - 1))}…` : tail];
}

const highlightWord = (line: string, word: string, baseColor: string, activeColor: string): string => {
  if (!word) return line;
  const escaped = escapeAss(line);
  const label = escapeAss(word);
  const index = escaped.toLowerCase().indexOf(label.toLowerCase());
  if (index === -1) return escaped;
  return (
    escaped.slice(0, index) +
    `{\\c${activeColor}}${escaped.slice(index, index + label.length)}{\\c${baseColor}}` +
    escaped.slice(index + label.length)
  );
};

function scaledStyle(project: Project, width: number, height: number): {
  fontSize: number;
  outline: number;
  marginV: number;
  marginH: number;
  font: string;
} {
  const style: CaptionStyle = project.captionStyle;
  const scale = height / Math.max(1, project.height);
  const font = style.fontFamily === 'Instrument Sans' ? 'Arial' : style.fontFamily;
  return {
    fontSize: Math.max(12, Math.round(style.fontSize * scale)),
    outline: Math.max(0, Number((style.outlineWidth * scale).toFixed(2))),
    marginV: Math.round(style.marginV * scale),
    marginH: Math.round(60 * scale),
    font,
  };
}

function captionEvents(project: Project): { clip: TextClip; text: string; activeWord: string }[] {
  const fps = project.fps;
  const style = project.captionStyle;
  const events: { clip: TextClip; text: string; activeWord: string }[] = [];
  for (const clip of captionClips(project)) {
    const text = style.uppercase ? clip.text.toUpperCase() : clip.text;
    if (clip.words.length === 0) {
      events.push({ clip, text, activeWord: '' });
      continue;
    }
    const boundaries = new Set<number>([clip.startFrame, clip.startFrame + clip.durationInFrames]);
    for (const word of clip.words) {
      boundaries.add(Math.max(clip.startFrame, Math.max(0, word.startFrame)));
      boundaries.add(Math.min(clip.startFrame + clip.durationInFrames, word.endFrame));
    }
    const times = [...boundaries].sort((a, b) => a - b);
    for (let index = 0; index < times.length - 1; index += 1) {
      const from = times[index];
      const to = times[index + 1];
      if (to - from < 1) continue;
      const active = clip.words.find((word) => from >= word.startFrame && from < word.endFrame);
      events.push({
        clip: { ...clip, startFrame: from, durationInFrames: to - from },
        text,
        activeWord: active?.text ?? '',
      });
    }
    void fps;
  }
  return events;
}

export function buildAss(project: Project, width: number, height: number): string {
  const style = project.captionStyle;
  const { fontSize, outline, marginV, marginH, font } = scaledStyle(project, width, height);
  const alignment = style.position === 'bottom' ? 2 : style.position === 'center' ? 5 : 8;
  const baseColor = assColor(style.color);
  const activeColor = assColor(style.activeColor);
  const fps = project.fps;
  const events = captionEvents(project).filter((event) => event.clip.durationInFrames > 0);

  const header = `[Script Info]
; Rangkai Studio — kinetic captions
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${font},${fontSize},${baseColor},${activeColor},${assColor(style.outlineColor)},&H80000000,-1,0,0,0,100,100,0,0,${style.backdrop ? 3 : 1},${outline},1,${alignment},${marginH},${marginH},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const lines = events.map((event) => {
    const lines = wrapCaption((event.text || '').trim(), style.maxChars, 2).map((line) =>
      highlightWord(line, event.activeWord, baseColor, activeColor),
    );
    const start = assTime(event.clip.startFrame / fps);
    const end = assTime((event.clip.startFrame + event.clip.durationInFrames) / fps);
    return `Dialogue: 0,${start},${end},Default,,0,0,0,,${lines.join('\\N')}`;
  });

  return `${header}\n${lines.join('\n')}\n`;
}

export function buildSrt(project: Project): string {
  const fps = project.fps;
  return captionClips(project)
    .map((clip, index) => {
      const text = escapeSrt(project.captionStyle.uppercase ? clip.text.toUpperCase() : clip.text);
      return `${index + 1}\n${srtTime(clip.startFrame / fps)} --> ${srtTime((clip.startFrame + clip.durationInFrames) / fps)}\n${text}\n`;
    })
    .join('\n');
}

export function exportDimensions(project: Project, targetHeight?: number): { width: number; height: number } {
  return aspectDimensions(project.aspectRatio, targetHeight || project.settings.targetHeight || 1080);
}
