import type { ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import { sanitizeHref } from "@/lib/client/sanitize";

/**
 * Markdown SEGURO: HTML bruto é descartado (`skipHtml`, sem `rehype-raw`), só uma
 * lista fechada de elementos é permitida, imagens não são renderizadas (o CSP
 * também bloqueia imagens externas) e links só aceitam http/https.
 */

const ALLOWED_ELEMENTS = [
  "p",
  "br",
  "strong",
  "em",
  "del",
  "code",
  "pre",
  "ul",
  "ol",
  "li",
  "blockquote",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "a",
];

/** `urlTransform` restritivo: qualquer URL que não seja http/https é removida. */
export function markdownUrlTransform(url: string): string | null {
  return sanitizeHref(url);
}

function SafeLink({ href, children }: ComponentProps<"a">) {
  const safe = sanitizeHref(href);
  if (!safe) return <span>{children}</span>;
  return (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="font-medium underline underline-offset-2 hover:opacity-80"
    >
      {children}
    </a>
  );
}

const heading = "mt-4 mb-2 font-semibold first:mt-0";

const components: Components = {
  a: SafeLink,
  p: (props) => <p className="my-2 first:mt-0 last:mb-0" {...strip(props)} />,
  ul: (props) => <ul className="my-2 list-disc space-y-1 pl-6" {...strip(props)} />,
  ol: (props) => <ol className="my-2 list-decimal space-y-1 pl-6" {...strip(props)} />,
  li: (props) => <li {...strip(props)} />,
  blockquote: (props) => (
    <blockquote
      className="my-2 border-l-2 border-border pl-4 text-muted"
      {...strip(props)}
    />
  ),
  pre: (props) => (
    <pre
      className="my-2 overflow-x-auto rounded-lg bg-surface p-3 text-sm"
      {...strip(props)}
    />
  ),
  code: (props) => (
    <code className="rounded bg-surface px-1 py-0.5 text-[0.9em]" {...strip(props)} />
  ),
  hr: () => <hr className="my-4 border-border" />,
  h1: (props) => <h3 className={`${heading} text-lg`} {...strip(props)} />,
  h2: (props) => <h3 className={`${heading} text-lg`} {...strip(props)} />,
  h3: (props) => <h4 className={`${heading} text-base`} {...strip(props)} />,
  h4: (props) => <h4 className={`${heading} text-base`} {...strip(props)} />,
  h5: (props) => <h5 className={`${heading} text-sm`} {...strip(props)} />,
  h6: (props) => <h6 className={`${heading} text-sm`} {...strip(props)} />,
  img: () => null,
};

/** Remove o nó AST (`node`) que o react-markdown passa, para não ir ao DOM. */
function strip<T extends { node?: unknown }>(props: T): Omit<T, "node"> {
  const rest = { ...props };
  delete rest.node;
  return rest;
}

export function Markdown({ children }: { children: string }) {
  return (
    <div className="break-words">
      <ReactMarkdown
        skipHtml
        allowedElements={ALLOWED_ELEMENTS}
        unwrapDisallowed
        urlTransform={markdownUrlTransform}
        components={components}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
