// "Vary style": rewrites text with academic transitions, expanded contractions,
// optional passive voice and synonym swaps (a style tool for the user's own writing). Ported from the old humanizer.js (class only — the rest
// of that file targeted page elements that never existed and threw on load).
import nlp from "compromise";

export interface HumanizerOptions {
  /** Chance a sentence is converted to passive voice. */
  pPassive?: number;
  /** Chance an eligible word is swapped for a synonym. */
  pSynonym?: number;
  /** Chance a sentence gets an academic transition. */
  pTransition?: number;
  /** Injectable for tests. */
  random?: () => number;
}

// Common academic transitions
const ACADEMIC_TRANSITIONS: readonly string[] = [
    "Moreover,", "Additionally,", "Furthermore,", "Hence,", 
    "Therefore,", "Consequently,", "Nonetheless,", "Nevertheless,",
    "In light of this,", "Given these points,", "Subsequently,",
    "In this regard,", "To this end,", "In this context,",
    "Correspondingly,", "Similarly,", "Equally important,"
];

// English contractions map (expanded)
const CONTRACTIONS: Readonly<Record<string, string>> = {
    "n't": " not", 
    "'re": " are", 
    "'s": " is", 
    "'ll": " will",
    "'ve": " have", 
    "'d": " would", 
    "'m": " am",
    "ain't": "am not",
    "aren't": "are not",
    "can't": "cannot",
    "couldn't": "could not",
    "didn't": "did not",
    "doesn't": "does not",
    "don't": "do not",
    "hadn't": "had not",
    "hasn't": "has not",
    "haven't": "have not",
    "he'd": "he would",
    "he'll": "he will",
    "he's": "he is",
    "I'd": "I would",
    "I'll": "I will",
    "I'm": "I am",
    "I've": "I have",
    "isn't": "is not",
    "it's": "it is",
    "let's": "let us",
    "mightn't": "might not",
    "mustn't": "must not",
    "shan't": "shall not",
    "she'd": "she would",
    "she'll": "she will",
    "she's": "she is",
    "shouldn't": "should not",
    "that's": "that is",
    "there's": "there is",
    "they'd": "they would",
    "they'll": "they will",
    "they're": "they are",
    "they've": "they have",
    "wasn't": "was not",
    "we'd": "we would",
    "we'll": "we will",
    "we're": "we are",
    "we've": "we have",
    "weren't": "were not",
    "what'll": "what will",
    "what're": "what are",
    "what's": "what is",
    "what've": "what have",
    "where's": "where is",
    "who'd": "who would",
    "who'll": "who will",
    "who're": "who are",
    "who's": "who is",
    "who've": "who have",
    "won't": "will not",
    "wouldn't": "would not",
    "you'd": "you would",
    "you'll": "you will",
    "you're": "you are",
    "you've": "you have",
    "y'all": "you all",
    "gonna": "going to",
    "gotta": "got to",
    "wanna": "want to"
};

