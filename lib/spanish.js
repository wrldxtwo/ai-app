import { z } from "zod";

/** [Spanish, English, example sentence, example in English] */
const LIST = `
Hola, ¿cómo estás?|Hi, how are you?|Hola, Marta, ¿cómo estás hoy?|Hi, Marta, how are you today?
Buenos días|Good morning|Buenos días, ¿dormiste bien?|Good morning, did you sleep well?
Gracias|Thank you|Gracias por tu ayuda.|Thank you for your help.
Por favor|Please|Un café, por favor.|A coffee, please.
De nada|You're welcome|—Gracias. —De nada.|"Thank you." "You're welcome."
¿Cuánto cuesta?|How much does it cost?|¿Cuánto cuesta esta camisa?|How much does this shirt cost?
el agua|water|¿Me das un vaso de agua?|Can you give me a glass of water?
la comida|food|La comida está lista.|The food is ready.
No entiendo|I don't understand|Perdón, no entiendo la pregunta.|Sorry, I don't understand the question.
¿Dónde está...?|Where is...?|¿Dónde está el baño?|Where is the bathroom?
hoy|today|Hoy tengo mucho trabajo.|I have a lot of work today.
mañana|tomorrow|Nos vemos mañana.|See you tomorrow.
ayer|yesterday|Ayer fui al mercado.|Yesterday I went to the market.
la casa|house|Estoy en casa.|I'm at home.
el trabajo|work, job|Voy al trabajo en autobús.|I go to work by bus.
Me llamo...|My name is...|Me llamo Carlos.|My name is Carlos.
Mucho gusto|Nice to meet you|Mucho gusto, soy Elena.|Nice to meet you, I'm Elena.
Lo siento|I'm sorry|Lo siento, llego tarde.|I'm sorry, I'm late.
Necesito ayuda|I need help|Necesito ayuda con esto.|I need help with this.
¿Qué hora es?|What time is it?|¿Qué hora es? Son las tres.|What time is it? It's three o'clock.
querer|to want|Quiero aprender español.|I want to learn Spanish.
tener|to have|Tengo dos hermanos.|I have two brothers.
hacer|to do, to make|¿Qué haces mañana?|What are you doing tomorrow?
ir|to go|Vamos a la playa.|Let's go to the beach.
poder|to be able to, can|¿Puedes repetir eso?|Can you repeat that?
el tiempo|time, weather|No tengo tiempo ahora.|I don't have time now.
la gente|people|Hay mucha gente aquí.|There are a lot of people here.
el dinero|money|No tengo dinero en efectivo.|I don't have cash.
la calle|street|La tienda está en esta calle.|The store is on this street.
el amigo, la amiga|friend|Ella es mi mejor amiga.|She is my best friend.
Tengo hambre|I'm hungry|Tengo hambre, ¿comemos?|I'm hungry, shall we eat?
Tengo sed|I'm thirsty|Tengo sed, quiero agua.|I'm thirsty, I want water.
Hace calor|It's hot (weather)|Hoy hace mucho calor.|It's very hot today.
Hace frío|It's cold (weather)|En enero hace frío.|It's cold in January.
¿Qué significa...?|What does... mean?|¿Qué significa esta palabra?|What does this word mean?
la cuenta|the bill|La cuenta, por favor.|The bill, please.
a la derecha|on the right|El banco está a la derecha.|The bank is on the right.
a la izquierda|on the left|Gira a la izquierda.|Turn left.
siempre|always|Siempre desayuno temprano.|I always eat breakfast early.
nunca|never|Nunca bebo café de noche.|I never drink coffee at night.
a veces|sometimes|A veces cocino en casa.|Sometimes I cook at home.
ahora|now|¿Estás ocupado ahora?|Are you busy now?
después|after, later|Te llamo después.|I'll call you later.
antes|before|Lávate las manos antes de comer.|Wash your hands before eating.
Estoy de acuerdo|I agree|Estoy de acuerdo contigo.|I agree with you.
Me gusta|I like it|Me gusta esta canción.|I like this song.
No me gusta|I don't like it|No me gusta el pescado.|I don't like fish.
¿Me puedes ayudar?|Can you help me?|¿Me puedes ayudar con la maleta?|Can you help me with the suitcase?
el teléfono|phone|Mi teléfono no tiene batería.|My phone has no battery.
la puerta|door|Cierra la puerta, por favor.|Close the door, please.
la llave|key|No encuentro las llaves.|I can't find the keys.
el coche, el carro|car|Mi carro es blanco.|My car is white.
la noche|night|Trabajo de noche.|I work at night.
la semana|week|La próxima semana viajo.|Next week I'm traveling.
el fin de semana|weekend|¿Qué haces el fin de semana?|What are you doing this weekend?
contento, contenta|happy|Estoy muy contento hoy.|I'm very happy today.
cansado, cansada|tired|Estoy cansada después del trabajo.|I'm tired after work.
fácil|easy|Esta receta es fácil.|This recipe is easy.
difícil|difficult|El examen fue difícil.|The exam was difficult.
nuevo, nueva|new|Tengo una idea nueva.|I have a new idea.
barato, barata|cheap|Este hotel es barato.|This hotel is cheap.
caro, cara|expensive|Los boletos son caros.|The tickets are expensive.
¿Qué recomiendas?|What do you recommend?|Tengo hambre, ¿qué recomiendas?|I'm hungry, what do you recommend?
Quisiera...|I would like...|Quisiera una mesa para dos.|I would like a table for two.
¿Aceptan tarjeta?|Do you take cards?|¿Aceptan tarjeta o solo efectivo?|Do you take cards or only cash?
Tengo que irme|I have to go|Es tarde, tengo que irme.|It's late, I have to go.
¡Que tengas un buen día!|Have a good day!|Adiós, ¡que tengas un buen día!|Goodbye, have a good day!
Depende|It depends|—¿Vienes? —Depende de la hora.|"Are you coming?" "It depends on the time."
No importa|It doesn't matter|No importa, lo hacemos mañana.|It doesn't matter, we'll do it tomorrow.
Por supuesto|Of course|Por supuesto que puedes venir.|Of course you can come.
Más despacio, por favor|Slower, please|¿Puedes hablar más despacio, por favor?|Can you speak slower, please?
aprender|to learn|Aprendo diez palabras al día.|I learn ten words a day.
hablar|to speak|¿Hablas inglés?|Do you speak English?
comer|to eat|Comemos a las dos.|We eat at two.
beber|to drink|¿Qué quieres beber?|What do you want to drink?
dormir|to sleep|Anoche dormí bien.|I slept well last night.
comprar|to buy|Voy a comprar pan.|I'm going to buy bread.
buscar|to look for|Busco una farmacia.|I'm looking for a pharmacy.
encontrar|to find|Encontré mi cartera.|I found my wallet.
esperar|to wait, to hope|Espera un momento.|Wait a moment.
pagar|to pay|Yo pago la cena.|I'll pay for dinner.
ganar|to win, to earn|Mi equipo ganó anoche.|My team won last night.
Vale la pena|It's worth it|El viaje vale la pena.|The trip is worth it.
Tener ganas de...|To feel like...|Tengo ganas de salir.|I feel like going out.
Darse cuenta|To realize|No me di cuenta de la hora.|I didn't realize the time.
Echar de menos|To miss (someone)|Te echo de menos.|I miss you.
De repente|Suddenly|De repente empezó a llover.|Suddenly it started to rain.
Al final|In the end|Al final, todo salió bien.|In the end, everything turned out well.
Poco a poco|Little by little|Poco a poco hablo mejor.|Little by little I speak better.
¿En serio?|Really?|¿En serio? No lo sabía.|Really? I didn't know.
`
  .trim()
  .split("\n")
  .map((line) => {
    const [es, en, example, exampleEn] = line.split("|");
    return { es, en, example, exampleEn };
  });

