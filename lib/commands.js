import { BUILT_IN } from "./spanish-words.js";
import { tidy } from "./voice.js";

const TABS = {
  home: ["home", "home screen", "main screen"], claude: ["claude", "cloud"], tasks: ["task", "tasks", "task list", "to do list", "to-do list", "to dos", "list"],
  food: ["food", "macros", "calories", "food list", "macro tracker"],
  calendar: ["calendar", "schedule", "agenda"], email: ["email", "emails", "e-mail", "mail", "inbox"], social: ["social", "social media", "instagram", "youtube", "tiktok", "tik tok"],
  videos: ["video", "videos", "movies"], spanish: ["spanish", "spanish words", "spanish lesson", "spanish lessons"], research: ["research"],
  ideas: ["ideas", "app ideas"], money: ["money", "budget", "spending", "finances", "bank"], pc: ["pc stats", "computer stats", "pc", "stats", "system stats", "performance"], settings: ["settings", "options"], build: ["change app", "change the app", "app changes", "builder"],
};
const COLORS = { "ice blue": "rain", ice: "rain", rain: "rain", blue: "blue", cyan: "cyan", teal: "cyan", violet: "violet", purple: "violet", green: "green", amber: "amber", orange: "amber", gold: "amber" };
/** Other colors people ask for by name. The ready-made ones above also set the glass. */
const MORE_COLORS = { red: "#ff7a7a", pink: "#ff9cc4", "hot pink": "#ff7ab8", yellow: "#ffe27a", white: "#e8f1f5", silver: "#c9d6de", lime: "#c5f27a", turquoise: "#6fe8d8", mint: "#a4f5d0", indigo: "#a3a8ff", lavender: "#d3c4ff", coral: "#ff9d85", peach: "#ffc4a3" };
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const count = (n, one, many = `${one}s`) => `${n === 0 ? "no" : n} ${n === 1 ? one : many}`;
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const clock = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "");
const bare = (s) => tidy(s.normalize("NFD").replace(/[\u0300-\u036f¿¡()]/g, ""));

/** Takes "tomorrow" or "on Friday" off the end of a task. */
export function dueIn(text, now = new Date()) {
  const m = text.match(/[\s,]+(?:(?:by|on|for|due|due on|due by)\s+)?(today|tonight|tomorrow|(?:next |this )?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))[.!?]*$/i);
  if (!m) return { text: text.replace(/[.!?]+$/, "").trim(), due: null };
  const word = m[1].toLowerCase().split(" ").at(-1);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (word === "tomorrow") d.setDate(d.getDate() + 1);
  else if (DAYS.includes(word)) d.setDate(d.getDate() + (((DAYS.indexOf(word) - d.getDay() + 6) % 7) + 1));
  return { text: text.slice(0, m.index).trim(), due: dayOf(d) };
}

const OFFLOAD = /^(?:offload|copy|import|back up|save) (?:(?:the |my )?(?:footage|videos|files|photos|everything) (?:from|off) )?(?:the |my )?(?:(?:camera|memory|sd|sd memory) )?(?:card|camera|footage)$/;

