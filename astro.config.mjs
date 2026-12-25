import mdx      from "@astrojs/mdx";
import tailwind from "@astrojs/tailwind";
import sitemap  from "@astrojs/sitemap";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://geraldpameole.vercel.app",
  integrations: [mdx(), tailwind(), sitemap({
    // Pas de pages de redirection dans le sitemap (anciennes adresses /articles/*, /books/*)
    filter: (page) => !/\/(articles|books)\//.test(new URL(page).pathname),
  })],
  server: {
    host: true,
    port: 3000,
  },
});
