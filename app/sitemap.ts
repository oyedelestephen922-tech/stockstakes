import type { MetadataRoute } from "next";
import { site } from "@/data/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/rules", "/safety", "/airdrop"].map((path) => ({
    url: `${site.url}${path}`,
    changeFrequency: path ? "monthly" : "daily",
    priority: path ? 0.5 : 1,
  }));
}
