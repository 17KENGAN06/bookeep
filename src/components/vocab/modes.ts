import {
  BrainCircuit,
  CheckCheck,
  Ear,
  GalleryHorizontalEnd,
  Grid2x2Check,
  Puzzle,
  Repeat,
  SpellCheck,
  TextCursorInput,
  ThumbsUp,
  type LucideIcon,
} from 'lucide-react';
import type { StudyMode } from '@/types/vocab';

export type ModeInfo = {
  mode: StudyMode;
  icon: LucideIcon;
  /** Fewest cards the game makes sense with. */
  minCards: number;
  /** Shows the "which side is the question" switch. */
  directional: boolean;
};

export const MODES: ModeInfo[] = [
  { mode: 'review', icon: Repeat, minCards: 1, directional: true },
  { mode: 'flashcards', icon: GalleryHorizontalEnd, minCards: 1, directional: true },
  { mode: 'learn', icon: BrainCircuit, minCards: 2, directional: true },
  { mode: 'test', icon: CheckCheck, minCards: 4, directional: true },
  { mode: 'write', icon: SpellCheck, minCards: 1, directional: true },
  { mode: 'match', icon: Grid2x2Check, minCards: 3, directional: false },
  { mode: 'gap', icon: TextCursorInput, minCards: 1, directional: false },
  { mode: 'listen', icon: Ear, minCards: 1, directional: false },
  { mode: 'scramble', icon: Puzzle, minCards: 1, directional: false },
  { mode: 'truefalse', icon: ThumbsUp, minCards: 4, directional: false },
];

export function modeInfo(mode: string | undefined) {
  return MODES.find((item) => item.mode === mode) ?? null;
}
