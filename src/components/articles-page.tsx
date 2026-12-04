import AboutCollectionPage from "@/components/about-collection-page";
import ArticlesAll from "@/components/articles-all";
import type { ReadArticle } from "@/lib/read-articles";

const ArticlesPage = ({ articles }: { articles: readonly ReadArticle[] }) => (
  <AboutCollectionPage>
    <ArticlesAll articles={articles} />
  </AboutCollectionPage>
);

export default ArticlesPage;
