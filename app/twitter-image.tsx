import OpengraphImage from "./opengraph-image";

// Same card as Open Graph, published explicitly as twitter:image so X always finds it.
export const alt = "ElyStakes — Make Your Call. Put Your Stake Behind It.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function TwitterImage() {
  return OpengraphImage();
}
