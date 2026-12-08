export type AkinatorRegion = "cn" | "en" | "jp";
export type AkinatorAction = "start" | "answer" | "back" | "continue" | "end";
export type AkinatorView = {
  region: AkinatorRegion;
  turn: number;
  step: number;
  progress: number;
  finished?: boolean;
  question: string;
  answers: string[];
  guess: { name: string; description: string; image: string | null } | null;
};
export type AkinatorReply = { game?: AkinatorView; error?: string; code?: string; ended?: boolean };
