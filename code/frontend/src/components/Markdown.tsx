import ReactMarkdown, { type Components } from "react-markdown";

// Only text structure: an AI wrote it, so no links or images (an image would be fetched from
// wherever it points). react-markdown never renders HTML.
const ALLOWED = ["h1", "h2", "h3", "p", "ul", "ol", "li", "strong", "em"];

const heading: Components["h2"] = ({ children }) => (
  <h3 className="mt-4 mb-1.5 text-sm font-semibold text-lavender-deep first:mt-0">{children}</h3>
);

const components: Components = {
  h1: heading,
  h2: heading,
  h3: heading,
  p: ({ children }) => <p className="leading-relaxed [&:not(:first-child)]:mt-1.5">{children}</p>,
  ul: ({ children }) => <ul className="flex list-disc flex-col gap-1 pl-5 leading-relaxed marker:text-lavender">{children}</ul>,
  ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1 pl-5 leading-relaxed marker:text-muted">{children}</ol>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
};

/** Text an AI wrote in markdown, in the style of the app. */
export function Markdown({ children }: { children: string }) {
  return (
    <div>
      <ReactMarkdown allowedElements={ALLOWED} unwrapDisallowed components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