// More comprehensive academic synonyms map
const SYNONYMS: Readonly<Record<string, readonly string[]>> = {
    // Nouns
    "thing": ["element", "component", "entity", "factor", "aspect"],
    "idea": ["concept", "notion", "perspective", "theory", "framework"],
    "problem": ["issue", "challenge", "dilemma", "obstacle", "impediment"],
    "result": ["outcome", "consequence", "implication", "finding", "determination"],
    "part": ["component", "constituent", "segment", "element", "portion"],
    "way": ["methodology", "approach", "strategy", "mechanism", "procedure"],
    "person": ["individual", "subject", "participant", "respondent", "entity"],
    "time": ["duration", "period", "interval", "timeframe", "chronology"],
    "end": ["conclusion", "termination", "cessation", "culmination", "finalization"],
    "place": ["location", "site", "venue", "position", "locale"],
    
    // Adjectives
    "good": ["favorable", "beneficial", "advantageous", "superior", "exemplary"],
    "bad": ["adverse", "unfavorable", "detrimental", "suboptimal", "deficient"],
    "big": ["substantial", "considerable", "significant", "extensive", "pronounced"],
    "small": ["minimal", "limited", "restricted", "constrained", "negligible"],
    "important": ["significant", "crucial", "essential", "fundamental", "pivotal"],
    "hard": ["challenging", "demanding", "arduous", "strenuous", "rigorous"],
    "easy": ["straightforward", "uncomplicated", "manageable", "accessible", "undemanding"],
    "high": ["elevated", "substantial", "considerable", "significant", "pronounced"],
    "low": ["minimal", "limited", "restricted", "constrained", "negligible"],
    "new": ["novel", "innovative", "recent", "contemporary", "emergent"],
    "old": ["traditional", "established", "conventional", "preceding", "antecedent"],
    "different": ["distinct", "disparate", "divergent", "heterogeneous", "contrasting"],
    "same": ["identical", "equivalent", "analogous", "corresponding", "homologous"],
    "large": ["substantial", "extensive", "considerable", "significant", "voluminous"],
    
    // Verbs
    "say": ["assert", "contend", "posit", "articulate", "postulate"],
    "think": ["consider", "contemplate", "conceptualize", "theorize", "hypothesize"],
    "see": ["observe", "examine", "investigate", "analyze", "scrutinize"],
    "know": ["comprehend", "understand", "ascertain", "discern", "recognize"],
    "get": ["obtain", "acquire", "procure", "attain", "secure"],
    "make": ["construct", "produce", "generate", "formulate", "synthesize"],
    "go": ["proceed", "advance", "progress", "continue", "ensue"],
    "come": ["approach", "advance", "progress", "emerge", "materialize"],
    "take": ["acquire", "obtain", "extract", "derive", "procure"],
    "find": ["discover", "identify", "ascertain", "determine", "establish"],
    "give": ["provide", "supply", "furnish", "contribute", "deliver"],
    "tell": ["inform", "communicate", "convey", "relate", "elucidate"],
    "work": ["function", "operate", "perform", "execute", "process"],
    "call": ["designate", "characterize", "denominate", "classify", "categorize"],
    "try": ["attempt", "endeavor", "strive", "undertake", "pursue"],
    "ask": ["inquire", "investigate", "examine", "explore", "interrogate"],
    "need": ["require", "necessitate", "entail", "warrant", "demand"],
    "feel": ["perceive", "discern", "sense", "apprehend", "experience"],
    "become": ["transform into", "develop into", "evolve into", "convert to", "transition to"],
    "leave": ["depart from", "withdraw from", "exit from", "abandon", "vacate"],
    "put": ["position", "situate", "place", "locate", "establish"],
    "mean": ["signify", "denote", "indicate", "represent", "imply"],
    "keep": ["maintain", "sustain", "preserve", "retain", "conserve"],
    "let": ["permit", "allow", "enable", "facilitate", "accommodate"],
    "begin": ["commence", "initiate", "instigate", "embark upon", "undertake"],
    "seem": ["appear", "manifest", "present as", "be perceived as", "be regarded as"],
    "help": ["assist", "facilitate", "support", "aid", "contribute to"],
    "show": ["demonstrate", "illustrate", "elucidate", "depict", "explicate"],
    "hear": ["perceive", "discern", "apprehend", "detect", "distinguish"],
    "play": ["engage in", "participate in", "perform", "execute", "conduct"],
    "run": ["operate", "function", "proceed", "progress", "execute"],
    "move": ["transfer", "relocate", "reposition", "transpose", "displace"],
    "like": ["prefer", "favor", "be partial to", "have a preference for", "be inclined toward"],
    "live": ["reside", "dwell", "inhabit", "occupy", "populate"],
    "believe": ["consider", "maintain", "hold that", "be of the opinion", "contend"],
    "bring": ["introduce", "present", "submit", "advance", "propose"],
    "happen": ["occur", "transpire", "take place", "come about", "materialize"],
    "use": ["utilize", "employ", "apply", "implement", "exercise"],
    "look": ["examine", "inspect", "scrutinize", "investigate", "analyze"]
};

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const matchCase = (template: string, word: string) =>
  template[0] && template[0] === template[0].toUpperCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word;

