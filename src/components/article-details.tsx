import { readArticleHost } from "@/lib/read-articles";
import type { ReadArticle } from "@/lib/read-articles";
import { resolveSafeHref } from "@/lib/safe-href";

const detailChipClassName =
  "min-w-20 whitespace-nowrap bg-neutral-100 px-3 py-1 dark:bg-neutral-900";

const ArticleDetails = ({ article }: { article: ReadArticle }) => {
  const safeHref = resolveSafeHref(article.url);
  const linkLabel = readArticleHost(article.url);

  return (
    <>
      <div className={detailChipClassName}>
        <p className="text-sm text-muted-foreground">Author</p>
        <p className="text-sm">{article.author}</p>
      </div>
      <div className={detailChipClassName}>
        <p className="text-sm text-muted-foreground">Link</p>
        {safeHref ? (
          <a
            className="text-sm text-black hover:text-muted-foreground dark:text-white dark:hover:text-muted-foreground"
            href={safeHref.href}
            rel={safeHref.isExternal ? "noopener noreferrer" : undefined}
            target={safeHref.isExternal ? "_blank" : undefined}
          >
            {linkLabel}
            {safeHref.isExternal ? (
              <span className="sr-only"> (opens in a new tab)</span>
            ) : null}
          </a>
        ) : (
          <p className="text-sm">{linkLabel}</p>
        )}
      </div>
    </>
  );
};

export default ArticleDetails;
