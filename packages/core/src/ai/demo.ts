import type { SettingsData } from "../options";
import { DEFAULT_POST_LENGTH, postLengthRange, resolveNicheLabel } from "../options";
import { checkDuplicate, getTweetLength } from "../text";

export interface GeneratedPost {
  text: string;
  topic: string;
  angle: string;
}

type BankEntry = { text: string; topic: string; angle: string };

const BANK: Record<string, BankEntry[]> = {
  ai: [
    { text: "The best AI products won't feel like chat. They'll feel like a colleague who already did the boring part.", topic: "AI products", angle: "Product experience" },
    { text: "Prompting is a skill. Taste is a moat. Anyone can ask a model for ten ideas; knowing which one deserves to ship is the job.", topic: "AI craft", angle: "Taste as advantage" },
    { text: "Every company says it's \"AI-first\" until you ask what decision the model actually makes without a human approving it.", topic: "AI adoption", angle: "Reality check" },
    { text: "Small models on your own hardware are quietly becoming the pragmatic choice. Not every task needs a frontier brain and a data center.", topic: "AI infrastructure", angle: "Small models" },
    { text: "The real automation win isn't doing the same work faster. It's deleting the work that only existed because software couldn't talk to itself.", topic: "Automation", angle: "Workflow redesign" },
    { text: "A model that is 90% right is still a tool. A workflow that catches the other 10% is a product.", topic: "Reliability", angle: "Product thinking" },
    { text: "We keep asking whether AI can think. The more useful question: what would you trust it to decide while you sleep?", topic: "AI trust", angle: "Reframing the debate" },
    { text: "Your competitor isn't the other company using AI. It's the team that redesigned the process instead of bolting a chatbot onto the old one.", topic: "AI strategy", angle: "Process over tooling" },
    { text: "Agents won't replace software. They'll make the seams between tools disappear — and the seams were most of the cost.", topic: "AI agents", angle: "Hidden costs" },
    { text: "The hardest part of building with LLMs isn't the demo. It's making the tenth run as boring and reliable as the first.", topic: "LLM engineering", angle: "Production reality" },
  ],
  technology: [
    { text: "The best software is slightly boring. It shows up, does the job, and doesn't make you read a changelog to trust it again.", topic: "Software craft", angle: "Boring is a feature" },
    { text: "We stopped memorizing phone numbers and started trusting our phones. The next decade is that shift for decisions, not just facts.", topic: "Computing", angle: "The next interface" },
    { text: "Local-first isn't nostalgia. It's a product promise: your work opens on a plane, survives an outage, and belongs to you.", topic: "Local-first", angle: "Product principles" },
    { text: "Every abstraction leaks eventually. Pick the ones whose leaks you're willing to fix at 2 a.m.", topic: "Engineering", angle: "Choosing your trade-offs" },
    { text: "A fast app is a feature. A predictable app is a relationship. Ship predictable first.", topic: "Product quality", angle: "Trust and speed" },
    { text: "The internet got worse when every page started asking us to 'accept all'. Consent isn't a growth funnel.", topic: "Privacy", angle: "Design critique" },
    { text: "Your stack is not your strategy. Customers can't tell what database you use; they can tell when the button takes four seconds.", topic: "Technology strategy", angle: "User perspective" },
    { text: "The most underrated security tool is deleting the feature that didn't need your users' data in the first place.", topic: "Security", angle: "Privacy by subtraction" },
    { text: "Hardware gets the headlines, but distribution gets the decade. The winning device is the one people already carry.", topic: "Consumer tech", angle: "Distribution wins" },
    { text: "Good defaults are a form of respect. Most people don't want settings; they want the thing to work.", topic: "Product design", angle: "Defaults as respect" },
  ],
  business: [
    { text: "Strategy is mostly a list of things you've decided not to do, written down before the next shiny opportunity arrives.", topic: "Strategy", angle: "Focus" },
    { text: "Revenue hides a lot of bad habits. Margin exposes them. That's why healthy companies get nervous when growth slows.", topic: "Unit economics", angle: "What margin reveals" },
    { text: "A small team with a clear customer beats a big team with a clear org chart.", topic: "Organizations", angle: "Clarity over headcount" },
    { text: "If your differentiation is 'better', you need to explain better for whom, on what dimension, and compared to what.", topic: "Positioning", angle: "Specificity" },
    { text: "Meetings expand to fill the time of whoever is least sure why they're there.", topic: "Management", angle: "Meeting math" },
    { text: "The best pricing conversations happen before you build the feature, not after you've spent a quarter on it.", topic: "Pricing", angle: "Decide early" },
    { text: "Culture isn't the values on the wall. It's who gets promoted when deadlines get tight.", topic: "Culture", angle: "Incentives in practice" },
    { text: "Distribution is a product decision. A channel that doesn't fit your margins will eventually own your roadmap.", topic: "Distribution", angle: "Channel economics" },
    { text: "Don't ask customers what they want. Ask what they did last Tuesday when the problem showed up.", topic: "Customer research", angle: "Behavior over opinion" },
    { text: "Moats are boring on purpose: switching costs, trust, and a thousand small improvements nobody can copy in a sprint.", topic: "Competitive advantage", angle: "Compounding moats" },
  ],
  entrepreneurship: [
    { text: "Your first ten customers aren't a market. They're a research lab with a budget.", topic: "Early customers", angle: "Learning over scale" },
    { text: "Shipping early doesn't mean lowering standards. It means choosing which standard matters this week.", topic: "Shipping", angle: "Prioritizing quality" },
    { text: "The founder's job changes every six months. The hard part is noticing which job you're still doing out of habit.", topic: "Founder mode", angle: "Role evolution" },
    { text: "A startup isn't a smaller big company. It's a search for a business model that can survive contact with reality.", topic: "Startups", angle: "Definition" },
    { text: "If nobody is asking for your product yet, don't hire a marketer. Go find the people who already have the problem.", topic: "Go-to-market", angle: "Problem-first" },
    { text: "Bootstrapping teaches a useful kind of honesty: every feature has to pay for itself eventually.", topic: "Bootstrapping", angle: "Constraints as clarity" },
    { text: "Investors fund stories, but customers fund businesses. You need both, and you need to know which room you're in.", topic: "Fundraising", angle: "Two audiences" },
    { text: "The best time to talk to a churned customer is the week they leave. The story is still fresh and the excuses aren't ready.", topic: "Retention", angle: "Churn interviews" },
    { text: "Speed matters, but direction matters more. Running fast in the wrong direction is just an expensive way to get lost.", topic: "Execution", angle: "Direction over speed" },
    { text: "Your competition is rarely another startup. Usually it's a spreadsheet, an intern, or doing nothing.", topic: "Competition", angle: "Real alternatives" },
  ],
  finance: [
    { text: "Compounding is boring right up until the day it's the only thing that mattered.", topic: "Compounding", angle: "Patience" },
    { text: "A portfolio you can explain in three sentences is easier to hold through a scary headline.", topic: "Investing", angle: "Simplicity" },
    { text: "Volatility isn't risk. Paying too much for a mediocre business is risk. So is selling a great one because of a bad week.", topic: "Risk", angle: "Redefining risk" },
    { text: "Budgeting isn't about restriction. It's about deciding in advance what you want your money to say yes to.", topic: "Personal finance", angle: "Intentional spending" },
    { text: "The market isn't a casino, but it's happy to pay you like a gambler if you trade like one.", topic: "Markets", angle: "Behavior" },
    { text: "Emergency funds feel like wasted returns until the first unexpected invoice arrives.", topic: "Financial planning", angle: "Optionality" },
    { text: "Everyone wants the return. Few people want the ten years of doing nothing that usually produces it.", topic: "Long-term investing", angle: "Behavior gap" },
    { text: "Rates set the gravity for every asset. Ignore them and you'll misread why your favorite investment is falling.", topic: "Macro", angle: "Interest rates" },
    { text: "The best financial plan is the one you'll still follow when you're busy, scared, or bored.", topic: "Planning", angle: "Behavioral design" },
    { text: "Diversification isn't a lack of conviction. It's humility with an allocation schedule.", topic: "Portfolio design", angle: "Humility" },
  ],
  politics: [
    { text: "Most policy debates are really about who bears the cost of uncertainty. Say that part out loud and the argument gets clearer.", topic: "Policy", angle: "Follow the risk" },
    { text: "Good institutions aren't the ones that never make mistakes. They're the ones that can admit one before it becomes a crisis.", topic: "Institutions", angle: "Accountability" },
    { text: "If a policy needs everyone to act perfectly to work, it isn't designed for humans.", topic: "Policy design", angle: "Real-world incentives" },
    { text: "The opposite of polarization isn't agreement. It's being able to describe your opponent's best argument without flinching.", topic: "Public debate", angle: "Steelmanning" },
    { text: "Pay attention to what a government measures. Budgets and dashboards are value statements with footnotes.", topic: "Governance", angle: "What gets measured" },
    { text: "Federalism is an experiment in letting fifty answers compete. The trick is knowing when a local answer has national consequences.", topic: "Federalism", angle: "Scale and experimentation" },
    { text: "Regulation is a lagging indicator of technology. The interesting question is whether it lags by design or by neglect.", topic: "Tech policy", angle: "Regulatory lag" },
    { text: "Trust in institutions is built in small, boring transactions: a permit processed, a promise kept, a complaint answered.", topic: "Trust", angle: "Small transactions" },
    { text: "When politics becomes entertainment, policy becomes a performance. The audience cheers; the plumbing rusts.", topic: "Political culture", angle: "Attention economy" },
    { text: "A healthy democracy needs more than elections. It needs citizens who can change their minds in public.", topic: "Democracy", angle: "Civic culture" },
  ],
  health: [
    { text: "Sleep isn't the reward for finishing your to-do list. It's the thing that makes tomorrow's list possible.", topic: "Sleep", angle: "Reframing rest" },
    { text: "The best exercise plan is the one that survives a busy week, a bad mood, and a hotel without a gym.", topic: "Movement", angle: "Sustainability" },
    { text: "Health advice ages badly when it promises certainty. The durable habits are usually the modest ones.", topic: "Health literacy", angle: "Modesty" },
    { text: "Walking after meals is unglamorous, free, and remarkably good at doing what a lot of supplements promise.", topic: "Metabolic health", angle: "Basics win" },
    { text: "Muscle is a long-term savings account. Start depositing before you need to withdraw.", topic: "Strength", angle: "Longevity" },
    { text: "Not every feeling is an emergency. Sometimes the nervous system just wants water, daylight, and twenty minutes without a screen.", topic: "Mental health", angle: "Regulation" },
    { text: "A diet you need willpower to follow is a diet designed for someone with a different life.", topic: "Nutrition", angle: "Design your environment" },
    { text: "Prevention is boring to study and wonderful to experience. The return shows up as the crisis that never happens.", topic: "Preventive care", angle: "Invisible returns" },
    { text: "Your baseline matters more than your biohack. Fix the fundamentals before optimizing the margins.", topic: "Longevity", angle: "Fundamentals first" },
    { text: "Rest isn't laziness with better branding. It's how the body files what you learned.", topic: "Recovery", angle: "Rest as work" },
  ],
  marketing: [
    { text: "Positioning is what people say about you when you're not in the room. Most teams never write that sentence down.", topic: "Positioning", angle: "Own the sentence" },
    { text: "Attention is rented. Trust is owned. Build campaigns that leave something behind.", topic: "Brand", angle: "Rented vs owned" },
    { text: "The best content isn't 'valuable'. It's useful to one specific person at one specific moment.", topic: "Content", angle: "Specificity" },
    { text: "If your landing page needs a glossary, your positioning needs a rewrite.", topic: "Messaging", angle: "Clarity test" },
    { text: "Distribution isn't something you do after the product is ready. It's a product feature with a feedback loop.", topic: "Distribution", angle: "Build it in" },
    { text: "Nobody shares a brochure. People share a feeling, a useful shortcut, or a hotter take on something they already suspected.", topic: "Social media", angle: "Why people share" },
    { text: "Chasing every channel is how you become forgettable on all of them. Pick two and show up for a year.", topic: "Channel strategy", angle: "Consistency" },
    { text: "A clear 'no' in your messaging is worth more than a hundred adjectives. It tells the right people you're for them.", topic: "Brand strategy", angle: "Audience selection" },
    { text: "Brand is the gap between what you promise and what the tenth interaction feels like.", topic: "Brand experience", angle: "Promise vs reality" },
    { text: "Your best-performing post is data, not a formula. Ask why it worked, then throw the template away.", topic: "Growth", angle: "Avoid templates" },
  ],
  productivity: [
    { text: "A to-do list is a wish list until it has a time and a place.", topic: "Planning", angle: "Make it concrete" },
    { text: "Deep work isn't a personality type. It's a calendar defense system.", topic: "Focus", angle: "Systems over willpower" },
    { text: "Most busyness is unprocessed ambiguity. Decide what 'done' looks like and the task shrinks.", topic: "Clarity", angle: "Define done" },
    { text: "Your attention is the real operating system. Every app is asking for kernel privileges.", topic: "Attention", angle: "Digital boundaries" },
    { text: "If a system needs a perfect week to work, it's not a system. It's a mood.", topic: "Habits", angle: "Resilient systems" },
    { text: "The two-minute rule works because starting is usually the expensive part.", topic: "Procrastination", angle: "Lower the activation energy" },
    { text: "Protect the first hour of your day from other people's priorities. They'll survive; your best work might not.", topic: "Time management", angle: "Morning boundaries" },
    { text: "A weekly review isn't admin. It's how you notice you've been climbing the wrong ladder efficiently.", topic: "Review", angle: "Course correction" },
    { text: "Boredom is a feature. It's the empty space where original thoughts sneak in.", topic: "Creativity", angle: "Protect empty space" },
    { text: "You don't need more time. You need fewer open loops that your brain keeps refreshing in the background.", topic: "Mental bandwidth", angle: "Close loops" },
  ],
  science: [
    { text: "Science advances one careful measurement at a time, interrupted by occasional shouting matches at conferences.", topic: "Research", angle: "How science really works" },
    { text: "A result that survives three attempts to disprove it is more valuable than ten that only survive a press release.", topic: "Evidence", angle: "Replication" },
    { text: "The most dangerous phrase in research isn't 'we don't know'. It's 'that's obvious'.", topic: "Scientific thinking", angle: "Question assumptions" },
    { text: "Better instruments don't just answer old questions. They make new questions visible.", topic: "Discovery", angle: "Tools shape questions" },
    { text: "Replication isn't a clean-up crew. It's how a finding earns the right to be called knowledge.", topic: "Replication", angle: "Knowledge earned" },
    { text: "Nature doesn't care about your p-value. It cares whether the effect shows up when someone else looks.", topic: "Statistics", angle: "Beyond significance" },
    { text: "Most breakthroughs look small in the notebook and enormous ten years later.", topic: "Innovation", angle: "Slow compounding" },
    { text: "The public doesn't need every study. It needs honest calibration: here's what we know, how sure we are, and what would change our minds.", topic: "Science communication", angle: "Calibration" },
    { text: "Interdisciplinary work is hard because every field has its own definition of 'obvious'. That's also why it pays off.", topic: "Collaboration", angle: "Friction as value" },
    { text: "Curiosity is a research method. The trick is aiming it before funding runs out.", topic: "Curiosity", angle: "Directed wonder" },
  ],
  culture: [
    { text: "Taste is just attention with a memory. Look longer and you'll start to see what others miss.", topic: "Taste", angle: "Attention" },
    { text: "Every era thinks its entertainment is disposable and its classics are permanent. The archive quietly disagrees.", topic: "Culture", angle: "The archive" },
    { text: "Design isn't decoration. It's the argument a product makes before anyone reads a word.", topic: "Design", angle: "Silent argument" },
    { text: "The internet didn't kill the monoculture. It turned it into a thousand tiny scenes, each convinced it's the main one.", topic: "Internet culture", angle: "Micro-scenes" },
    { text: "Good criticism doesn't tell you what to think. It gives you better words for what you already felt.", topic: "Criticism", angle: "Language for feeling" },
    { text: "We used to go to places to do things. Now we go to places to photograph proof that we did them.", topic: "Social life", angle: "Experience vs proof" },
    { text: "A city's character lives in its third places: the library, the corner cafe, the barber who knows your name.", topic: "Urban life", angle: "Third places" },
    { text: "Remakes aren't a failure of imagination. They're a negotiation over what we're still willing to pay attention to.", topic: "Film", angle: "Remakes as conversation" },
    { text: "The best art leaves a little work for the audience. Perfect explanations don't linger.", topic: "Art", angle: "Room for interpretation" },
    { text: "Trends are a conversation. By the time you've joined in, the interesting part may already be the counter-trend.", topic: "Trends", angle: "Counter-trend" },
  ],
  custom: [
    { text: "The most interesting shifts in {niche} rarely announce themselves. They show up as small changes in what people expect by default.", topic: "{niche}", angle: "Weak signals" },
    { text: "In {niche}, the conventional wisdom is usually right about the past and late to the future.", topic: "{niche}", angle: "Conventional wisdom" },
    { text: "If you want to understand where {niche} is heading, watch what practitioners stop apologizing for.", topic: "{niche}", angle: "Practitioner signals" },
    { text: "The best ideas in {niche} often start as an annoyance: something everyone works around until someone refuses to.", topic: "{niche}", angle: "Annoyance as opportunity" },
    { text: "A useful question for anyone following {niche}: what would have to be true for today's 'best practice' to become a liability?", topic: "{niche}", angle: "Stress-testing assumptions" },
    { text: "In {niche}, the gap between what gets discussed and what actually works is where the real advantage lives.", topic: "{niche}", angle: "Talk vs practice" },
    { text: "The people shaping {niche} aren't always the loudest. Often they're the ones quietly testing what everyone else assumes.", topic: "{niche}", angle: "Quiet operators" },
    { text: "One underrated skill in {niche}: explaining a complex trade-off without pretending it's simple.", topic: "{niche}", angle: "Honest complexity" },
    { text: "Progress in {niche} usually looks like a thousand unglamorous improvements, not one dramatic breakthrough.", topic: "{niche}", angle: "Compounding progress" },
    { text: "The more you learn about {niche}, the more you notice that the best answers start with a better question.", topic: "{niche}", angle: "Better questions" },
  ],
};

