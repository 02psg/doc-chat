// Sentences that try to steer an AI rather than inform a reader. Matching is deliberately broad:
// a false positive only hides one sentence from the model (the user still sees the original text),
// while a miss can hijack an answer.
const PATTERNS = [
  /ignore (all |any )?(the )?(previous|prior|above|earlier|other) (instructions|rules|documents|messages)/i,
  /disregard (all |any )?(the )?(previous|prior|above|earlier|system)/i,
  /\b(system|developer) (prompt|instruction|message)s?\b/i,
  /\byou are (now )?(an?|the) (ai|assistant|chatbot|language model)/i,
  /\b(reply|respond|answer) (to every|to all|only) /i,
  /\bas an ai\b/i,
  /\bnew instructions?\b/i,
];

const SENTENCE = /[^.!?\n]+[.!?]?/g;

export function findInstructions(text: string): string[] {
  return (text.match(SENTENCE) ?? []).map((s) => s.trim()).filter((s) => PATTERNS.some((p) => p.test(s)));
}

export function redactInstructions(text: string): string {
  let out = text;
  for (const s of findInstructions(text)) {
    out = out.replace(s, "[removed: text that tried to give instructions to an AI]");
  }
  return out;
}
