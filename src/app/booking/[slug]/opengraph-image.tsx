import { partnerPreviewImage, PREVIEW_SIZE } from "@/lib/partner-preview-image";

export const alt = "Book a time";
export const size = PREVIEW_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return partnerPreviewImage(slug);
}