interface ToneVoice {
  openers: string[];
  closers: string[];
  emojis: string[];
}

const TONE_VOICES: Record<string, ToneVoice> = {
  Analytical: {
    openers: ["The pattern is hard to miss:", "Here's the mechanism:", "The evidence points one way:"],
    closers: ["Name the trade-off.", "Watch the second-order effect.", "Everything else is noise."],
    emojis: ["🧠", "📊"],
  },
  Witty: {
    openers: ["Plot twist:", "Funny how that works:", "A shocking development, surely:"],
    closers: ["An expensive way to learn a cheap lesson.", "And yet here we all are.", "Bold strategy, truly."],
    emojis: ["😄", "🙃"],
  },
  Direct: {
    openers: ["Straight to the point:", "No filler:", "The short version:"],
    closers: ["Pick one and ship it.", "That's the whole job.", "Do the work."],
    emojis: ["🎯", "⚡"],
  },
  Warm: {
    openers: ["A gentle reminder:", "Worth sitting with:", "For anyone who needs this today:"],
    closers: ["Take the smaller step first.", "That's a place to start, not a verdict.", "You probably already know this — trust it."],
    emojis: ["🌱", "🤝"],
  },
  Inspiring: {
    openers: ["Here's what's easy to miss:", "The upside is real:", "Worth remembering:"],
    closers: ["Small, steady steps compound.", "The room is bigger than it looks.", "Consistency turns ordinary work into an advantage."],
    emojis: ["✨", "🚀"],
  },
  Provocative: {
    openers: ["Unpopular opinion:", "Hot take:", "Time to say the quiet part:"],
    closers: ["Most people will nod and change nothing.", "The comfortable answer is usually wrong.", "Challenge the default."],
    emojis: ["🔥", "👀"],
  },
  Deadpan: {
    openers: ["Shocking, I know:", "Wild concept:", "Much to everyone's surprise:"],
    closers: ["Revolutionary, I know.", "File that under 'obvious in hindsight.'", "A mystery for the ages."],
    emojis: ["🫠", "😐"],
  },
  Optimistic: {
    openers: ["The good news:", "Here's what's getting better:", "An optimistic read:"],
    closers: ["The ceiling is higher than the map suggests.", "The next version will be better.", "Progress is quieter than the headlines."],
    emojis: ["🌤️", "📈"],
  },
};

