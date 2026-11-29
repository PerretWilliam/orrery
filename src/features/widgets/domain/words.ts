/** Written as code: `in_progress`, `timed-out`, `active`, `ON_HOLD`. Linear: a separator opens each repeat. */
const CODE = /^(?:[a-z]+(?:[_-][a-z]+)*|[A-Z]+(?:_[A-Z]+)+)$/;

/** A value written as code, in words: "In progress". Anything else (a name, a sentence, "EUR", "eu-west-1") is left as it is. */
export function words(value: string): string {
  if (!CODE.test(value)) return value;
  const text = value.toLowerCase().replace(/[_-]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
