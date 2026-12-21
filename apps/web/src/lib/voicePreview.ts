const TEMPLATES: Record<string, string> = {
  Analytical: "The most useful ideas in {niche} won't be the ones that impress you. They'll be the ones that quietly change what people expect by default.",
  Witty: "Everyone in {niche} wants the shortcut. Fewer people want the unglamorous habit that actually makes the shortcut work.",
  Direct: "Most of what passes for wisdom in {niche} is borrowed. The useful part starts when you ask what it costs and who pays it.",
  Warm: "You don't need to know everything about {niche} to say something worth reading. You need one honest observation and the nerve to be specific.",
  Inspiring: "The point of getting better at {niche} isn't to have all the answers. It's to make room for better questions.",
  Provocative: "Hot take: most 'best practices' in {niche} are yesterday's compromises that nobody bothered to revisit.",
  Deadpan: "Every field has its sacred cows. {niche} just prefers to call them 'industry standards'.",
  Optimistic: "The interesting part of {niche} isn't how much has changed. It's how much better the thinking gets once the old assumptions stop being automatic.",
};

export function buildVoicePreview(tone: string, nicheLabel: string): string {
  const template = TEMPLATES[tone] ?? TEMPLATES.Analytical;
  const field = (nicheLabel || "your field").trim().toLowerCase();
  return template.replaceAll("{niche}", field);
}