/** The item whose name shares the most words with what was said. Null when nothing is close, or two are equally close. */
export function closest(said, items, name) {
  const words = new Set(bare(said).split(" ").filter((w) => w.length > 2 && !["the", "and", "for", "task"].includes(w)));
  if (!words.size) return null;
  const scored = items
    .map((item) => ({ item, score: bare(name(item)).split(/[\s_-]+/).filter((w) => words.has(w)).length / words.size }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score < 0.5 || (scored[1]?.score === scored[0].score && name(scored[1].item) !== name(scored[0].item))) return null;
  return scored[0].item;
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Things Homebase does itself, straight away and without an API key. Anything else goes to the main agent.
 * Each rule is [pattern on the tidied words, (deps, match, original text) => what to say].
 */
export class Commands {
  /** @param {{hub: any, design: any, spanish: any, accounts: any, videos: () => any[], pc: () => any, show: (tab: string, detail?: any) => void, app: (what: string, value?: any) => any, now?: () => Date}} deps */
  constructor(deps) {
    this.d = deps;
    this.now = deps.now ?? (() => new Date());
    this.pending = null; // something waiting for a yes
    this.word = null; // the Spanish word last read out
  }

  find(text) {
    // The recognizer sometimes hears "open" as "opened", hence the last step.
    const t = tidy(text).replace(/^(?:(?:please|can you|could you|would you|will you|i want you to|i need you to|go ahead and)\s+)+/, "").replace(/\s+(?:please|for me|thanks|thank you)$/, "").replace(/^opened /, "open ");
    for (const [re, run] of RULES) {
      const m = t.match(re);
      if (m && (!run.when || run.when(m, this))) return { run, m };
    }
    return null;
  }

  skill(said) {
    return this.d.skills?.().find((s) => bare(s.name) === bare(said));
  }
  /** Things typed on Home that Homebase does itself. Everything else typed there is for the main agent. */
  own(text) {
    return OFFLOAD.test(tidy(text));
  }

  async run(text) {
    const waiting = this.pending;
    this.pending = null;
    if (waiting) {
      if (/^(yes|yeah|yep|yup|sure|do it|go ahead|confirm|correct|please do|okay|ok)\b/.test(tidy(text))) return { say: await waiting() };
      if (/^(no|nope|nah|don't|do not|cancel|keep it)\b/.test(tidy(text))) return { say: "Okay, I left it alone." };
    }
    const hit = this.find(text);
    if (!hit) {
      this.d.hub.send(text, { voice: true });
      this.d.show("home");
      return { wait: true };
    }
    const r = await hit.run(this, hit.m, text.trim());
    return typeof r === "string" || Array.isArray(r) ? { say: r } : r;
  }

  /** Finds a tab from its spoken name: the names people use for it, the name it was given, or a page of their own. */
  tabOf(said) {
    const want = said.replace(/^(?:my|the|your)\s+/, "").replace(/\s+(?:tab|page|screen|panel)$/, "");
    return this.d.design.tabs().find((t) => bare(t.name) === bare(want))?.id ?? tabNames.find(([n]) => n === want)?.[1];
  }
  move(id, where, other) {
    const ids = this.d.design.tabs().map((t) => t.id).filter((x) => x !== id);
    const near = other ? ids.indexOf(this.tabOf(other)) : -1;
    if (other && near < 0) throw new Error(`I don't know a tab called ${other}.`);
    // The top is just under Home, and the bottom just above Settings.
    const position = near >= 0 ? near + (/above|before/.test(where) ? 0 : 1) : /top|first/.test(where) ? 1 : ids.length - (ids.at(-1) === "settings" ? 1 : 0);
    this.d.design.change({ tabs: [{ id, position }] });
    return `Moved ${this.d.design.tab(id).name}.`;
  }

  open() {
    return this.d.hub.tasks.filter((t) => !t.done).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  }
  pick(said) {
    const t = closest(said, this.open(), (x) => x.text);
    if (!t) throw new Error("I couldn't tell which task you mean. Try saying more of its name.");
    return t;
  }
  today() {
    const now = +this.now();
    return this.d.accounts.events().filter((e) => e.day === dayOf(this.now()) && e.end > now);
  }

  tasksAloud() {
    const open = this.open();
    if (!open.length) return "Your list is clear.";
    const today = dayOf(this.now());
    const late = open.filter((t) => t.due && t.due < today).length;
    return `You have ${count(open.length, "open task")}${late ? `, ${late} of them late` : ""}. ${open.length > 3 ? "First up: " : ""}${list(open.slice(0, 3).map((t) => t.text))}.`;
  }
  foodAloud() {
    const { eaten, total } = this.d.food.day();
    const goal = this.d.food.goals.calories;
    if (!eaten.length) return "Nothing is on today's food list yet.";
    return `So far today: ${total.calories} calories${goal ? ` of ${goal}` : ""}, ${total.protein} grams of protein, ${total.carbs} of carbs and ${total.fat} of fat.`;
  }
  eventsAloud() {
    if (!this.d.accounts.view().calendars.length) return "No calendar is linked yet. You can link one in the Calendar tab.";
    const events = this.today();
    return events.length ? `Today: ${list(events.slice(0, 4).map((e) => (e.allDay ? e.title : `${e.title} at ${clock(e.start)}`)))}.` : "Nothing left on your calendar today.";
  }
  mailAloud() {
    const boxes = this.d.accounts.view().mail;
    if (!boxes.length) return "No inbox is linked yet. You can link one in the Email tab.";
    const fresh = boxes.flatMap((m) => m.messages).filter((x) => x.unread).sort((a, b) => b.at - a.at);
    return fresh.length ? `You have ${count(fresh.length, "unread email")}. The newest is from ${fresh[0].from}, about ${fresh[0].subject}.` : "No unread email.";
  }
  jobsAloud() {
    const busy = this.d.hub.jobs.filter((j) => j.status === "running" || j.status === "queued");
    return busy.length ? `${capital(count(busy.length, "job"))} running: ${list(busy.map((j) => j.title))}.` : "Nothing is running right now.";
  }

  /** Reads a word, then its example, in Spanish. */
  sayWord(w, { slow = false, full = true } = {}) {
    this.word = w;
    this.d.show("spanish", { word: w.es });
    const speed = slow ? 0.65 : 0.9;
    return [{ lang: "es", text: w.es, speed }, ...(full ? [{ lang: "en", text: `${w.en}.` }, { lang: "es", text: w.example, speed }] : [])];
  }
  findWord(said) {
    const want = bare(said);
    const all = [...this.d.spanish.view().words, ...BUILT_IN];
    const means = (w) => bare(w.en).split(/ or |,/).map((x) => x.trim().replace(/^to /, ""));
    const strip = (s) => s.replace(/^(?:the|a|an|to|el|la|los|las) /, "");
    return all.find((w) => bare(w.es) === want || w.en.toLowerCase().split(",").map(bare).includes(want))
      ?? all.find((w) => strip(bare(w.es)) === strip(want) || w.en.split(/,/).map((x) => strip(bare(x))).includes(strip(want)) || means(w).includes(strip(want)));
  }
  nextWord() {
    const learning = this.d.spanish.view().words.filter((w) => !w.known);
    if (!learning.length) return "You know every word so far. Say new Spanish words to get more.";
    const i = learning.findIndex((w) => w.es === this.word?.es);
    return this.sayWord(learning[(i + 1) % learning.length]);
  }
}

const tabNames = Object.entries(TABS).flatMap(([id, names]) => names.map((n) => [n, id]));
const needs = (when, run) => Object.assign(run, { when });

/** The part of the original text after a phrase, so names keep their capitals. */
const after = (text, phrase) => {
  const m = text.match(new RegExp(phrase.source, "i"));
  return m ? text.slice(m.index + m[0].length).trim() : "";
};

const openTab = needs((m, c) => c.tabOf(m[1]), (c, m) => {
  const id = c.tabOf(m[1]);
  c.d.show(id);
  return id === "tasks" ? c.tasksAloud() : id === "calendar" ? c.eventsAloud() : id === "email" ? c.mailAloud() : `Here's ${c.d.design.tab(id).name}.`;
});

const RULES = [
  // Homebase itself
  [/^(?:stop listening|turn off (?:the |your )?(?:mic|microphone|voice|voice control)|go to sleep|mute yourself)$/, (c) => (c.d.app("mute"), "")],
  [/^(?:close your eyes|stop looking(?: at (?:my|the) screen)?)$/, (c) => (c.d.app("eyes", false), "I won't look any more. You can turn that back on in Settings.")],
  [/^(?:stop listening to|turn off) (?:my |the )?(?:computer|pc)(?:'s)?(?: sound| audio)?$/, (c) => (c.d.app("ears", false), "I've stopped listening to your computer.")],
  [/^(?:hide|minimi[sz]e|go away|close (?:the )?(?:panel|window|homebase)|hide (?:the )?(?:panel|window|homebase|everything)|dismiss)$/, (c) => (c.d.app("hide"), "I'll be right here.")],
  [/^(?:shrink|shrink (?:the )?ring|(?:show |open )?(?:the )?(?:small |little )?orb)$/, (c) => (c.d.app("orb"), "Okay.")],
  [/^(?:open|show|expand|bring up)(?: me)? (?:the |your )?(?:ring|menu)$/, (c) => (c.d.app("ring"), "Here it is.")],
  [/^(?:full ?screen|maximi[sz]e|fill the screen|go full ?screen|exit full ?screen|make it (?:bigger|smaller))$/, (c) => (c.d.app("fill"), "Done.")],
  [/^(?:show yourself|come back|wake up|open homebase|are you there|you there)$/, (c) => (c.d.show("home"), "Right here.")],
  [/^(?:change|set|switch|make|turn)(?: the| your)?(?: color| colour| theme| it| everything)*(?: to)? ([a-z ]+?)(?: theme| color)?$/, needs((m) => COLORS[m[1]] || MORE_COLORS[m[1]], (c, m) => {
    c.d.design.change(COLORS[m[1]] ? { theme: COLORS[m[1]] } : { accent: MORE_COLORS[m[1]] });
    return `${capital(m[1])}. Say undo to go back.`;
  })],

  // changing the app
  [/^(?:undo|undo (?:that|it|this|(?:the|my) (?:last )?change|that change)|change it back|put it back|go back to how it was)$/, (c) => (c.d.design.undo() ? "Undone." : "There is nothing to undo.")],
  [/^(?:reset|restore) (?:the |my )?(?:app|look|design|layout|homebase|tabs|colors)(?: to (?:normal|default|the default))?$/, (c) => (c.d.design.reset(), "Back to the usual look. Your own pages are still here. Say undo if you change your mind.")],
  [/^(?:hide|remove|delete|take away|get rid of|turn off) (?:the |my )?(.+?) (?:tab|page)$/, needs((m, c) => c.tabOf(m[1]), (c, m) => {
    const id = c.tabOf(m[1]);
    c.d.design.change({ tabs: [{ id, hidden: true }] });
    return `${c.d.design.tab(id).name} is hidden. Nothing in it is lost.`;
  })],
  [/^(?:show|bring back|unhide|add back|put back|restore|turn on) (?:the |my )?(.+?) (?:tab|page)(?: again| back)?$/, needs((m, c) => c.tabOf(m[1]) && c.d.design.tab(c.tabOf(m[1])).hidden, (c, m) => {
    const id = c.tabOf(m[1]);
    c.d.design.change({ tabs: [{ id, hidden: false }] });
    c.d.show(id);
    return `${c.d.design.tab(id).name} is back.`;
  })],
  [/^(?:rename (?:the |my )?|(?:call|change) (?:the |my )?(?=.+ (?:tab|page) ))(.+?)(?: (?:tab|page))? (?:to|as) (.+)$/, needs((m, c) => c.tabOf(m[1]), (c, m, text) => {
    const name = capital(after(text, /\b(?:to|as)\b/).replace(/[.!?]+$/, ""));
    c.d.design.change({ tabs: [{ id: c.tabOf(m[1]), name }] });
    return `It's called ${name} now.`;
  })],
  [/^(?:move|put) (?:the |my )?(.+?)(?: (?:tab|page))? (?:to |at )?(?:the )?(top|bottom|first|last|above|below|before|after|under)(?: (.+?))?$/, needs((m, c) => c.tabOf(m[1]), (c, m) => c.move(c.tabOf(m[1]), m[2], m[3]))],
  [/^(?:add|make|create)(?: me)? (?:a |another )?(?:new )?(?:tab|page)(?: (?:called|named|for))? (.+)$/, (c, _m, text) => {
    const p = c.d.design.savePage({ name: capital(after(text, /\b(?:tab|page)\b(?: (?:called|named|for)\b)?/).replace(/[.!?]+$/, "")), text: "" });
    c.d.show(p.id);
    return `Added ${p.name}. Press Edit to write in it.`;
  }],
  [/^(?:make )?(?:the |all the )?(?:text|font|letters|writing|words)(?: size)? (?:a (?:bit|little) )?(bigger|larger|smaller|normal)$/, (c, m) => {
    const now = c.d.design.view().textSize;
    const { textSize } = c.d.design.change({ textSize: m[1] === "normal" ? 100 : now + (m[1] === "smaller" ? -10 : 10) });
    return textSize === now ? `That's as ${m[1]} as it goes.` : "How's that?";
  }],
  [/^(?:make )?(?:the )?(ring|orb) (?:a (?:bit|little) )?(bigger|larger|smaller)$/, (c, m) => {
    const now = c.d.design.d.look()[m[1]];
    c.d.design.change({ [m[1]]: Math.round(now * (m[2] === "smaller" ? 0.87 : 1.15)) });
    return "How's that?";
  }],
  [/^(?:make )?(?:it |the glass |the app )?(more|less) (?:see[- ]through|transparent|clear)$/, (c, m) => (c.d.design.change({ glass: Math.max(0, Math.min(64, c.d.design.d.look().glass + (m[1] === "more" ? 14 : -14))) }), "How's that?")],
  [/^(?:change|set|switch|make) (?:the |my )?background (?:to )?(?:the |my )?(tokyo|tokyo rain|rain|city|desktop|clear)$/, (c, m) => (c.d.design.change({ scene: /desktop|clear/.test(m[1]) ? "clear" : "tokyo" }), "Done.")],
  [/^(?:start|open) (?:the app |homebase )?(?:on|with|to) (.+)$/, needs((m, c) => c.tabOf(m[1]), (c, m) => {
    const id = c.tabOf(m[1]);
    c.d.design.change({ startTab: id });
    return `Homebase will open on ${c.d.design.tab(id).name}.`;
  })],

  // Spanish
  [/^(?:say (?:it|that)|repeat(?: it| that)?|again|one more time|say (?:it|that) again|repeat (?:the )?word)(?: more)?( slow(?:ly|er)?)?$/, (c, m) => (c.word ? c.sayWord(c.word, { slow: !!m[1], full: false }) : "I haven't said a Spanish word yet. Say next word to start.")],
  [/^(?:slower|slow(?:ly)?|more slowly|slow (?:it|that) down)$/, (c) => (c.word ? c.sayWord(c.word, { slow: true, full: false }) : "I haven't said a Spanish word yet. Say next word to start.")],
  [/^(?:(?:give me |read |say |what's |what is )?(?:the |my |a |another )?(?:next |spanish )(?:spanish )?word|teach me (?:some )?spanish|(?:practice|start|let's practice|let's do) (?:my )?spanish|next)$/, (c) => c.nextWord()],
  [/^(?:i know (?:this|that|it|this one|that one|this word|that word)|got it|mark (?:it|that|this) as known)$/, (c) => {
    if (!c.word) return "Good.";
    c.d.spanish.setKnown(c.word.es, true);
    return c.nextWord();
  }],
  [/^(?:give me |get |i want |show me )?(?:some )?(?:new|more) (?:spanish words|spanish|words)$/, async (c) => {
    await c.d.spanish.more();
    c.word = null;
    return c.nextWord();
  }],
  // Only words Homebase knows. The main agent answers the rest.
  [/^(?:how (?:do|would) (?:you|i) (?:say|pronounce)|pronounce|how is|say) (.+?)(?: (?:in|en) (?:spanish|espanol)| pronounced)?$/, needs((m, c) => !!c.findWord(m[1]), (c, m) => c.sayWord(c.findWord(m[1])))],
  [/^(?:what's|what is|what's the word for|translate) (.+?) (?:in|to|into) spanish$/, needs((m, c) => !!c.findWord(m[1]), (c, m) => c.sayWord(c.findWord(m[1])))],

  // tasks
  [/^(?:add|create|make|put|new)(?: me)?(?: a| another| the)?(?: new)? ?(?:task|to do|reminder|to-do)(?: to| called| for| that says)? (.+)$/, (c, _m, text) => addTask(c, after(text, /\b(?:task|to[- ]do|reminder)\b[:,]?(?: (?:to|called|for|that says)\b)?/))],
  [/^remind me (?:to |about )?(.+)$/, (c, _m, text) => addTask(c, after(text, /remind me(?: to| about)?\b/))],
  [/^add (.+?) to (?:my |the )?(?:task |to[- ]do )?(?:list|tasks)$/, (c, _m, text) => addTask(c, after(text, /\badd\b/).replace(/\s+to (?:my |the )?(?:task |to[- ]do )?(?:list|tasks)[.!?]*$/i, ""))],
  [/^(?:mark|check|tick|cross)(?: off)? (.+?)(?: (?:as )?(?:done|complete|completed|finished)| off(?: my list)?)$/, (c, m) => finish(c, m[1])],
  [/^(?:i (?:finished|did|completed|already did)|complete|finish|check off|cross off|tick off) (.+)$/, (c, m) => finish(c, m[1])],
  [/^(?:delete|remove|erase|get rid of) (?:the |my )?(?:task )?(?:called |to )?(.+?)(?: (?:task|from (?:my |the )?(?:task |to[- ]do )?list))?$/, (c, m) => {
    const t = c.pick(m[1]);
    c.pending = () => (c.d.hub.removeTask(t.id), "Deleted.");
    return { say: `Delete ${t.text}? Say yes or no.`, ask: true };
  }],
  [/^(?:what(?:'s| is| are) (?:on )?my (?:task|to[- ]do)? ?(?:list|tasks|to dos)|(?:read|list|tell me) (?:me )?my (?:tasks|list|to[- ]do list|to dos)|what (?:do i have|should i|do i need) to do(?: today)?|how many tasks.*|what's next)$/, (c) => (c.d.show("tasks"), c.tasksAloud())],

  // asking for a reading
  [/^(?:what(?:'s| is) the time|what time is it|time|tell me the time)$/, (c) => `It's ${clock(c.now())}.`],
  [/^(?:(?:what|how)(?:'s| is| are)? (?:are )?my (?:macros|calories|protein)(?: (?:today|for today|looking|so far))*|how (?:many calories|much protein) (?:have i|did i) (?:had|have|eat|eaten)(?: (?:today|so far))*|(?:read )?my macros)$/, (c) => (c.d.show("food"), c.foodAloud())],
  [/^(?:what(?:'s| is) (?:the|today's) date|what day is it(?: today)?|what(?:'s| is) today)$/, (c) => `It's ${c.now().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}.`],
  [/^(?:what(?:'s| is) (?:on )?my (?:calendar|schedule|agenda|day)(?: (?:today|look like|like))*|what do i have (?:on )?today|(?:do i have )?any (?:meetings|events|appointments)(?: today)?)$/, (c) => (c.d.show("calendar"), c.eventsAloud())],
  [/^(?:(?:do i have |have i got |are there |is there )?any (?:new |unread )?(?:e-?mails?|mail|messages)|check my (?:e-?mail|inbox|mail)|read my (?:e-?mails?|inbox))$/, (c) => (c.d.show("email"), c.mailAloud())],
  [/^(?:what(?:'s| is) running|what are (?:you|the helpers|my helpers|the agents) (?:doing|working on)|(?:job |helper |agent )?status(?: report)?|how are the (?:helpers|agents) doing)$/, (c) => c.jobsAloud()],
  [/^(?:how(?:'s| is) (?:my |the )?(?:computer|pc|system)(?: doing| running)?|(?:run )?(?:a )?(?:system|computer|pc) (?:check|status|report|diagnostics)|run diagnostics)$/, (c) => {
    c.d.show("pc");
    const p = c.d.pc();
    if (!p) return "I'm still taking the first reading.";
    const memory = Math.round((100 * p.ram.used) / p.ram.total);
    return `Processor at ${p.cpu} percent, memory at ${memory} percent.${p.disk ? ` ${Math.round(p.disk.free / 1024 ** 3)} gigabytes free.` : ""} ${p.cpu >= 90 || memory >= 90 ? "It's under heavy load." : "All looks normal."}`;
  }],
  [/^how much (?:have i|did i) sp(?:end|ent)(?: so far)?(?: this month)?$/, (c) => {
    c.d.show("money");
    const m = c.d.hub.moneyView();
    return m.month ? `${Math.round(m.spent).toLocaleString("en-US")} dollars in ${new Date(`${m.month}-15`).toLocaleDateString("en-US", { month: "long" })}.` : "There are no transactions yet. You can link a bank in the Money tab.";
  }],
  [/^(?:good (?:morning|afternoon|evening)|brief me|(?:give me )?(?:my |a |the )?(?:morning |daily )?(?:briefing|brief|update|rundown)|what(?:'s| is) up|catch me up)$/, (c, m) => {
    c.d.show("home");
    const hello = /^good/.test(m[0]) ? `${capital(m[0])}. ` : "";
    const parts = [`It's ${c.now().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}.`, c.tasksAloud()];
    if (c.d.accounts.view().calendars.length) parts.push(c.eventsAloud());
    if (c.d.accounts.view().mail.length) parts.push(c.mailAloud());
    const report = c.d.center?.aloud();
    if (report) parts.push(report);
    if (c.d.hub.jobs.some((j) => j.status === "running")) parts.push(c.jobsAloud());
    return hello + parts.join(" ");
  }],
  [/^(?:what can (?:you|i) (?:do|say)|help|what are (?:the|your) commands)$/, (c) => (c.d.show("settings", { at: "voice" }), "You can open any tab, change how the app looks, add or finish tasks, ask about your day, play a video, or practice Spanish. For anything else, just ask and I'll pass it to the main agent. The full list is on screen.")],

  // videos and helpers
  [/^(?:stop|pause|close) (?:the |this )?(?:video|movie|playback)$/, (c) => (c.d.show("videos", { stop: true }), "Paused.")],
  [/^(?:play|watch|put on) (?:the |my )?(?:video |movie )?(?:called )?(.+?)(?: video)?$/, (c, m) => {
    const v = closest(m[1], c.d.videos(), (x) => x.name);
    if (!v) return (c.d.show("videos"), "I couldn't find that video. Here are the ones you have.");
    c.d.show("videos", { play: v.id });
    return "";
  }],
  [/^(?:research|look into|look up|do research on|investigate) (.+)$/, (c, _m, text) => {
    const what = after(text, /\b(?:do research on|research|look into|look up|investigate)\b/).replace(/[.!?]+$/, "");
    c.d.hub.askAgent("research", capital(what));
    c.d.show("research");
    return `Research is looking into ${what}. I'll let you know when it's done.`;
  }],
  // skills and camera cards
  [/^(?:run|use|start|do|follow) (?:my |the )?(.+?)(?: skill)?$/, needs((m, c) => c.skill(m[1]), (c, m) => {
    c.d.hub.send(`Run my skill called ${c.skill(m[1]).name}.`, { voice: true });
    c.d.show("home");
    return { wait: true };
  })],
  [OFFLOAD, (c) => {
    const card = c.d.card();
    if (!card) return "I can't see a camera card. Put it in and say it again.";
    if (!card.files) return "The card is in, but there is no footage on it.";
    c.d.copyCard();
    return `Copying ${count(card.files, "file")}, ${card.size}. I'll tell you when it's done. The card stays as it is.`;
  }],
  [/^(?:open|show me|show|go to|bring up|pull up|take me to|switch to|check|see|let me see)(?: up)? (.+)$/, openTab],
];
function addTask(c, said) {
  const { text, due } = dueIn(said, c.now());
  if (!text) throw new Error("What should the task say?");
  const t = c.d.hub.addTask(capital(text), due);
  const when = !due ? "" : due === dayOf(c.now()) ? " for today" : ` for ${new Date(`${due}T12:00`).toLocaleDateString("en-US", { weekday: "long" })}`;
  return `Added ${t.text}${when}.`;
}
function finish(c, said) {
  const t = c.pick(said);
  c.d.hub.updateTask(t.id, { done: true });
  return `Done: ${t.text}. ${capital(count(c.open().length, "task"))} left.`;
}
