// nspell ships no TypeScript declarations of its own. We use a tiny
// subset — the factory + `correct` / `suggest` instance methods — so
// the ambient module here just declares that surface.
declare module "nspell" {
  interface Nspell {
    correct(word: string): boolean;
    suggest(word: string): string[];
  }
  interface NspellDictionary {
    aff: string | Buffer;
    dic: string | Buffer;
  }
  function nspell(dictionary: NspellDictionary): Nspell;
  export default nspell;
}