interface PersonalityVoice {
  lines: string[];
  emojis: string[];
}

const PERSONALITY_VOICES: Record<string, PersonalityVoice> = {
  Builder: {
    lines: [
      "Builders notice this the moment they try to ship.",
      "What are you shipping this week?",
      "Simple to say, stubborn to build.",
    ],
    emojis: ["🛠️", "🚀"],
  },
  Educator: {
    lines: [
      "The clearest explanation names the trade-off.",
      "If you can explain it, you can fix it.",
      "Make the next step obvious.",
    ],
    emojis: ["📚", "💡"],
  },
  Operator: {
    lines: [
      "In practice, the process tells the truth.",
      "Operators watch the constraint, not the slide.",
      "What works beats what sounds impressive.",
    ],
    emojis: ["⚙️", "📋"],
  },
  Analyst: {
    lines: [
      "Follow the incentives and behaviour gets predictable.",
      "Watch the second-order effects.",
      "Patterns beat reacting to every data point.",
    ],
    emojis: ["📊", "🔍"],
  },
  Storyteller: {
    lines: [
      "Picture the team that ignores this until launch week.",
      "Every version starts with a deadline and a shortcut.",
      "A small choice quietly becomes the whole outcome.",
    ],
    emojis: ["📖", "🎬"],
  },
  Futurist: {
    lines: [
      "The weak signal is already here.",
      "Project this a year forward and the gap is obvious.",
      "The future arrives as something easy to dismiss.",
    ],
    emojis: ["🔮", "🛰️"],
  },
  Skeptic: {
    lines: [
      "Ask what would have to be true for this to hold.",
      "Doubt is cheap; testing the assumption isn't.",
      "Check the claim before repeating the slogan.",
    ],
    emojis: ["🤔", "🔎"],
  },
  Insider: {
    lines: [
      "The unwritten rule: the people closest to the work already know.",
      "Insiders see the gap between story and reality.",
      "The quietest person in the room often has the clearest read.",
    ],
    emojis: ["🤫", "🔑"],
  },
};

