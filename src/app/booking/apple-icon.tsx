import { partnerIcon } from "@/lib/partner-preview-image";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default async function AppleIcon() {
  return partnerIcon(180);
}
