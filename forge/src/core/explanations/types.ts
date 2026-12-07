export interface Explanation {
  title: string;
  /** Paragraphs; the first is the one-sentence answer. */
  body: string[];
  tip?: string;
}