export class AcademicTextHumanizer {
  private readonly pPassive: number;
  private readonly pSynonym: number;
  private readonly pTransition: number;
  private readonly random: () => number;

  constructor({ pPassive = 0.2, pSynonym = 0.3, pTransition = 0.3, random = Math.random }: HumanizerOptions = {}) {
    this.pPassive = pPassive;
    this.pSynonym = pSynonym;
    this.pTransition = pTransition;
    this.random = random;
  }

  humanizeText(text: string, { passive = false, synonyms = false } = {}): string {
    try {
      const sentences = nlp(text).sentences().json() as Array<{ text: string }>;
      return sentences
        .map(({ text: sentence }) => {
          let s = this.expandContractions(sentence);
          if (this.random() < this.pTransition) s = this.addTransition(s);
          if (passive && this.random() < this.pPassive) s = this.toPassive(s);
          if (synonyms) s = this.replaceSynonyms(s);
          return s;
        })
        .join(" ");
    } catch (err) {
      console.error("Humanizer failed; returning original text:", err);
      return text;
    }
  }

  expandContractions(sentence: string): string {
    let result = sentence;
    // Whole-word contractions, longest first so "won't" wins over "n't".
    const whole = Object.keys(CONTRACTIONS).filter((c) => !c.startsWith("'")).sort((a, b) => b.length - a.length);
    for (const c of whole) {
      result = result.replace(new RegExp(`\\b${escapeRegExp(c)}\\b`, "gi"), (m) => {
        const expansion = CONTRACTIONS[m.toLowerCase()];
        return expansion ? matchCase(m, expansion) : m;
      });
    }
    // Suffix contractions: "'re", "'ll", …
    for (const [c, expansion] of Object.entries(CONTRACTIONS)) {
      if (!c.startsWith("'")) continue;
      result = result.replace(new RegExp(`(\\w+)${escapeRegExp(c)}\\b`, "gi"), (_m, base: string) => base + expansion);
    }
    return result;
  }

  addTransition(sentence: string): string {
    const lower = sentence.toLowerCase();
    if (ACADEMIC_TRANSITIONS.some((t) => lower.startsWith(t.toLowerCase()))) return sentence;
    const transition = ACADEMIC_TRANSITIONS[Math.floor(this.random() * ACADEMIC_TRANSITIONS.length)];
    return `${transition} ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`;
  }

  toPassive(sentence: string): string {
    try {
      const clauses = nlp(sentence).clauses().json() as Array<{ text: string }>;
      for (const { text } of clauses) {
        const clause = nlp(text);
        const subject = clause.match("#Noun").before("#Verb").first();
        const verb = clause.verbs().first();
        const object = clause.match("#Noun").after("#Verb").first();
        if (!subject.found || !verb.found || !object.found) continue;
        // Re-parse the single verb so it's typed as Verbs (first() returns a plain View).
        const participle = nlp(verb.text()).verbs().toPastParticiple().text();
        const active = `${subject.text()} ${verb.text()} ${object.text()}`;
        if (participle && sentence.includes(active)) {
          return sentence.replace(active, `${object.text()} is ${participle} by ${subject.text()}`);
        }
      }
    } catch {
      // leave the sentence as-is
    }
    return sentence;
  }

  replaceSynonyms(sentence: string): string {
    let result = sentence;
    // compromise v14 needs parentheses around alternatives; without them nothing matched.
    const terms = nlp(sentence).match("(#Noun|#Adjective|#Verb)").not("#Pronoun").terms().out("array") as string[];
    for (const term of terms) {
      // Strip attached punctuation ("problem." → "problem"); otherwise sentence-final words never match.
      const word = term.toLowerCase().replace(/[^a-z\s-]/g, "").trim();
      if (word.length < 4 || /\s/.test(word) || this.random() > this.pSynonym) continue;
      const options = SYNONYMS[word];
      if (!options) continue;
      const synonym = options[Math.floor(this.random() * options.length)];
      if (!synonym) continue;
      result =result.replace(new RegExp(`\\b${escapeRegExp(word)}\\b`, "i"), (m) => matchCase(m, synonym));
    }
    return result;
  }
}
