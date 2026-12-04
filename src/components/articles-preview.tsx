import { useCallback, useState } from "react";

import ArticleDetails from "@/components/article-details";
import {
  expandableListDetailsClassName,
  expandableListGridClassName,
  expandableListItemClassName,
  expandableListItemExpandedClassName,
  expandableListItemsClassName,
  expandableListMetaClassName,
  expandableListSectionHeaderClassName,
  expandableListSectionHeaderMainClassName,
  expandableListSectionLinkClassName,
  expandableListTitleClassName,
  expandableListTriggerClassName,
} from "@/lib/expandable-list";
import { formatDdMmYy } from "@/lib/format-in-brisbane";
import { articlesNewestFirst } from "@/lib/read-articles";
import type { ReadArticle } from "@/lib/read-articles";

const PREVIEW_LIMIT = 7;
const CLIP_AFTER = 4;

const ArticlesPreview = ({
  articles,
}: {
  articles: readonly ReadArticle[];
}) => {
  const sortedArticles = articlesNewestFirst(articles);
  const previewArticles = sortedArticles.slice(0, PREVIEW_LIMIT);
  const clipped = sortedArticles.length > CLIP_AFTER;
  const [expandedArticle, setExpandedArticle] = useState<string | null>(null);
  const clipPreview = clipped && expandedArticle === null;

  const handleToggle = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const id = e.currentTarget.dataset.id ?? "";
    setExpandedArticle((prev) => (prev === id ? null : id));
  }, []);

  return (
    <div className="space-y-2">
      <div className={expandableListGridClassName}>
        <div className={expandableListSectionHeaderClassName}>
          <div className={expandableListSectionHeaderMainClassName}>
            <p className="shrink-0 text-muted-foreground text-sm">Articles</p>
            <hr className="min-w-0 flex-1 border-dotted border-border" />
          </div>
          <a
            className={expandableListSectionLinkClassName}
            href="/about/articles"
          >
            See all {sortedArticles.length}
          </a>
        </div>
        <div
          className={`${expandableListItemsClassName} relative ${clipPreview ? "h-36 overflow-hidden" : ""}`}
        >
          {previewArticles.map((article) => {
            const isExpanded = expandedArticle === article.url;
            return (
              <div
                className={`${expandableListItemClassName} ${isExpanded ? expandableListItemExpandedClassName : ""}`}
                key={article.url}
              >
                <button
                  aria-expanded={isExpanded}
                  aria-label={`${article.title} - Click to ${isExpanded ? "hide" : "show"} details`}
                  className={expandableListTriggerClassName}
                  data-id={article.url}
                  onClick={handleToggle}
                  type="button"
                >
                  <p className={expandableListTitleClassName}>
                    {article.title}
                  </p>
                  <p
                    className={`${expandableListMetaClassName} text-muted-foreground`}
                  >
                    {formatDdMmYy(article.readOn)}
                  </p>
                </button>
                <div
                  className={`${expandableListDetailsClassName} overflow-hidden transition-all duration-200 ease-in-out ${
                    isExpanded ? "max-h-40 opacity-100" : "max-h-0 opacity-0"
                  }`}
                >
                  <div className="flex flex-row flex-wrap gap-1">
                    <ArticleDetails article={article} />
                  </div>
                </div>
              </div>
            );
          })}
          {clipPreview ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 h-20 bg-gradient-to-t from-white dark:from-background" />
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default ArticlesPreview;
