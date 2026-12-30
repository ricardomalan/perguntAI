/**
 * Respostas prontas sobre o próprio perguntAI (sem gastar pergunta nem chamar a API).
 *
 * Detecção CONSERVADORA por padrões, em pt e en: a mensagem inteira, depois de
 * normalizada, precisa ser basicamente só a frase (saudação, "quem é você", "como
 * funciona"...). Qualquer outro assunto junto ("oi, qual a capital da França?",
 * "como funciona a fotossíntese?") NÃO casa e segue para a busca na web.
 */

export type CannedIntent = "greeting" | "creator" | "about" | "capabilities" | "thanks";

/** Frases longas demais nunca são respostas prontas (evita regex em texto grande). */
const MAX_NORMALIZED_LENGTH = 60;
const MAX_WORDS = 8;

export function normalizeForIntent(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const YOU = "(?:voce|vc|tu)";

const PATTERNS: Record<CannedIntent, RegExp[]> = {
  greeting: [
    /^(?:oi+e?|ola+|opa|eai|e ai|hey+|hi+|hello+|bom dia|boa tarde|boa noite|good (?:morning|afternoon|evening)|hey there|hi there)(?: (?:tudo bem|tudo bom|pessoal|galera|perguntai|pergunta ai|there|everyone|all))?$/,
  ],
  creator: [
    new RegExp(`^quem (?:criou|fez|desenvolveu) ${YOU}$`),
    /^quem te (?:criou|fez|desenvolveu)$/,
    /^quem (?:criou|fez|desenvolveu) (?:o )?(?:perguntai|pergunta ai)$/,
    /^quem e (?:o )?(?:seu|teu) (?:criador|desenvolvedor)$/,
    /^quem e o (?:criador|desenvolvedor) (?:do|de) (?:perguntai|pergunta ai)$/,
    /^who (?:created|made|built|developed) (?:you|perguntai)$/,
    /^who is (?:your|the) (?:creator|developer|maker)(?: of perguntai)?$/,
  ],
  about: [
    new RegExp(`^(?:quem e ${YOU}|quem ${YOU} e|o que e ${YOU}|o que ${YOU} e)$`),
    /^(?:quem|o que) e (?:o |a )?(?:perguntai|pergunta ai)$/,
    /^(?:o que e|que app e) (?:isso|isto|esse app|este app|esse site|este site)$/,
    /^(?:who are you|what are you|who is perguntai|what is perguntai|what is this(?: app| site)?|whats this(?: app| site)?|whats perguntai)$/,
  ],
  capabilities: [
    new RegExp(
      `^o que ${YOU} (?:pode|consegue|sabe|faz|responde)(?: (?:responder|fazer|dizer|saber))?$`,
    ),
    /^o que (?:eu )?posso (?:perguntar|pedir)(?: (?:a|para) (?:voce|vc|tu))?$/,
    new RegExp(`^como ${YOU} (?:funciona|trabalha)$`),
    /^como (?:isso |isto |esse app |este app |esse site |este site |o perguntai |perguntai |o pergunta ai |pergunta ai )?funciona$/,
    /^como (?:eu )?(?:se )?(?:usar|usa|uso|utilizar|utiliza)(?: (?:isso|isto|o perguntai|perguntai|aqui|esse app|este app|esse site|este site))?$/,
    /^(?:ajuda|ajudar|me ajuda|me ajude|preciso de ajuda|socorro|help|help me|i need help|need help)$/,
    /^what (?:can|could) you (?:answer|do|help (?:me )?with)$/,
    /^what do you (?:do|know)$/,
    /^what can i (?:ask|ask you)$/,
    /^how (?:do you|does (?:this|it|perguntai)) work$/,
    /^how (?:to|do i|can i) use(?: this| it| perguntai)?$/,
  ],
  thanks: [
    /^(?:(?:muito|mto) )?(?:obrigado|obrigada|obrigadao|obg|brigado|brigada|valeu|vlw|thanks|thank you|thx|ty)(?: (?:muito|mto|mesmo|a todos|perguntai|pelas respostas|pela ajuda|a lot|so much|very much))?$/,
    /^(?:thanks|thank you) (?:a lot|so much|very much|perguntai)$/,
  ],
};


export function detectCannedIntent(text: string): CannedIntent | null {
  const normalized = normalizeForIntent(text);
  if (!normalized || normalized.length > MAX_NORMALIZED_LENGTH) return null;
  if (normalized.split(" ").length > MAX_WORDS) return null;
  for (const intent of Object.keys(PATTERNS) as CannedIntent[]) {
    if (PATTERNS[intent].some((pattern) => pattern.test(normalized))) return intent;
  }
  return null;
}
