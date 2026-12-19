import { partnerPreviewImage, PREVIEW_SIZE } from "@/lib/partner-preview-image";

export const alt = "Book a time";
export const size = PREVIEW_SIZE;
export const contentType = "image/png";

export default async function Image() {
  return partnerPreviewImage(undefined, "Your schedule, your team, your storm map");
}