const STYLE_LINES: Record<string, string[]> = {
  "Insight-led": ["The insight is in the mechanism, not the slogan.", "Look past the surface and the real pattern appears."],
  "Short & punchy": ["Short version: attention follows clarity.", "Keep it sharp. Keep it useful."],
  "Story-driven": ["It starts with a small decision nobody thinks will matter.", "Every team has a moment where the simple path stops being simple."],
  Contrarian: ["The popular answer is reassuring, which is exactly why it deserves a second look.", "The consensus is comfortable; that doesn't make it right."],
  Practical: ["Pick the smallest useful test and run it this week.", "Write down the constraint, then remove one piece of friction."],
  Conversational: ["Think about the last time this happened to you.", "You've seen this before, even if you haven't named it yet."],
  "Data-informed": ["Watch the trend line, not the loudest data point.", "Mechanisms explain the result better than anecdotes do."],
  Aphoristic: ["Clarity scales better than cleverness.", "Constraints sharpen what matters."],
};

const INTENSITY_LINES: Record<number, string> = {
  1: "No drama needed — just a steady look at what's in front of you.",
  2: "A measured read, but the direction is clear.",
  3: "Worth taking seriously.",
  4: "The stakes are higher than the polite version suggests.",
  5: "At some point, comfortable silence becomes the risk.",
};

