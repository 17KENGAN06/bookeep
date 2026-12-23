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
  /** How hard the game feels: games are grouped by it, easiest first. */
  level: 'easy' | 'medium' | 'hard';
  /** Plays a round of at most ROUND_SIZE words when the set is bigger (the reader can choose "all"). */
  rounds: boolean;
};

export const LEVELS = ['easy', 'medium', 'hard'] as const;

export const MODES: ModeInfo[] = [
  { mode: 'review', icon: Repeat, minCards: 1, directional: true, level: 'easy', rounds: false },
  { mode: 'flashcards', icon: GalleryHorizontalEnd, minCards: 1, directional: true, level: 'easy', rounds: false },
  { mode: 'match', icon: Grid2x2Check, minCards: 3, directional: false, level: 'easy', rounds: false },
  { mode: 'truefalse', icon: ThumbsUp, minCards: 4, directional: false, level: 'easy', rounds: false },
  { mode: 'test', icon: CheckCheck, minCards: 4, directional: true, level: 'medium', rounds: false },
  { mode: 'learn', icon: BrainCircuit, minCards: 2, directional: true, level: 'medium', rounds: true },
  { mode: 'scramble', icon: Puzzle, minCards: 1, directional: false, level: 'medium', rounds: true },
  { mode: 'write', icon: SpellCheck, minCards: 1, directional: true, level: 'hard', rounds: true },
  { mode: 'gap', icon: TextCursorInput, minCards: 1, directional: false, level: 'hard', rounds: true },
  { mode: 'listen', icon: Ear, minCards: 1, directional: false, level: 'hard', rounds: true },
];

export function modeInfo(mode: string | undefined) {
  return MODES.find((item) => item.mode === mode) ?? null;
}