export const BUILT_IN = LIST;
export const BATCH = 5;

const Generated = z.object({
  words: z.array(z.object({ es: z.string(), en: z.string(), example: z.string(), exampleEn: z.string() })),
});

/** Gives a few new words every couple of hours. Works offline until the built-in list runs out. */
export class SpanishBot {
  /** @param {{store: any, onChange: () => void, onNew?: (words: any[]) => void, generate?: (known: string[]) => Promise<any[]>}} deps */
  constructor({ store, onChange, onNew = () => {}, generate }) {
    this.store = store;
    this.onChange = onChange;
    this.onNew = onNew;
    this.generate = generate;
    this.state = { hours: 2, on: true, last: 0, words: [], ...store.load("spanish", {}) };
    this.busy = false;
  }

  changed() {
    this.store.save("spanish", this.state);
    this.onChange();
  }

  view() {
    return { ...this.state, busy: this.busy, next: this.state.on ? this.state.last + this.state.hours * 3600e3 : null };
  }

  async tick(now = Date.now()) {
    if (this.state.on && now - this.state.last >= this.state.hours * 3600e3) await this.more(now);
  }

  async more(now = Date.now()) {
    if (this.busy) return;
    this.busy = true;
    try {
      const known = new Set(this.state.words.map((w) => w.es.toLowerCase()));
      let fresh = LIST.filter((w) => !known.has(w.es.toLowerCase())).slice(0, BATCH);
      if (!fresh.length && this.generate)
        fresh = (await this.generate([...known])).filter((w) => !known.has(w.es.toLowerCase())).slice(0, BATCH);
      this.state.last = now;
      if (fresh.length) {
        const added = fresh.map((w) => ({ ...w, at: now, known: false }));
        this.state.words.unshift(...added);
        this.onNew(added);
      }
    } catch {
      this.state.last = now; // try again at the next turn, not every minute
    } finally {
      this.busy = false;
      this.changed();
    }
  }

  setKnown(es, known) {
    const w = this.state.words.find((x) => x.es === es);
    if (w) w.known = known;
    this.changed();
  }

  configure({ hours, on }) {
    if ([1, 2, 3, 4, 6].includes(hours)) this.state.hours = hours;
    if (typeof on === "boolean") this.state.on = on;
    this.changed();
  }
}

export async function generateWords(client, model, known) {
  const { zodOutputFormat } = await import("@anthropic-ai/sdk/helpers/zod");
  const res = await client.messages.parse({
    model,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(Generated) },
    messages: [
      {
        role: "user",
        content: `Give ${BATCH + 3} useful everyday Spanish words or phrases for an English speaker who already knows the ones listed below. Go slightly beyond their level, use Latin American Spanish, and include nouns with their article. For each give the Spanish, a short English meaning, a natural example sentence in Spanish, and its English translation. Do not repeat any of these:\n${known.join("\n")}`,
      },
    ],
  });
  if (res.stop_reason !== "end_turn" || !res.parsed_output) throw new Error("No words came back.");
  return res.parsed_output.words;
}