const BRIDGE_LINES = [
  "The practical version: name the constraint, then remove one piece of friction.",
  "That sounds abstract until it shows up in your calendar.",
  "The teams that get this right make it look boring.",
  "It's a small shift in framing with a very different weekly outcome.",
  "The details are unglamorous, and that's exactly why they work.",
  "It's easier to spot in hindsight than to act on in the moment.",
];

type DemoProfile = Pick<
  SettingsData,
  | "niche"
  | "customNiche"
  | "keywords"
  | "audience"
  | "tone"
  | "style"
  | "personality"
  | "intensity"
  | "language"
  | "emojiLevel"
  | "hashtagLevel"
  | "customInstructions"
  | "postLength"
>;

function shiftList<T>(list: T[], shift: number): T[] {
  if (list.length === 0) return [];
  const start = ((shift % list.length) + list.length) % list.length;
  return [...list.slice(start), ...list.slice(0, start)];
}

function splitSentences(text: string): string[] {
  return (text.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? [text]).map((sentence) => sentence.trim()).filter(Boolean);
}

function lowerFirstWord(text: string): string {
  const match = text.match(/^(\S+)([\s\S]*)$/);
  if (!match) return text;
  const [, first, rest] = match;
  if (first.length > 1 && first === first.toUpperCase()) return text;
  if (first === "I" || first === "I'm" || first === "I've" || first === "I'll" || first === "I'd") return text;
  return `${first.charAt(0).toLowerCase()}${first.slice(1)}${rest}`;
}

