/**
 * First read of a client's reply, by rule, before any AI. The rules decide the
 * cases that must never be left to a model (STOP, an answer to "reply 1, 2 or
 * 3"), and give the AI a starting guess for the rest. Pure.
 */

import type { ReplyKind } from "./messages";

const has = (t: string, re: RegExp) => re.test(t);

export function sortReply(raw: string, opts: { afterCloseOut?: boolean } = {}): ReplyKind {
  const t = raw.trim().toLowerCase().replace(/[’']/g, "'");
  if (!t) return "other";

  // Hard opt-out: always by rule, never a model's call.
  if (has(t, /^(stop|stopall|unsubscribe|cancel|end|quit|optout|opt out)[.! ]*$/) || has(t, /\b(don't|do not|stop) (text|texting|message|messaging|contact|call)(ing)? me\b|\bremove me\b|\btake me off\b|\blose my number\b|\bleave me alone\b/)) return "opt_out";

  // An answer to the 1/2/3 close-out.
  if (opts.afterCloseOut) {
    const n = t.match(/^\s*([123])\b/);
    if (n) return n[1] === "1" ? "yes" : n[1] === "2" ? "later" : "soft_no";
  }

  if (has(t, /\b(hired|went with|going with|found|chose|picked) (someone|somebody|another|a different|other)\b|\balready (had it|got it|have someone|did it)\b|\b(took|taken) care of\b/)) return "hired_other";
  if (has(t, /\b(other|more|few|couple|another) (quotes?|estimates?|bids?)\b|\bshopping around\b|\bcomparing\b/)) return "other_quotes";
  if (has(t, /\b(husband|wife|spouse|partner|hubby|talk to (my|the)|run it by)\b/)) return "spouse";
  if (has(t, /\b(too (expensive|much money|pricey|high)|out of (our|my) budget|can't afford|cheaper|lower (price|number)|over budget|price is (high|steep))\b/)) return "price";
  if (has(t, /\b(more than (we|i) need|too much work|just (the|a) (part|small)|smaller)\b/)) return "too_much";
  if (has(t, /\b(think about it|thinking about it|let me think|need to think|mull it over|get back to you)\b/)) return "think";
  if (has(t, /\b(maybe (later|next|in the)|not right now|not now|in the (spring|future|fall)|next (year|season|month|spring)|after the holidays|check back)\b/)) return "later";
  if (!/\bbut\b/.test(t) && has(t, /^(no|nope)\b[,.!]|\b(we'?re|i'?m) (good|all set)\b|\bwe'?re set\b/)) return "soft_no";
  if (has(t, /^(no|nope|no thanks?|no thank you|we'?ll pass|pass|not interested)[.! ]*$|\bnot interested\b|\bno thank(s| you)\b|\bwe'?ll pass\b|\bdecided not to\b|\bgoing to hold off\b/)) return "soft_no";
  if (has(t, /^(yes|yep|yeah|sure|let'?s do it|sounds good|ok let'?s go|go ahead|book (it|me)|deal)[.! ]*$|\b(let'?s do it|go ahead and book|we accept|i accept|ready to (go|book|start)|when can you start)\b/)) return "yes";
  if (has(t, /^(ok|okay|k|thanks|thank you|thx|ty|got it|👍|❤️|liked .*|loved .*)[.! ]*$/)) return "ack";
  if (has(t, /\?/)) return "question";
  return "other";
}
