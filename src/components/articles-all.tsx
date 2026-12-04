import { useCallback, useState } from "react";

import ArticleDetails from "@/components/article-details";
import ExpandableListItem from "@/components/expandable-list-item";
import {
  expandableListGridClassName,
  expandableListItemsClassName,
  expandableListMetaClassName,
  expandableListSectionHeaderMainClassName,
  expandableListYearGroupsClassName,
  expandableListYearHeaderClassName,
  expandableListYearPageClassName,
} from "@/lib/expandable-list";
import { formatDdMm } from "@/lib/format-in-brisbane";
import { groupItemsByBrisbaneYear } from "@/lib/group-by-brisbane-year";
import { articlesNewestFirst } from "@/lib/read-articles";
import type { ReadArticle } from "@/lib/read-articles";

const ArticlesAll = ({ articles }: { articles: readonly ReadArticle[] }) => {
  const sortedArticles = articlesNewestFirst(articles);
  const articlesByYear = groupItemsByBrisbaneYear(
    sortedArticles,
    (article) => article.readOn
  );
  const years = Object.keys(articlesByYear)
    .map(Number)
    .toSorted((a, b) => b - a);
  const [expandedArticle, setExpandedArticle] = useState<string | null>(null);

  const handleToggle = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const id = e.currentTarget.dataset.id ?? "";
    setExpandedArticle((prev) => (prev === id ? null : id));
  }, []);

  return (
    <div className={expandableListYearPageClassName}>
      <h1 className="font-redaction text-black text-xl dark:text-white">
        Articles
      </h1>
      <div className={expandableListYearGroupsClassName}>
        {years.map((year) => (
          <div className={expandableListGridClassName} key={year}>
            <div className={expandableListYearHeaderClassName}>
              <div className={expandableListSectionHeaderMainClassName}>
                <p className="shrink-0 text-muted-foreground text-sm">
                  {articlesByYear[year].length}
                </p>
                <hr className="min-w-0 flex-1 border-dotted border-border" />
              </div>
              <p
                className={`${expandableListMetaClassName} text-muted-foreground text-sm`}
              >
                {year}
              </p>
            </div>
            <div className={expandableListItemsClassName}>
              {articlesByYear[year].map((article) => {
                const isExpanded = expandedArticle === article.url;
                return (
                  <ExpandableListItem
                    contentClassName="flex flex-row flex-wrap gap-1"
                    date={formatDdMm(article.readOn)}
                    expandedDetailsClassName="max-h-40 opacity-100"
                    id={article.url}
                    isExpanded={isExpanded}
                    key={article.url}
                    onToggle={handleToggle}
                    title={article.title}
                  >
                    <ArticleDetails article={article} />
                  </ExpandableListItem>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default ArticlesAll;