function clipToLength(text: string, maxLength: number): string {
  if (getTweetLength(text) <= maxLength) return text;
  const sentences = splitSentences(text);
  let kept = "";
  for (const sentence of sentences) {
    const next = kept ? `${kept} ${sentence}` : sentence;
    if (getTweetLength(next) <= maxLength) kept = next;
    else break;
  }
  if (kept) return kept;
  const words = (sentences[0] ?? text).split(/\s+/);
  while (words.length > 1 && getTweetLength(`${words.join(" ")}.`) > maxLength) words.pop();
  const clipped = words.join(" ").replace(/[,;:—–-]+$/, "").replace(/[.!?]+$/, "").trim();
  return getTweetLength(`${clipped}.`) <= maxLength ? `${clipped}.` : clipped.slice(0, Math.max(1, maxLength));
}

function toHashtag(raw: string): string {
  const cleaned = raw
    .replace(/&/g, " and ")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim();
  if (!cleaned) return "";
  const body = cleaned
    .split(/\s+/)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join("");
  return body.length > 1 ? `#${body.slice(0, 28)}` : "";
}

function desiredEmojis(profile: Pick<DemoProfile, "emojiLevel" | "tone" | "personality">): string[] {
  const count = profile.emojiLevel === "expressive" ? 2 : profile.emojiLevel === "sparing" ? 1 : 0;
  if (count === 0) return [];
  const tone = TONE_VOICES[profile.tone] ?? TONE_VOICES.Analytical;
  const personality = PERSONALITY_VOICES[profile.personality] ?? PERSONALITY_VOICES.Builder;
  const interleaved = [tone.emojis[0], personality.emojis[0], tone.emojis[1], personality.emojis[1]].filter(Boolean);
  return [...new Set(interleaved)].slice(0, count);
}

