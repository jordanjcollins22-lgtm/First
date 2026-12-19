import { partnerIcon } from "@/lib/partner-preview-image";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default async function Icon() {
  return partnerIcon(512);
}
