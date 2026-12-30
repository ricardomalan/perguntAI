/**
 * Lógica pura do efeito "escrevendo". O Tavily devolve a resposta inteira de uma
 * vez; no cliente a revelamos por palavras, sempre renderizando um markdown válido.
 * Sem React: veja `use-typewriter.ts` para o hook.
 */

/** Duração total da animação: proporcional ao tamanho, limitada a 2–4 s. */
export const MIN_DURATION_MS = 2000;
export const MAX_DURATION_MS = 4000;
const MS_PER_WORD = 40;
/** Intervalo entre atualizações (≈ 25 fps: suave o bastante e barato para o markdown). */
export const TICK_MS = 40;

/**
 * Divide em tokens preservando 100% do texto (espaços e quebras de linha são
 * tokens próprios). Um link markdown completo `[texto](url)` é um token só, para
 * nunca aparecer pela metade (`[texto](https://exa`).
 */
export function tokenize(text: string): string[] {
  return text.match(/\[[^\]\n]*\]\([^)\s]*\)|\s+|\S+/g) ?? [];
}

const isWord = (token: string) => !/^\s/.test(token);

export function countWords(tokens: string[]): number {
  return tokens.reduce((n, token) => n + (isWord(token) ? 1 : 0), 0);
}

/** Duração da animação para `words` palavras. */
export function durationFor(words: number): number {
  return Math.min(MAX_DURATION_MS, Math.max(MIN_DURATION_MS, words * MS_PER_WORD));
}

/** Quantas palavras já foram reveladas após `elapsedMs`. */
export function wordsRevealedAt(elapsedMs: number, totalWords: number): number {
  if (totalWords <= 0) return 0;
  const duration = durationFor(totalWords);
  if (elapsedMs >= duration) return totalWords;
  if (elapsedMs <= 0) return 0;
  return Math.min(totalWords, Math.max(1, Math.floor((elapsedMs / duration) * totalWords)));
}

/** Marcadores de bloco soltos (`-`, `1.`, `##`, `>`): sozinhos viram título/linha estranha. */
const BARE_MARKER = /^(?:[-*+]|\d+[.)]|#{1,6}|>)$/;

const countOf = (text: string, needle: string) => text.split(needle).length - 1;

/**
 * Markdown legível para os primeiros `words` palavras: corta sem deixar um
 * marcador de lista/título sozinho no fim e fecha `**` e `` ` `` abertos.
 */
export function revealPrefix(tokens: string[], words: number): string {
  if (words <= 0) return "";
  let seen = 0;
  let end = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (isWord(tokens[i]) && ++seen === words) {
      end = i + 1;
      break;
    }
    end = i + 1;
  }
  let cut = tokens.slice(0, end);
  while (cut.length > 0) {
    const last = cut[cut.length - 1];
    if (!isWord(last) || BARE_MARKER.test(last)) cut = cut.slice(0, -1);
    else break;
  }
  let text = cut.join("");
  if (countOf(text, "```") % 2 === 1) text += "\n```";
  else if (countOf(text, "`") % 2 === 1) text += "`";
  if (countOf(text, "**") % 2 === 1) text += "**";
  return text;
}

/** Texto corrido (sem sintaxe markdown) para leitores de tela. */
export function toPlainText(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
