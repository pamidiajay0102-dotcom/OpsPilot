/** Builds the per-page <head> tags (title, description and share-card tags). */
export function pageHead(title: string, description: string) {
  const fullTitle = `${title} - OpsPilot`;
  return {
    meta: [
      { title: fullTitle },
      { name: "description", content: description },
      { property: "og:title", content: fullTitle },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  };
}
