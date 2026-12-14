import { last10Digits } from "@/lib/sms";

/**
 * Who a ticket belongs to. The same person always gives the same key, so a
 * second text from them joins their open ticket instead of opening another:
 * their HighLevel contact id, else the phone's last 10 digits, else the email.
 */
export function ticketPersonKey(m: { contactId?: string | null; phone?: string | null; email?: string | null }): string | null {
  if (m.contactId) return m.contactId;
  const digits = m.phone ? last10Digits(m.phone) : "";
  if (digits.length === 10) return digits;
  if (m.email) return m.email.trim().toLowerCase();
  return null;
}