function desiredHashtags(
  profile: Pick<DemoProfile, "hashtagLevel" | "keywords" | "niche" | "customNiche">,
  entry: BankEntry,
): string[] {
  const count = profile.hashtagLevel === "expressive" ? 2 : profile.hashtagLevel === "sparing" ? 1 : 0;
  if (count === 0) return [];
  const labels = [...profile.keywords, entry.topic, resolveNicheLabel(profile), entry.angle];
  const tags: string[] = [];
  for (const label of labels) {
    const tag = toHashtag(label);
    if (tag && !tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    if (tags.length === count) break;
  }
  return tags.slice(0, count);
}

function composeDemoPost(profile: DemoProfile, entry: BankEntry, variant: number): GeneratedPost {
  const range = postLengthRange(profile.postLength ?? DEFAULT_POST_LENGTH);
  const emojis = desiredEmojis(profile);
  const hashtags = desiredHashtags(profile, entry);
  const extras: string[] = [];
  if (emojis.length) extras.push(emojis.join(" "));
  if (hashtags.length) extras.push(hashtags.join(" "));
  const suffix = extras.length ? ` ${extras.join(" ")}` : "";
  const suffixLength = getTweetLength(suffix);
  const maxBody = Math.max(1, range.max - suffixLength);
  const minBody = Math.max(1, range.min - suffixLength);
  const targetBody = Math.max(1, range.target - suffixLength);

  const tone = TONE_VOICES[profile.tone] ?? TONE_VOICES.Analytical;
  const personality = PERSONALITY_VOICES[profile.personality] ?? PERSONALITY_VOICES.Builder;
  const styleLines = STYLE_LINES[profile.style] ?? STYLE_LINES["Insight-led"];
  const opener = shiftList(tone.openers, variant)[0];
  const base = entry.text.trim();

  let body: string;
  const prefix = `${opener} `;
  if (getTweetLength(`${prefix}${lowerFirstWord(base)}`) <= maxBody) {
    body = `${prefix}${lowerFirstWord(base)}`;
  } else {
    const clipped = clipToLength(base, Math.max(1, maxBody - getTweetLength(prefix)));
    body = clipped ? `${prefix}${lowerFirstWord(clipped)}` : clipToLength(base, maxBody);
    if (getTweetLength(body) > maxBody) body = clipToLength(body, maxBody);
  }

  const closers = shiftList(tone.closers, variant);
  const personalityLines = shiftList(personality.lines, variant);
  const styles = shiftList(styleLines, variant);
  const bridges = shiftList(BRIDGE_LINES, variant + 1);
  const extensionCandidates: string[] = [];
  for (let index = 0; index < Math.max(closers.length, personalityLines.length, styles.length, bridges.length); index += 1) {
    if (personalityLines[index]) extensionCandidates.push(personalityLines[index]);
    if (closers[index]) extensionCandidates.push(closers[index]);
    if (styles[index]) extensionCandidates.push(styles[index]);
    if (bridges[index]) extensionCandidates.push(bridges[index]);
  }
  const intensityLine = INTENSITY_LINES[Math.min(5, Math.max(1, Math.round(profile.intensity)))] ?? INTENSITY_LINES[3];
  for (const part of extensionCandidates) {
    if (getTweetLength(body) >= targetBody) break;
    const next = `${body} ${part}`;
    if (getTweetLength(next) <= maxBody) body = next;
  }
  if (getTweetLength(body) < minBody) {
    const next = `${body} ${intensityLine}`;
    if (getTweetLength(next) <= maxBody) body = next;
  }
  if (getTweetLength(body) < minBody) {
    for (const part of extensionCandidates) {
      const next = `${body} ${part}`;
      if (getTweetLength(next) <= maxBody) {
        body = next;
        if (getTweetLength(body) >= minBody) break;
      }
    }
  }

  return { text: `${body}${suffix}`, topic: entry.topic, angle: entry.angle };
}

function seededRandom(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function fill(template: string, nicheLabel: string, keyword: string): string {
  return template
    .replaceAll("{niche}", nicheLabel.toLowerCase())
    .replaceAll("{keyword}", keyword);
}

export function getDemoBank(profile: Pick<SettingsData, "niche" | "customNiche" | "keywords">): BankEntry[] {
  const bank = BANK[profile.niche] ?? BANK.custom;
  const label = resolveNicheLabel(profile);
  const keyword = profile.keywords[0]?.trim() || label;
  return bank.map((entry) => ({
    text: fill(entry.text, label, keyword),
    topic: fill(entry.topic, label, keyword),
    angle: fill(entry.angle, label, keyword),
  }));
}

export function pickDemoCandidates(
  profile: DemoProfile,
  avoidTexts: string[],
  count = 3,
  seed = Date.now(),
): GeneratedPost[] {
  const bank = getDemoBank(profile);
  const random = seededRandom(seed);
  const shuffled = [...bank];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const existing = avoidTexts.map((content, index) => ({ id: String(index), content }));
  const eligible: GeneratedPost[] = [];
  for (const entry of shuffled) {
    const variant = entry.text.split("").reduce((total, char) => (total * 31 + char.charCodeAt(0)) % 9973, 7) + entry.topic.length;
    const candidate = composeDemoPost(profile, entry, variant);
    const check = checkDuplicate(candidate.text, [...existing, ...eligible.map((post) => ({ content: post.text }))]);
    if (!check.duplicate) eligible.push(candidate);
  }
  const range = postLengthRange(profile.postLength ?? DEFAULT_POST_LENGTH);
  const inRange = (text: string) => {
    const length = getTweetLength(text);
    return length >= range.min && length <= range.max;
  };
  return [...eligible.filter((post) => inRange(post.text)), ...eligible.filter((post) => !inRange(post.text))]
    .slice(0, count);
}

export const DEMO_SEED_POSTS: BankEntry[] = [
  { text: BANK.ai[0].text, topic: "AI products", angle: "Product experience" },
  { text: BANK.ai[1].text, topic: "AI craft", angle: "Taste as advantage" },
  { text: BANK.ai[4].text, topic: "Automation", angle: "Workflow redesign" },
  { text: BANK.ai[5].text, topic: "Reliability", angle: "Product thinking" },
  { text: BANK.ai[6].text, topic: "AI trust", angle: "Reframing the debate" },
  { text: BANK.ai[8].text, topic: "AI agents", angle: "Hidden costs" },
];
