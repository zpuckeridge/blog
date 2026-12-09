import LinkWithIcon from "@/components/link-with-icon";
import { readArticleHost } from "@/lib/read-articles";
import type { ReadArticle } from "@/lib/read-articles";

const detailChipClassName =
  "min-w-20 whitespace-nowrap bg-neutral-100 px-3 py-1 dark:bg-neutral-900";

const ArticleDetails = ({ article }: { article: ReadArticle }) => (
  <>
    <div className={detailChipClassName}>
      <p className="text-sm text-muted-foreground">Author</p>
      <p className="text-sm">{article.author}</p>
    </div>
    <div className={detailChipClassName}>
      <p className="text-sm text-muted-foreground">Link</p>
      <LinkWithIcon href={article.url} variant="offsite">
        {readArticleHost(article.url)}
      </LinkWithIcon>
    </div>
  </>
);

export default ArticleDetails;
